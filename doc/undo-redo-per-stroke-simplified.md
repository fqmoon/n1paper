# Undo/Redo 方案四 — Per-Stroke 简化版 (C 层)

## 1. 核心思路

利用该应用的一个特殊约束来大幅简化设计：**forward 操作中 visible 只从 1→0（擦除），从不 0→1。0→1 只在 undo 时发生。**

因此每个 Stroke 只需要记两个 action 号：

```c
typedef struct Stroke {
    uint32_t point_idx;
    uint32_t point_count;
    vec2 aabb[2];
    uint32_t created_at_action;  // 在哪次 action 中创建的
    uint32_t erased_at_action;   // UINT32_MAX = 未被擦除
};

// 全局控制器（每个 Layer 一个）
typedef struct {
    uint32_t current_action;  // 当前时间点
    uint32_t max_action;      // 已提交的最大 action
} UndoCtrl;
```

visible 判断规则：

```
visible = created_at_action <= current_action
       && erased_at_action  >  current_action
```

即：stroke 已创建（created_at ≤ current），且未在此时或之前被擦除（erased_at > current）。

## 2. 操作映射

### 2.1 绘制新笔画

```
action_counter++, current = action_counter, max = action_counter

new_stroke.created_at = current
new_stroke.erased_at  = UINT32_MAX
```

### 2.2 擦除 (forward)

```
// 一次擦除手势结束时：
action_counter++, current = action_counter, max = action_counter

for each 被碰撞的 stroke s:
    s.erased_at = current
```

### 2.3 Undo / Redo

```
undo:  if (current > 0) current--
redo:  if (current < max) current++
```

undo/redo 纯指针移动，**从不改 stroke 的 created_at / erased_at**。visible 靠判断规则自动翻转。

### 2.4 Undo 后画新笔画 / 擦除（关键：清理过期数据）

当 undo 之后做新操作时，有一部分 action 被跳过了——它们在 undo 之后被"废弃"了，其数据需要清理。

```
老 current = old_c
action_counter++, current = action_counter, max = action_counter

// 清理 stale range (old_c, max之前的版本号] 内的所有数据：
for each stroke s:
    if (old_c < s.created_at && s.created_at <= old_max)
        s.created_at = UINT32_MAX;
    if (old_c < s.erased_at && s.erased_at <= old_max)
        s.erased_at = UINT32_MAX;
```

UINT32_MAX 的含义是"这条数据来自废弃时间线，永远不可见"。strokes 本身仍在数组中占用位置，但 GPU 会跳过 invisible stroke。

## 3. 示例轨迹

```
action  counter: 0     1        2        3        4        5
        (init)  (draw A) (draw B) (erase A) (draw C) (erase B)
current →       1        2        3        4        5
max     →       1        2        3        4        5

strokes:
  A: created=1, erased=3
  B: created=2, erased=5
  C: created=4, erased=UINT32_MAX

action 5: A invisible (created=1 ≤ 5 ✓, erased=3 > 5 ✗)
          B invisible (created=2 ≤ 5 ✓, erased=5 > 5 ✗)
          C visible   (created=4 ≤ 5 ✓, UINT32_MAX > 5 ✓)
```

### Undo + 新擦除

```
从 action 5 undo 两次:
  current = 3

strokes:
  A: created=1, erased=3 → invisible (created=1 ≤ 3 ✓, erased=3 > 3 ✗)
  B: created=2, erased=5 → visible  (created=2 ≤ 3 ✓, erased=5 > 3 ✓)
  C: created=4, erased=UINT32_MAX → invisible (created=4 ≤ 3 ✗)

现在擦除 B:
  擦除前：old_c=3, old_max=5, new action=6
  清理 stale range (3, 5]:
    B.erased_at=5 → 在 stale 范围内 → 重置为 UINT32_MAX
    C.created_at=4 → 在 stale 范围内 → 重置为 UINT32_MAX
  设置 B.erased_at=6
  current=6, max=6

strokes:
  A: created=1, erased=3 → invisible (1 ≤ 6 ✓, 3 > 6 ✗)
  B: created=2, erased=6 → invisible (2 ≤ 6 ✓, 6 > 6 ✗)
  C: created=UINT32_MAX  → invisible (永远)
```

C 虽然在旧时间线中被画过，但新时间线中从未画过它，因此永久不可见。这个语义是正确的——undo 掉 draw C 后，在新的时间线里没有画 C，C 不应该出现。

### Undo 新擦除 + Redo

```
接上，再 undo 一次: current=5 (new action=5, max=6)
  B: created=2, erased=6 → visible (created=2 ≤ 5 ✓, erased=6 > 5 ✓)

redo: current=6
  B: created=2, erased=6 → invisible (erased=6 > 6 ✗)
```

## 4. 关键语义

| 概念 | 含义 |
|------|------|
| `created_at_action` | 这个 stroke 在哪次 forward action 中被画出来的 |
| `erased_at_action` | 这个 stroke 在哪次 forward action 中被擦掉的。UINT32_MAX = 至今未被擦 |
| `current_action` | undo/redo 指针指向的位置 |
| `max_action` | 该时间线上已提交的最大 action 号，redo 的上界 |
| stale range `(old_c, old_max]` | undo 之后被跳过的 action，其数据应被清理 |
| `UINT32_MAX` 作为 created_at | 该 stroke 在当前时间线中从未被创建，隐式地永远不可见 |

## 5. 与 event chain 方案对比

| 维度 | Event Chain（一般化） | Per-Stroke 简化版 |
|------|---------------------|------------------|
| 每个 stroke 需记录 | n 个 events | 2 个 uint32 |
| 查询 visible | O(log n) 二分 | O(1) 两次比较 |
| 内存 | 事件数 × 8B | 固定 8B/stroke |
| 清理过期数据 | trim 事件链 | 遍历 + 条件重置 |
| 适用场景 | 任意状态切换 | 仅 1→0 forward |

简化版利用了当前场景的约束：forward 操作中 visible 只从 1→0。如果以后需要支持更复杂的可见性切换（例如用属性面板控制图层可见性），再升级到 event chain。

## 6. 对现有代码的影响

### 6.1 Stroke 结构体

```diff
 typedef struct Stroke {
     uint32_t point_idx;
     uint32_t point_count;
     vec2 aabb[2];
-    uint32_t visible;
-    uint32_t padding;
+    uint32_t created_at_action;  // 初始 = UINT32_MAX
+    uint32_t erased_at_action;   // 初始 = UINT32_MAX
 } Stroke;
```

`sizeof(Stroke)` 32 → 32（字段数不变）。GPU buffer 中 Stroke 结构同步修改。

### 6.2 visible 判断替换

```c
// 替换前：stroke->visible
// 替换后：
bool stroke_is_visible(const Stroke *s, uint32_t current_action) {
    return s->created_at_action <= current_action
        && s->erased_at_action   >  current_action;
}
```

所有读 `stroke->visible` 的地方替换为此函数调用。

### 6.3 碰撞检测

```c
// algorithm.c — 检查 visible 时传 current_action
bool check_stroke_segment_collision(
    const StrokeContext *ctx,
    const Stroke *stroke,
    uint32_t current_action,
    float x1, float y1, float x2, float y2, float radius)
{
    if (!stroke_is_visible(stroke, current_action))
        return false;
    // ... 碰撞逻辑不变 ...
}
```

### 6.4 擦除流程

```c
// StrokeContext — 擦除只返回碰撞列表，不直接改 visible
EraseResult find_collided_strokes(
    StrokeContext *ctx,
    uint32_t current_action,
    float x1, float y1, float x2, float y2, float radius);

// 调用方（sd.c 或 layer.js 的 C 接口）：
if (gesture_end) {
    EraseResult r = find_collided_strokes(ctx, uc->current_action, ...);
    if (r.count > 0) {
        uint32_t old_c = uc->current_action;
        uc_action(uc);  // current = ++action_counter, max = action_counter
        clean_stale_strokes(ctx, uc, old_c);
        for (uint32_t i = 0; i < r.count; i++) {
            Stroke *s = get_stroke_at(ctx, r.ids[i]);
            s->erased_at_action = uc->current_action;
        }
    }
}
```

### 6.5 AABB 重算

```c
void recompute_aabb(StrokeContext *ctx, uint32_t current_action) {
    glm_aabb2d_invalidate(ctx->aabb);
    uint32_t count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < count; i++) {
        Stroke *s = utarray_eltptr(&ctx->strokes, i);
        if (stroke_is_visible(s, current_action)) {
            glm_aabb2d_merge(ctx->aabb, s->aabb, ctx->aabb);
        }
    }
}
```

### 6.6 GPU 同步

```c
void sync_to_gpu(StrokeContext *ctx, uint32_t current_action) {
    uint32_t count = utarray_len(&ctx->strokes);
    for (uint32_t i = 0; i < count; i++) {
        Stroke *s = utarray_eltptr(&ctx->strokes, i);
        gpu_strokes[i].visible = stroke_is_visible(s, current_action);
    }
    // writeStrokesOnlyData()...
}
```

## 7. 文件改动清单

| 文件 | 改动类型 | 说明 |
|------|----------|------|
| `src/wasm/src/stroke.h` | 修改 | `visible`/`padding` 替换为 `created_at_action`/`erased_at_action` |
| `src/wasm/src/stroke.c` | 修改 | `Stroke_init` 初始化新字段为 UINT32_MAX |
| `src/wasm/src/algorithm.c` | 修改 | collision 检查接收 current_action |
| `src/wasm/src/algorithm.h` | 修改 | 函数声明增加 current_action 参数 |
| `src/wasm/src/stroke_context.h` | 修改 | 声明 `find_collided_strokes` |
| `src/wasm/src/stroke_context.c` | 修改 | 擦除改为返回碰撞列表 |
| `src/wasm/src/undo_ctrl.h` | **新建** | UndoCtrl 结构体 + API |
| `src/wasm/src/undo_ctrl.c` | **新建** | UndoCtrl 实现 |
| `src/wasm/src/sd.c` | 修改 | 暴露 UndoCtrl API |
| `src/wasm/include/sd/sd.h` | 修改 | 声明新 API |
| `src/wasm/src/CMakeLists.txt` | 修改 | 添加 undo_ctrl.c |
| `src/js/stroke.wgsl` | 修改 | Stroke struct 对齐 |
| `src/js/layer.js` | 修改 | 调用 C 层 undo/redo API |
| `src/js/main.js` | 修改 | 键盘快捷键 + toolbar 按钮 |
| `index.html` | 修改 | 添加撤销/重做按钮 |
