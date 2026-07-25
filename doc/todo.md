# TODO

## 快捷键

- Ctrl+Z / Ctrl+Shift+Z (macOS: Cmd+Z / Cmd+Shift+Z) 绑定到 undo/redo
- 参考: `src/js/main.js` 的 `DOMContentLoaded` 回调中增加 `keydown` 或 `keyup` 全局监听

## Undo/Redo 按钮状态

- 当前 undo/redo 按钮始终可用,无可撤销/重做时点按只是空操作
- 应根据 `sd_timeline_can_undo` / `sd_timeline_can_redo` 切换按钮的 `disabled` 属性
- 触发刷新状态的时机: 每次 undo/redo 操作后,以及 activeLayer 切换时

## 其他

- `Layer.clear()` 后 `opacityBuf` 等资源未重置(已有问题,与 undo 无关)
