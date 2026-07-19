# Undo/Redo 撤销与重做设计文档

## 1. 背景

当前应用已支持笔画绘制与橡皮擦擦除。每个 Stroke 结构体包含一个 `visible` 字段（`1`=可见，`0`=擦除/隐藏），GPU Shader 在渲染时跳过 `visible == 0` 的笔画。橡皮擦擦除时仅修改 `visible` 标志，通过 `writeStrokesOnlyData()` 路径只上传 strokes 元数据到 GPU，无需重传 points 数据。

现在需要在保持此架构的基础上，实现 Undo/Redo 功能，支持：
- 撤销刚刚绘制的笔画
- 撤销橡皮擦擦除操作（恢复被擦笔画）
- 重做已撤销的操作

## 2. 设计思路

### 2.1 核心原则

利用 `visible` 字段作为撤销/重做的唯一操作对象。不删除、不移动任何点数据（points 数组只增不改）。Undo/Redo 仅切换 `visible` 状态，通过已有的 `writeStrokesOnlyData()` 路径更新 GPU，与橡皮擦擦除复用同一数据流。

### 2.2 每个"操作"的数据表示

| 操作类型 | 数据内容 | Undo | Redo |
|----------|----------|------|------|
| `draw` | `strokeIndex` — 新增笔画的索引 | 设置 `visible=0` | 设置 `visible=1` |
| `erase` | `strokeIndices: number[]` — 被擦除笔画的索引 | 设置 `visible=1` (逐个恢复) | 设置 `visible=0` (逐个擦除) |

### 2.3 擦除操作的手势粒度

橡皮擦在 pointer move 过程中会连续多次调用 `eraseStrokes()`。为提高用户体验，**一次擦除手势（从 eraser touch start 到 erase end）中所有被擦除的笔画合并为一次撤销操作**，而非每次 move 都记录一条。

## 3. WASM (C) 层改动

在 `sd.c` 中新增 2 个 API 函数，在 `src/wasm/include/sd/sd.h` 中声明。

### 3.1 sd_set_stroke_visible

```c
SD_API void sd_set_stroke_visible(StrokeContext *ctx, uint32_t stroke_id, uint32_t visible);
```

根据 `stroke_id` 找到对应 Stroke，设置其 `visible` 字段。不做 AABB 更新（由后续的 `sd_recompute_aabb` 统一处理）。

### 3.2 sd_recompute_aabb

```c
SD_API void sd_recompute_aabb(StrokeContext *ctx);
```

遍历上下文中所有 Stroke，收集 `visible == 1` 的笔画，重新计算整体 AABB。逻辑与 `StrokeContext_erase_stroke` 中擦除后的 AABB 重算相同，提取为独立函数供 undo/redo/erase 共用。

## 4. JS 层 — UndoRedoManager

新建 `src/js/undo-redo-manager.js`，每个 Layer 拥有一个独立实例。

### 4.1 接口

| 方法 | 说明 |
|------|------|
| `push(entry)` | 记录新操作，清空 redo 栈 |
| `undo()` | 返回需要撤销的 entry，指针前移 |
| `redo()` | 返回需要重做的 entry，指针后移 |
| `canUndo()` | 是否有可撤销操作 |
| `canRedo()` | 是否有可重做操作 |
| `clear()` | 清空所有栈 |

### 4.2 栈结构

```javascript
class UndoRedoManager {
    constructor() {
        this._stack = [];  // 全部命令
        this._index = -1;  // 当前指针（-1 = 初始空状态）
    }

    // entry 格式：
    // { type: 'draw', strokeIndex: N }
    // { type: 'erase', strokeIndices: [a, b, c] }
}
```

`_stack` 是线性数组，`_index` 指向当前"已应用"位置。`undo()` 指针前移并返回当前 entry 的"逆向操作"，`redo()` 指针后移并返回当前 entry 的"正向操作"。

## 5. JS 层 — Layer 改动

### 5.1 初始化

```javascript
constructor(...) {
    // ... 现有代码 ...
    this._undoManager = new UndoRedoManager();
    this._undoEraserBeforeVisible = null;  // 擦除手势开始时的可见性快照
}
```

### 5.2 strokeEnd — 记录绘制操作

在现有 `strokeEnd()` 方法的末尾，获取新笔画在 `_wasmCtx` 中的索引，记录到 undo 管理器：

```javascript
// strokeEnd 末尾：
const strokeCount = exports.sd_get_stroke_count(this._wasmCtx);
const newStrokeId = strokeCount - 1;
this._undoManager.push({ type: 'draw', strokeIndex: newStrokeId });
```

### 5.3 eraseStrokes — 手势开始时快照

在 `eraseStrokes()` 方法开头，利用 `_lastEraserPoint` 判断手势边界：

```javascript
if (!this._lastEraserPoint) {
    // 新擦除手势开始：快照当前所有 visible 标志
    this._undoEraserBeforeVisible = this._readVisibleFlags();
}

// ... 执行擦除 ...
```

`_readVisibleFlags()` 辅助方法读取所有 Stroke 的 `visible` 字段：

```javascript
_readVisibleFlags() {
    const exports = this.wasmModule.instance.exports;
    const count = exports.sd_get_stroke_count(this._wasmCtx);
    if (count === 0) return null;
    const ptr = exports.sd_get_strokes(this._wasmCtx);
    const buf = new Uint8Array(exports.HEAPU8.buffer, ptr, count * this._sizeofStroke);
    const flags = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
        // visible 字段在 Stroke struct 中的偏移：
        // point_idx(4) + point_count(4) + aabb[2](16) = offset 24
        flags[i] = buf[i * this._sizeofStroke + 24];
    }
    return flags;
}
```

### 5.4 eraseEnd — 记录擦除操作

```javascript
eraseEnd() {
    if (this._undoEraserBeforeVisible) {
        const afterFlags = this._readVisibleFlags();
        const changed = [];
        for (let i = 0; i < this._undoEraserBeforeVisible.length; i++) {
            if (this._undoEraserBeforeVisible[i] === 1
                && afterFlags && afterFlags[i] === 0) {
                changed.push(i);
            }
        }
        if (changed.length > 0) {
            this._undoManager.push({ type: 'erase', strokeIndices: changed });
        }
        this._undoEraserBeforeVisible = null;
    }

    // ... 现有 eraseEnd 代码 ...
    this._lastEraserPoint = null;
}
```

### 5.5 undo / redo 方法

```javascript
undo() {
    const entry = this._undoManager.undo();
    if (!entry) return;
    this._applyUndoRedo(entry, 'undo');
    this.setNeedsRedraw(true);
}

redo() {
    const entry = this._undoManager.redo();
    if (!entry) return;
    this._applyUndoRedo(entry, 'redo');
    this.setNeedsRedraw(true);
}

_applyUndoRedo(entry, direction) {
    const exports = this.wasmModule.instance.exports;

    if (entry.type === 'draw') {
        const visible = (direction === 'undo') ? 0 : 1;
        exports.sd_set_stroke_visible(this._wasmCtx, entry.strokeIndex, visible);
    } else if (entry.type === 'erase') {
        const visible = (direction === 'undo') ? 1 : 0;
        for (const idx of entry.strokeIndices) {
            exports.sd_set_stroke_visible(this._wasmCtx, idx, visible);
        }
    }

    exports.sd_recompute_aabb(this._wasmCtx);

    // 读取更新后的 strokes 数据上传 GPU
    const strokeCount = exports.sd_get_stroke_count(this._wasmCtx);
    if (strokeCount > 0) {
        const strokesPtr = exports.sd_get_strokes(this._wasmCtx);
        const strokesData = new Uint8Array(
            exports.HEAPU8.buffer, strokesPtr, strokeCount * this._sizeofStroke);
        const aabbPtr = exports.sd_get_aabb(this._wasmCtx);
        const aabbData = new Float32Array(exports.HEAPU8.buffer, aabbPtr, 4);

        this._getCurStrokesGpuObj().writeStrokesOnlyData({
            strokesData,
            strokeBufferOffset: 0,
            strokeCount,
            strokeAabbData: aabbData,
        });
    }
}
```

### 5.6 clear — 重置撤销栈

在 `clear()` 方法末尾添加：`this._undoManager.clear();`

## 6. JS 层 — App 改动

### 6.1 键盘快捷键

在 `init()` 中注册键盘事件：

```javascript
document.addEventListener('keydown', (e) => {
    const layer = this.activeLayer;
    if (!layer) return;

    if (e.ctrlKey && e.shiftKey && e.key === 'z') {
        e.preventDefault();
        layer.redo();
        this.requestRenderOnce();
    } else if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        layer.undo();
        this.requestRenderOnce();
    }
});
```

### 6.2 Toolbar 按钮

在 `index.html` 的 toolbar 中添加：

```html
<button id="undo-btn" style="--brush-color: #888888;">↩ 撤销</button>
<button id="redo-btn" style="--brush-color: #888888;">↪ 重做</button>
```

在 `main.js` 的 `DOMContentLoaded` 中绑定：

```javascript
document.getElementById('undo-btn').addEventListener('click', () => {
    if (app.activeLayer) {
        app.activeLayer.undo();
        app.requestRenderOnce();
    }
});
document.getElementById('redo-btn').addEventListener('click', () => {
    if (app.activeLayer) {
        app.activeLayer.redo();
        app.requestRenderOnce();
    }
});
```

## 7. 数据流

```
用户操作 (绘制/擦除)
  → Layer 记录操作到 UndoRedoManager
  → 修改 WASM StrokeContext 中 stroke->visible
  → sd_recompute_aabb()
  → JS 读取 strokes + aabb 从 WASM heap
  → writeStrokesOnlyData() → GPU Buffer
  → requestRenderOnce() → 重新渲染

用户按 Ctrl+Z (撤销)
  → Layer.undo()
  → UndoRedoManager.undo() 返回需撤销的 entry
  → 修改 WASM StrokeContext 中 stroke->visible (逆向)
  → sd_recompute_aabb()
  → writeStrokesOnlyData() → GPU
  → requestRenderOnce()
```

## 8. 边界情况

| 场景 | 行为 |
|------|------|
| 绘制后撤销，再画新笔画 | 新笔画正常追加，redo 栈被清空（标准行为） |
| 撤销后擦除 | 擦除只影响 `visible==1` 的笔画（algorithm.c 已跳过 invisible） |
| 擦除后撤销，再擦除 | 被恢复的笔画可以被再次擦除 |
| 清空图层 (clear) | undo/redo 栈一并清空 |
| 多图层切换 | 每个图层独立维护 undo/redo，快捷键操作当前 activeLayer |
| 缩放/平移后撤销 | 不影响相机状态，仅修改笔画可见性 |

## 9. 文件改动清单

| 文件 | 改动类型 | 说明 |
|------|----------|------|
| `src/wasm/src/sd.c` | 修改 | 新增 `sd_set_stroke_visible`, `sd_recompute_aabb` |
| `src/wasm/include/sd/sd.h` | 修改 | 声明 2 个新 API |
| `src/js/undo-redo-manager.js` | **新建** | Undo/Redo 栈管理类 |
| `src/js/layer.js` | 修改 | 集成 UndoRedoManager，添加 undo/redo/erase 追踪逻辑 |
| `src/js/main.js` | 修改 | 注册键盘快捷键 + toolbar 按钮事件 |
| `index.html` | 修改 | 添加撤销/重做按钮 |
