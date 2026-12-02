[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：Shader Pointer 的多指选择与捕获生命周期

## 状态

已采用 (Accepted)，已实现于 Shader API v14。自动验证已覆盖输入、调度与真实 GPU 链路；用户已进行鼠标真机测试，手写笔和触摸设备尚未进行真机验收。

## 背景与决定

Shader 需要响应鼠标和手写笔悬停、按键及触摸位置，而现有 Drawing 输入只处理被接受的按下指针，并使用最多两个指针完成绘制、擦除和视图手势。若直接复用 Drawing 的点集，普通悬停会被忽略；若每次采用最新产生事件的指针，多设备或多指交替移动又会使 Shader 的输入位置来回跳变。

决定由 App 解释 DOM Pointer Events、维护当前候选并稳定选择一个 Pointer，SDK 接收单个实时快照，再供 Shader 读取。Pointer 跟踪和 Drawing 共享浏览器事件，但分别维护选择与交互状态：快照只描述当前输入，不表示正在绘制，也不进入笔画、撤销历史或文稿保存。

本决策补充 [SDK 与 App 边界](sdk-app-boundary.md) 中的宿主输入职责；SDK 仍不接收 DOM 事件。此处 Pointer 指设备输入快照，与 App 设置的 CSS 鼠标光标样式分别处理。

## 职责与输入契约

- App 在 Canvas 上监听 Pointer Events，解释设备、按钮、悬停及捕获状态，并维护多个候选。候选只保存当前状态，不保存轨迹或事件历史。
- SDK 通过 `setPointerState()` 接收 `N1PointerState`，字段为 `x`、`y`、`pointerType`、`buttons`、`flags`。SDK 校验、复制并规范化快照，不重新推断 Hover 或选择设备。
- Shader 通过 `n1_pointer()` 读取一个快照。接口不提供 `pointerId`、指针数量、候选数组、双指中心或间距。
- `clearPointerState()` 将 buttons 和 flags 清零，保留最后位置与设备类型。没有单独的 VALID 或 INSIDE 位，不能用最后坐标判断指针是否仍然活动。

位置采用 Canvas 实际渲染目标像素，左上角为原点：`x = (clientX − rect.left) × canvas.width / rect.width`，Y 同理。坐标允许越界，直接对应 fragment 的 `position.xy`；画布 resize 后用保存的 client 坐标重新换算，无需等待新的移动事件。没有候选、尺寸无效或坐标不合法时清除活动状态。

## 多指选择

每个 DOM `pointerId` 对应一个候选。发布快照时，只在仍有跟踪依据的候选中按以下顺序选择：

1. 已被 Drawing 输入接纳，且 Canvas 确认持有 Pointer Capture 的候选。
2. 仍在画布内、满足 Hover 条件的鼠标或手写笔。
3. 其余仍在画布内、可跟踪的接触候选。

同级优先保持当前选中的 ID；当前候选不可选后，再按候选进入顺序选择。因此第二根手指加入或移动，不会仅因为产生了最新事件就抢走第一根手指的位置；已捕获的笔也优先于后来加入的触摸。

Hover 表示仍在画布内、可跟踪的非接触状态。鼠标要求 buttons 为零；手写笔要求笔尖位 `1` 和橡皮擦位 `32` 都未按下，侧键位 `2` 可以与 Hover 共存。Touch 和 UNKNOWN 不产生 Hover。buttons 保留浏览器原始位域，不能用所有设备通用的 `buttons != 0` 判断笔尖接触。

选择资格以捕获或当前位置等跟踪依据为准，不能仅凭缓存中的最后坐标继续发布。离开、取消、丢失捕获或强制结束后，不应凭旧位置复活一个已经失去依据的候选。

位置证据只来自位置事件：`pointermove`、`pointerdown`、`pointerup`。`pointerenter` 只建立候选，不构成位置证据，因此在收到首个位置事件之前，该候选不参与发布（被捕获的候选例外，它本身就在事件流中）。

这条降级是对平台合成边界事件的应对：Chromium 给悬停的笔会合成一个默认属性的假鼠标进入（`pointerType` 为 mouse、编号 1、无倾斜），之后既没有 move，也可能永远没有 leave。只有边界事件的候选因此不显示光圈，直到它自己报出位置；已经用位置事件确认过的静止悬停不受影响，停多久都不会被清掉。

该规则的由来、日志证据与必现路径见 [Shader Pointer 悬停位置冻结调查记录](../investigations/pointer-hover-freeze.md)；修复后仍未处理的候选生命周期问题见 [Pointer 候选生命周期](../hardening/pointer-candidate-lifetime.md)。

## Pointer Capture 与事件生命周期

Canvas 上的事件监听使用默认 `capture: false`。这是 DOM 事件传播阶段的选择，与 `setPointerCapture(pointerId)` 分别处理：后者将该 ID 后续的 Pointer 事件交给 Canvas，使交互移出画布后仍能继续。`pointerenter` 和 `pointerleave` 不冒泡，直接监听 Canvas 即可接收。

Pointer 跟踪先于 Drawing 的数量限制和工具过滤执行，因此未参与绘制的 Hover 也能更新。只有现有 Drawing 输入接受一次按下后，才显式调用 `setPointerCapture()`；不为 Hover 或第三根未接纳的手指额外申请捕获。选择时同时检查 Drawing 集合和 `hasPointerCapture()`，不把所有 DOM 按下候选都视为已捕获。

浏览器可能为触摸等直接操作设备提供隐式 Pointer Capture；App 不把它自动等同于 Drawing 接纳。因此第三根手指即使被浏览器隐式捕获，也不会获得上述第一优先级。

| 事件或边界 | Pointer 与交互处理 |
| --- | --- |
| `pointerenter` / `pointermove` | 建立或更新候选；根据当前画布矩形计算位置和 Hover。未参与 Drawing 的移动也处理。 |
| `pointerdown` | 先记录候选；Drawing 接受后申请捕获，再同步实际捕获状态并发布快照。 |
| `gotpointercapture` | 同步捕获资格并重新选择，不另起绘制或手势。 |
| `pointerleave` | 未捕获候选退出；已确认捕获的候选保留，可继续发布越界位置，但不产生 Hover。 |
| `pointerup` | 更新释放事件的坐标和原始 buttons，清除捕获资格。画布内鼠标或笔可继续跟踪；Touch、UNKNOWN 和画布外候选退出。结束对应交互并释放捕获。 |
| 正常释放后的 `lostpointercapture` | 不重复结束 Drawing；允许保留已确认的画布内 Hover，不凭空将按下状态改成 Hover。 |
| 交互中的意外 `lostpointercapture` | 删除对应 Drawing 输入，以 cancel 结束该输入对交互的参与，并删除对应候选；双指场景可按现有规则退回单指平移。 |
| `pointercancel` | 删除候选，并取消对应交互输入；不在同一事件上恢复 Hover。 |
| 窗口 blur / reset / destroy | 释放已有捕获、清空候选并清除 SDK 活动状态；destroy 同时移除监听。 |
| 强制结束当前笔画 | 释放已有捕获，仅保留已确认的画布内 Hover；仍按下的接触候选退出。 |

捕获期间根据最新 client 坐标和当前画布矩形判断内外，不能只依赖可能受捕获影响的 enter/leave 顺序。每个已接纳指针分别申请和释放捕获，捕获并不将多个指针合并成一个。

Pointer 快照每次移动只使用外层事件的当前状态，Drawing 继续消费已有的 coalesced samples。`pointerup` 可以更新 Pointer 快照，但不向 Stroke 追加绘制点，沿用 [pointerup 只结束 Stroke](0001-pointerup-stroke-end.md) 的决定。

## 双指与更多指针的实际行为

以下以可绘制图层、画笔工具、两根手指 A 和 B 为例：

| 操作 | Drawing / 视图 | Shader Pointer |
| --- | --- | --- |
| A 按下 | 开始当前笔画，接纳并捕获 A。 | 选择 A，类型为 Touch，无 Hover。 |
| B 按下 | 取消 A 尚未完成的笔画，接纳并捕获 B，进入双指手势。 | A、B 同级，保持 A。 |
| 两指移动 | 依据中心位移平移，依据间距比例缩放；不处理旋转。 | 继续采用 A 的位置，不返回手势中心。 |
| B 先抬起 | 剩余 A 转为单指平移。 | 保持 A。 |
| A 先抬起 | 剩余 B 转为单指平移。 | 切换为 B。 |
| 最后一根抬起 | 结束手势；再次按下才开始新笔画。 | 若无其他可选候选，清除 buttons / flags，保留最后位置和设备类型。 |

Drawing 同时最多接纳两个按下指针。第三根手指仍可进入 Pointer 候选集，但不加入当前手势、不由这条逻辑显式申请捕获，也不会在已有两根保持捕获时抢走选择。前两根退出后，它可能成为 Shader 候选；这不会自动将其补入 Drawing 手势，需要新的按下事件才能被接纳。

设备选择与手掌抑制分别处理。现有 Drawing 逻辑未按设备过滤第二个输入，因此“笔 + 手指”也可能取消当前笔画并进入双指手势；Shader 优先保持捕获笔不代表绘制链路会忽略手掌。

## 渲染与取舍

快照变化只为已启用、已提交且声明 `n1_animation_pointer bool true` 的图层请求普通 RAF；同一帧前多次更新合并为最新快照。从首个依赖图层开始重建后续启用图层，保留前缀缓存。真正开始渲染时上传一次共享 Pointer Uniform，本帧执行的各图层读取同一快照。动画暂停或帧率为零不阻止该普通重绘，Pointer 自身不建立持续刷新源。

采用单个稳定选择的 Pointer，使 Shader 能直接表达光标或悬停反馈，同时将设备仲裁留在掌握 DOM 生命周期的 App。相比向 Shader 暴露完整多指集合，它减少了公开接口和 Shader 作者需要处理的生命周期，但不能直接支持双指 Shader 效果；相比使用最新事件来源，它避免了两指交替移动时的位置跳变；相比复用 Drawing 点集，它保留了独立 Hover 和原始按钮语义。

未来若需要多指 Shader、手掌抑制或将手势中心作为输入，应分别明确接口和选择规则，不能通过静默改变当前单 Pointer 的含义实现。

## 实现参考

- [Canvas 输入与捕获处理](../../packages/app/src/input/canvas-input.ts)
- [候选跟踪与稳定选择](../../packages/app/src/input/pointer-tracker.ts)
- [绘制与双指手势](../../packages/app/src/input/interaction-machine.ts)
- [SDK 快照入口](../../packages/sdk/src/n1paper.ts)
