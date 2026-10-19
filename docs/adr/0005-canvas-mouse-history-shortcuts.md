[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：鼠标侧键只在画布内接管

## 状态与决定

已接受。鼠标后退侧键（`button === 3`）执行 Undo，前进侧键（`button === 4`）执行 Redo；历史操作和浏览器导航拦截都只处理实际派发到 Canvas 的事件。采用画布自身的事件边界，让工具栏、侧栏、编辑器和 modal 遮罩自然隔离画布操作，接受画布外的侧键保留浏览器默认行为。

历史操作沿用 [Undo/Redo Timeline](undo-redo-timeline.md) 的当前活动图层语义，不新增按键设置或历史状态。

## 可观察行为

| 场景 | Paper 历史操作 | 浏览器导航拦截 |
| --- | --- | --- |
| 事件命中 Canvas，Paper 就绪且没有活动 Stroke 或 Workspace 操作 | 每次按下执行一次 Undo/Redo | 拦截 Canvas 收到的侧键鼠标事件 |
| 事件命中 Canvas，但历史为空、正在绘制、Paper 未就绪或 Workspace 正忙 | 历史为空时由 SDK 返回无变化；其余情况不执行 | 仍拦截 Canvas 收到的事件 |
| 事件命中工具栏、侧栏、文本编辑区、modal 内容或遮罩 | 不执行 | 不拦截，浏览器可能前进或后退 |
| 启动、切换或其他屏障使 Canvas 不可交互，事件转而命中遮罩、祖先等元素 | 不执行 | 不拦截，不按背后 Canvas 的矩形补做命中判断 |
| 在 Canvas 按下，移到其他元素后松开 | 按下时已执行的历史操作保留 | 画布外的松开不接管，浏览器仍可能导航 |
| 窄屏 Workspace 侧栏或图层侧栏展开，在露出的 Canvas 上按侧键 | 关闭侧栏，并按相同条件执行一次 Undo/Redo | 后续鼠标事件仍派发到 Canvas 时拦截导航 |

是否属于 Canvas 由事件接收目标决定，不要求先点击获取焦点，也不以鼠标坐标是否位于背后画布矩形内判断。透明 modal 遮罩也会接收输入，因此其上的侧键不会进入 Canvas 的处理路径。

## 事件约束与侧栏关闭

- 在 App 层对 Canvas 注册 `mousedown`、`mouseup`、`auxclick`。只在 `mousedown` 执行历史操作；三类事件都取消默认行为，避免重复 Undo/Redo 和浏览器导航。
- 使用 Mouse Events 可覆盖其他鼠标键已经按住时再按侧键的情况；这类组合不一定产生新的 `pointerdown`。侧键不进入绘制或擦除交互。
- 两处侧栏仍在 Canvas 的首次 `pointerdown` 关闭，并阻止事件传入绘制输入。鼠标侧键 3、4 保留 `pointerdown` 的默认处理，以免抑制后续兼容鼠标事件；其他鼠标键、触摸和笔继续取消该事件，保持首次点击只关闭侧栏。
- Windows Chrome 原生事件验证已确认：取消侧键 `pointerdown` 会使网页收不到配套的 `mousedown`、`mouseup`；仅等到 `auxclick` 再取消默认行为，可能来不及阻止导航。因此不能用“取消侧键按下事件”替代 `mouseup` 拦截。

## 取舍与后续边界

未采用网页全局接管，也未采用“历史操作仅画布、导航拦截全局”的方案。画布范围让鼠标快捷操作服从现有遮挡关系，减少与 modal、编辑器及其他 UI 的额外协调；代价是画布外、跨元素松开和输入屏障期间不保证阻止浏览器导航。

本决定不增加按压归属跟踪或全局兜底，不修改键盘快捷键范围。modal 仍可能被全局键盘快捷键绕过，记录于 [Modal 与全局快捷键的操作边界](../hardening/modal-shortcut-scope.md)，本次不修复。

浏览器必须向网页派发可取消的相关事件才能拦截导航；当前原生事件验证基于 Windows Chrome，不据此保证 Firefox、Android 外接鼠标或其他环境具备相同能力。

相关实现：[App runtime](../../packages/app/src/app-runtime.ts)、[Workspace Sidebar](../../packages/app/src/sidebar/sidebar.tsx)、[Layer Dock](../../packages/app/src/paper-editor/layer-dock.tsx)。
