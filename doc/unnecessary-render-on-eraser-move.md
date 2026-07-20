# 多余渲染：橡皮擦移动时无擦除也触发完整 GPU 渲染

## 现象

橡皮擦移动过程中，即使未碰撞任何笔画（无擦除），`_renderOnce` 仍被调用，触发完整的 GPU 渲染管线：

1. `beginRenderPass` (clear/load)
2. `drawStrokes` (遍历所有笔画 shader)
3. `endRenderPass`
4. `compositeLayers` (混合所有图层到 Canvas)

## 根因

`main.js` 中 `strokeStart`、`strokeDrawing`、`strokeEnd` 对所有触控事件都无条件调用 `requestRenderOnce()`：

`src/js/main.js:199-230`

```js
strokeStart(x, y, pressure, tilt, ori, time) {
    if (this.activeLayer && this.activeBrush) {
        this.activeLayer.strokeStart(x, y, pressure, tilt, ori, time, this.activeBrush);
        this.requestRenderOnce();  // ← 无条件
    }
}

strokeDrawing(x, y, pressure, tilt, ori, time) {
    if (this.activeLayer && this.activeBrush) {
        this.activeLayer.strokeDrawing(x, y, pressure, tilt, ori, time, this.activeBrush);
        this.requestRenderOnce();  // ← 无条件
    }
}
```

该设计对于**画笔**是合理的——每次 move 都需渲染新段的 SDF 以提供实时反馈。但对于**橡皮擦**，`Layer.strokeStart` / `strokeDrawing` 内部仅在 `eraseStrokes` 返回 true（即本次 segment 实际碰撞了笔画）时才调用 `setNeedsRedraw(true)`，但 main.js 仍无条件触发渲染。

## 影响

- 无擦除的橡皮擦移动每次触发一次空渲染
- 橡皮擦连续划过的过程中，大量 move 事件会产生大量 GPU 提交，均为空操作
- 但 render pass 中 shader 仍然遍历所有 stroke 做 visibility check（shader 内 `created_at == 0u || created_at > timeline_pos || ...`），空渲染的 GPU 开销依然存在

## 修复方案

在 main.js 中对橡皮擦路径做条件渲染：

```js
strokeStart(x, y, pressure, tilt, ori, time) {
    if (this.activeLayer && this.activeBrush) {
        this.activeLayer.strokeStart(x, y, pressure, tilt, ori, time, this.activeBrush);
        if (this.activeBrush.type !== 'eraser' || this.activeLayer.getNeedsRedraw()) {
            this.requestRenderOnce();
        }
    }
}

strokeDrawing(x, y, pressure, tilt, ori, time) {
    if (this.activeLayer && this.activeBrush) {
        this.activeLayer.strokeDrawing(x, y, pressure, tilt, ori, time, this.activeBrush);
        if (this.activeBrush.type !== 'eraser' || this.activeLayer.getNeedsRedraw()) {
            this.requestRenderOnce();
        }
    }
}

strokeEnd() {
    if (this.activeLayer && this.activeBrush) {
        this.activeLayer.strokeEnd(this.activeBrush);
        if (this.activeBrush.type !== 'eraser' || this.activeLayer.getNeedsRedraw()) {
            this.requestRenderOnce();
        }
    }
}
```

`strokeEnd` 中橡皮擦调用了 `eraseEnd`，而 `eraseEnd` 仅在 `sd_erase_flush` 返回 true 时调用 `setNeedsRedraw(true)`，因此条件渲染同样适用。
