[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# SDK 输入防护待办

## 目的

记录 `N1Paper` 公共 API 仍需核对与补齐的输入校验及异常恢复能力；部分基础校验已经存在，以下要求不应全部解读为尚未实现。目标是让第三方宿主即使绕过 App 的 `CanvasInput`，也不能通过错误参数破坏 Viewer、活动 stroke、WASM 或 GPU 状态。

本文只描述 hardening 要求，不改变现有 API，也不把浏览器输入策略移入 SDK。Pointer 管理、键盘状态和坐标采集仍属于宿主。

## P0：防止状态损坏

### 视图数值

- `pan(dx, dy)` 必须拒绝 `NaN`、`Infinity` 和非 number 参数，校验成功后才能修改 Viewer。
- `zoomAt()` 与 `transformView()` 除有限数和正 zoom 外，还应限制会使 Viewer 计算结果溢出的输入。
- 所有视图更新必须先在局部变量中计算并完整校验 `left`、`top`、`zoom`，然后一次性写入 Viewer；失败时不得部分修改 Viewer、请求渲染或发送 `viewchange`。
- zoom 的最小值和最大值需要形成 SDK 常量；具体范围应根据 Viewer 精度与可用交互范围确定，不能由 App 私自限制。

### Stroke sample 数值

- `x`、`y` 继续要求为有限 number。不要默认限制在 Canvas 边界内：pointer capture 和外部设备可能合法地产生 Canvas 外坐标；应把契约明确为有限的 view-space 坐标。
- 绘制 Point 的 `radius` 是调用方计算的最终 world-space 半径；SDK 公共入口与 Layer 边界拒绝非正值，以及缩为 `f32` 后溢出或下溢至零的值。后续仍需考虑 world-space 坐标转换后的有限性。
- pressure、速度、倾角与采样时间不属于 SDK Point 输入；采样策略与宽度比例计算由 App 或其他调用方负责，不应在 SDK 重新归一化。
- 任一 sample 校验失败时，不能向 Layer/WASM 写入部分点数据。失败后的活动 stroke 必须仍可继续、取消或结束。

### Stroke 生命周期异常安全

- `beginStroke()` 只有在 Layer/WASM 成功创建 stroke 后才能标记为 active；现有顺序应由故障注入测试锁定。
- `endStroke()` 或 `cancelStroke()` 的底层调用抛错时，SDK 与 Layer 的活动状态不得分叉。
- 为结束失败定义唯一恢复语义：要么保证回滚后 stroke 仍 active，可再次取消；要么强制清理双方状态并进入 idle。不能只修改一侧布尔值。
- `destroy()` 遇到活动 stroke 清理失败时仍应尽力释放其他 Layer、WASM 和 GPU 资源，并保证重复调用安全。

## P1：明确公共对象契约

### Brush

- `setBrush()` 不能只检查 truthy；应验证对象满足 SDK Brush contract，而不是依赖 `instanceof`，以兼容跨 realm 或宿主包装对象。
- `baseWidth` 必须是有限正数。
- Brush 当前只有 `baseWidth`，不再包含 `color` 或 `type`；旧字段的校验要求不再适用。颜色属于 Material 参数，工具类型由 `beginStroke(sample, type)` 选择，其 `draw` / `erase` 枚举检查已经存在。
- Draw 与 Erase 都使用调用方给出的最终 world-space `radius`，不从 Brush 派生半径；SDK 已校验它为正的有限 f32。橡皮宽度属于 App，不应为旧 Brush 橡皮模型新增 SDK 校验。
- 宿主负责在手势开始时固定用于计算 Point 的基础宽度；后续仍需保护错误 Brush 对象不会破坏其配置与持久化契约。
- `hexToU32RGBA()` 应严格验证完整的颜色格式；非法字符串应抛出明确错误，而不是把无法解析的分量静默变成零。

### Canvas 与初始化状态

- `N1Paper.create()` 应在初始化 GPU/WASM 前验证 Canvas 所需能力，并对错误对象给出明确的 `TypeError`。
- 公共方法应区分未初始化、已初始化和已销毁状态，不能只依赖若干 nullable 字段和 `destroyed` 布尔值间接报错。
- `getView()`、`resize()` 和渲染相关方法在未完成初始化时应给出稳定的 SDK 错误，而不是泄漏 `null` 属性访问异常。

### Resize

- `resize(width, height)` 必须拒绝非 number、非有限值、负数和零。
- 明确是否接受小数；若 Renderer 最终需要整数像素，应在 SDK 边界统一转换或拒绝。
- 在创建 GPU texture 前检查设备尺寸上限，错误尺寸不能先释放旧资源或留下半初始化资源。

## P1：文件输入资源边界

现有 PAPER/LAYER 导入已经校验结构、索引、版本和 stroke codec，并采用 candidate 原子替换。还需补充资源消耗防护：

- 为整个文件、单个 payload、Layer 数量以及 PNTS/STRK 条目数定义可配置或固定上限。
- 在 WASM 分配和 GPU buffer 创建前完成长度、stride、乘法溢出与设备限制检查。
- 超限输入应在修改现有文稿前失败，并释放所有 candidate 资源。
- 错误信息应区分格式错误、版本不兼容、资源超限和底层分配失败，便于宿主决定是否提示用户重试。

## 公共错误语义

- 参数类型或数值错误使用 `TypeError`；合法类型但超出支持范围使用 `RangeError`；生命周期冲突使用稳定的 SDK `Error`。
- 校验错误必须发生在任何状态修改、事件发送、渲染请求、WASM 写入或 GPU 分配之前。
- 不静默 clamp，除非该字段的公开 contract 明确规定归一化行为；SDK Point 输入不再包含 pressure 或速度，App 自行负责其宽度比例规则。
- 错误消息应指明 API 与字段，但不暴露 Layer、WASM 指针或 Renderer 内部实现。

## 验收测试

- 为每个数值入口覆盖 `undefined`、错误类型、`NaN`、正负 `Infinity`、边界值和超限值。
- 验证错误输入前后 Viewer 快照、活动 stroke、timeline、事件次数和渲染请求均保持预期状态。
- 对 Layer/WASM/GPU 操作注入异常，覆盖 stroke 开始、结束、取消、resize 和 PAPER candidate 构建失败。
- 验证非法 Brush 不破坏画笔配置，并分别验证 Draw / Erase 的非法 sample radius 在写入 WASM 前被拒绝。
- 验证超大 PAPER、畸形长度和整数乘法溢出在分配前被拒绝，原文稿保持不变且 candidate 全部释放。
- 保留正常 Canvas 外坐标、有效 world-space radius、wheel zoom、双指 `transformView()` 和合法 PAPER 导入的回归测试，防止 hardening 误伤既有行为。
