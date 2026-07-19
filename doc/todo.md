# TODO

## 撤销新笔画BUG

功能BUG：undo撤销新的笔画，再画笔画，被撤销的笔画会重新出现

bug 原因已确认: timeline_commit_stroke 中的 clean_stale_range 会将废弃时间线上的 stroke 的 created_at/erased_at 清零(TIMELINE_NONE),但 这些改动只在 C 侧 WASM memory 中,未被同步到 GPU buffer。strokeEnd 只上传了新 stroke 的数据(offset = newStrokeId),旧的 GPU buffer 中仍保留着旧的 created_at/erased_at,导致 shader 认为 stroke 可见。
修复方案: strokeEnd 中,如果 timeline_commit_stroke 触发了 stale cleanup(即 old_c < old_max),需要重新上传完整的 strokes buffer 到 GPU,而不仅仅上传新增的那一条。
layer.js:strokeEnd 中,在 sd_timeline_commit_stroke 之后加上:
const fullStrokesPtr = exports.sd_get_strokes(this._wasmCtx);
const fullStrokesData = new Uint8Array(exports.HEAPU8.buffer, fullStrokesPtr, strokeCount * this._sizeofStroke);
// 用 writeStrokesOnlyData 上传完整 strokes buffer + AABB
this._getCurStrokesGpuObj().writeStrokesOnlyData({
    strokesData: fullStrokesData, strokeBufferOffset: 0,
    strokeCount, strokeAabbData: aabbView,
});

## 快捷键

- Ctrl+Z / Ctrl+Shift+Z (macOS: Cmd+Z / Cmd+Shift+Z) 绑定到 undo/redo
- 参考: `src/js/main.js` 的 `DOMContentLoaded` 回调中增加 `keydown` 或 `keyup` 全局监听

## Undo/Redo 按钮状态

- 当前 undo/redo 按钮始终可用,无可撤销/重做时点按只是空操作
- 应根据 `sd_timeline_can_undo` / `sd_timeline_can_redo` 切换按钮的 `disabled` 属性
- 触发刷新状态的时机: 每次 undo/redo 操作后,以及 activeLayer 切换时

## 擦除手势批量合并

- 当前每一次 `eraseStrokes` (每一个 eraser segment) 都独立调用 `sd_erase_stroke`, 后者会 advance timeline
- 导致一笔拖动的多次移动产生多个可撤销步骤,不符合用户预期
- 应改为: eraser segment 的碰撞仅记录到临时列表, 在 `eraseEnd()` (gesture end) 时一次性提交并 advance timeline

## 文档同步

- `doc/undo-redo-per-stroke-simplified.md` 中的 `UndoCtrl` 已改为 `Timeline`
- `sync_to_gpu` 方案已改为 shader 内根据 `created_at`/`erased_at` + `timeline_pos` 计算 visible, 不再需要 CPU 预计算
- 文档内容与实际实现不一致,需更新

## 其他

- `Layer.clear()` 后 `opacityBuf` 等资源未重置(已有问题,与 undo 无关)
