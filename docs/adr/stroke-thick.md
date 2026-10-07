[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：基于视口相对速度的动态笔触粗细设计

## 状态
已批准 (Approved)。本文的速度单位与输入边界仍适用；Point 字段及计算归属按现行 Point / Radius / Layer Color 模型更新。

## 背景

动态笔触粗细需要一个与运笔速度相关、但不依赖显示设备物理规格的度量。设计中存在两种主要方向：

1. **物理坐标系**：使用真实的物理长度单位（如厘米或英寸/秒）度量绝对速度。
2. **视口相对坐标系（已采纳）**：使用输入采样点在 viewport 中的位移，相对于 viewport 宽度和经过时间进行归一化。

输入采样时的 viewport 速度不能在笔画重放或 viewer zoom 改变后，由当前 viewer、world position 可靠恢复。因此 App 在采样时使用它计算最终半径；重放与 Shader 使用保存的半径，不再需要原始速度。

## 决定

### 1. 速度语义

继续使用**视口相对速度**，而不是 `mm/s` 或其他物理速度单位。App 输入层的 `viewportSpeed` 定义为：

drawing stroke 的 brush radius 使用 **short-window velocity estimate**，替代相邻样本的 **per-sample instantaneous velocity**：

```text
distance = Σ hypot(Pi.x - Pi-1.x, Pi.y - Pi-1.y)
elapsedUs = Pn.timestampUs - Pk.timestampUs
viewportSpeed = distance / elapsedUs × 1_000_000
```

输入的 x/y 已按 viewport width 归一化，因此无需再次除以宽度。单位仍是 `viewport-width / second`；`viewportSpeed = 1` 表示窗口内平均每秒走过一个 viewport width 的路径长度。使用累计 segment distance，而不是首尾直线距离，也不是整条 Stroke 的平均速度。

App 为每笔 draw 独立维护估计器。窗口按时间定义。App 设置的“输入 → 粗细平滑强度”使用 0–100、每 10 一档的带刻度滑杆，默认强度 20，说明通过名称后的圆圈问号悬停或点击查看。该 UI 控制的实现仍是速度估计平滑，不直接对 radius 或位置做滤波。强度是用户侧的无单位参数，并非毫秒；通过独立映射转换为窗口大小。当前正强度恰好映射到同数值的毫秒窗口（10–100ms），这是可替换的实现选择。强度 0 明确表示关闭平滑，使用相邻样本的瞬时速度；首点或非正时间差返回 `0`。本地保存的是强度（`n1paper.app.speed-smoothing-strength`），不写入 Paper；无效或不可读取的保存值回退到默认强度。每笔开始时读取设置并锁定，修改只对下一笔生效，不重建输入监听器或打断当前 Stroke。启用平滑时的历史保留规则为：保留窗口内样本及紧邻窗口起点的一个前驱；若恰有 cutoff 样本，直接以该样本为起点。不插值边界，因此实际覆盖时间可能超过 20ms；低采样率时仍可使用跨越窗口边界的实际 segment。

首点速度为 `0`。启用平滑时，遇到非正 timestamp delta 时，沿用上一次有限估计（没有则为 `0`），同时仅将估计器历史重建到当前样本；不修改 raw timestamp。非有限 timestamp 清空估计历史并沿用上次有限估计，后续首个有效样本重新以 `0` 播种。所有估计输出均有限。stroke 结束、取消或转为其他交互状态时清空估计器。

窗口用于稀释 timestamp jitter，不承诺消除所有宽度变化：起笔或重建时间基准后的历史不足时，极短首段仍可能产生高速度；异常长间隔也仍参与真实 elapsed。原始位置、timestamp、sample 数量与顺序不因此改变，position stabilization 是独立问题。

`InputPoint` 仅携带原始位置、pressure、pointer timestamp 等输入数据，不携带派生速度；输入适配层不再计算逐段速度。drawing radius 的正常在线速度来源是 `ViewportSpeedEstimator`，包括强度 0 时的相邻样本瞬时速度；起笔阶段还允许下述一次后验估计。pan、双指手势及 eraser 固定半径不使用该估计器。

### Startup radius backfill

每笔 draw 的起点仍立即显示。正速度窗口成熟前，App 输入时确定的 radius 是 provisional；首次收到距首点至少一个锁定窗口时长的 sample 后，以首点到该 sample 的累计 segment distance 除以实际 elapsed，得到单位为 viewport-width / second 的 initialSpeed。不使用首尾 chord，不插值窗口边界。

对 startup 范围内每个点，App 以 `t = clamp((timestampUs - firstTimestampUs) / startupWindowUs, 0, 1)`，将 initialSpeed 渐进混合到保存的原始在线估计速度，再调用原有 radius 公式。P0 使用 initialSpeed，窗口末端保留正常在线 radius；pressure 与锁定的 baseWidth 不变。

App 通过 `replaceActiveStroke(samples)` 整笔重写当前未提交的 active drawing stroke，然后继续正常实时 append。每笔最多回填一次，回填后释放 startup 输入与派生值缓存。SDK 只重建 drawing context 与其 GPU points、metadata、AABB，不修改 committed history、timeline、Undo/Redo 或 committed spatial index；replace 不提交、不新增 undo step、不触发 contentchange，但会 invalidate Layer 并请求 render。

短 stroke 或 dot 在窗口成熟前结束时不回填。强度 0 关闭平滑，也关闭 startup backfill。startup 期间遇到非有限或非递增 timestamp 时，放弃该笔回填，在线 estimator 继续既有重建与恢复行为；不跨异常时间基准推算原始起点。initialSpeed 只有在 elapsed 为正且结果有限时使用。

这只是 active drawing radius 的后验修正，不改变 x/y、raw input samples、timestamp、sample 数量或顺序，不改变 pointermove/coalesced events 或 pointerup 边界，也不是位置 smoothing，不解决 trackpad position jitter。

### 2. 数据流、默认半径与 Shader ABI

用于速度计算的 pointer timestamp 仅存在于 App 输入层（不等于 SDK 的 Stroke 时间或 Shader 的 render time）。App 输入适配层按当时的 viewport 归一化位置并保留 pointer timestamp；drawing 交互通过 stroke-local `ViewportSpeedEstimator` 计算 `viewportSpeed`，并读取 SDK 按 Layer 持有的 Brush `baseWidth`，在传入 SDK 前计算最终 world-space `radius`：

```text
pressureFactor = pressure == -1 ? 1 : 0.4 + 0.6 × pressure
normalizedSpeed = clamp-with-rules(viewportSpeed, 0, 7)
speedFactor = max(0.3, 1 - normalizedSpeed × 0.1)
radius = baseWidth × pressureFactor × speedFactor
```

缺失 pressure 以 `-1` 表示；实际 pressure 必须是有限 `[0, 1]` 值，App 在计算半径时拒绝非法值。速度规范化规则为：NaN、`-Infinity` 和负值映射为 `0`，`+Infinity` 和大于 `7` 的值映射为 `7`。这是 App 的计算规则，SDK 不再根据 pressure 或速度重算半径。

SDK 的 Point 仅包含 `x`、`y`、`radius`。pressure、viewportSpeed、tilt、orientation、timestamp 与 color 均不存入 Point，Shader API 也不能读取这些 Point 输入属性；Layer 独立持有 color 与 Material。默认 Material 的单点半径直接取 Point `radius`；Segment 使用 Exact Uneven Capsule。

### 3. Segment 几何与擦除参考

当前内置默认 Shader 使用 Exact Uneven Capsule SDF：圆心沿相邻 Point 的连线移动，半径在两端值之间线性变化，形成圆盘扫掠。CPU/WASM 橡皮擦的多 Point 命中检测与该 reference geometry 一致，包括短 Segment 和包含关系的退化规则；命中后仍擦除整条 Stroke，不切割笔画。几何定义及 AA、旧 PAPER、自定义 Shader 的边界统一见 [Shader API](../../packages/sdk/src/shader-api.md)。

此几何更新不改变本决策的速度单位、采样时确定半径或原始输入样本保留规则，也不自动替换旧 PAPER 保存的 Shader 源码。

当前 PNTS v4 每点保存三个 `f32`（12 bytes），旧 PNTS v3 不自动迁移。旧 Shader 若访问已移除的 Point 属性，需自行迁移。

### 4. 输入样本边界

展开 `getCoalescedEvents()` 时，所有原始 coalesced sample 都必须保留，并按照原始顺序进入 Point 序列；不得为了速度或宽度稳定性而丢弃、插值或重排原始 sample。原先保持 `pointerup` endpoint 补齐语义的约定已由 [pointerup 只结束 Stroke，不补绘制点](0001-pointerup-stroke-end.md) 取代；该决策已批准，App 输入实现已更新。

## 决策依据

### 1. 浏览器技术限制与隐私安全

现代 Web 浏览器为了保护用户隐私、防止指纹追踪，严格限制了对屏幕真实物理尺寸和硬件每英寸像素数（DPI/PPI）的访问。同时，操作系统和外接显示设备（如投影仪或电视）也往往无法报告准确的物理硬件规格。因此，任何基于绝对物理尺寸的计算在 Web 平台上都无法保证稳定性和准确性。

### 2. 人体工程学与设备交互自适应

人类在不同尺寸的屏幕上书写时，其运笔的生理幅度和物理速度具有天然的适应性：

- **小屏幕（如手机）**：手部运笔空间有限，通常仅通过手指或手腕进行微小幅度的移动，运笔的绝对物理速度较慢。
- **大屏幕（如平板、电子白板）**：手臂挥洒空间大，运笔通常是手腕或整臂的大幅度移动，运笔的绝对物理速度极快。

如果采用统一的绝对物理速度作为度量，用户在小屏幕上将很难通过舒适的手速画出纤细的线条，而在大屏幕上则可能因为手臂正常的划动导致线条过度收缩。采用 viewport 宽度归一化的速度，相当于根据画布大小缩放速度灵敏度，使不同设备上的相对视觉反馈更一致。

### 3. 采样时确定半径，重放时复用

App 在采样时确定 `radius` 并写入 Point；重放、导入及 Shader 复用的是最终半径，而不是重新计算输入速度。当前 viewer 的 zoom 或后续相机状态不会改变已保存的半径。

## 后果

- **多端体验一致**：速度以 viewport width 为参照，避免依赖 DPI 换算和不可靠的物理尺寸。
- **重放语义稳定**：默认 Material 与自定义 Shader 使用保存的 Point `radius`；重放时不会按当前 viewer zoom 重新解释输入速度。
- **默认响应明确**：App 计算半径时使用 `max(0.3, 1 - normalizedSpeed × 0.1)`，速度规范化到 `[0, 7]`。
- **接口边界明确**：PNTS v4 与 Shader API 仅向 Point 暴露位置和最终半径；旧格式、旧 Shader 按各自兼容规则处理，不提供已移除字段的自动恢复。
- **稳定化边界明确**：默认强度 20 当前对应 20ms 路径速度窗口，用于缓和 timestamp jitter 的逐点导数放大；强度 0 关闭该稳定化。不承诺所有笔迹平滑，起笔冷启动通过一次 startup radius backfill 缓解；时间基准重建、position jitter 及其他宽度问题仍需独立评估。
