[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 动态笔触粗细设计

## 状态与决策

已批准。App 根据输入采样时的视口相对速度、pressure 和画笔基础宽度计算最终 world-space radius，SDK 保存并复用该半径，不根据原始输入属性重新计算。

本文负责速度单位、半径公式与 App/SDK 计算边界。在线速度窗口、整笔半径后验回填、独立的位置平滑及其共用生命周期统一见 [轨迹输入平滑](stroke-input-smoothing.md)。

## 速度语义与选择理由

速度使用 viewport-width / second，而不是 mm/s 等物理单位。输入位置在采样时按 viewport width 归一化；`viewportSpeed = 1` 表示平均每秒走过一个 viewport width 的路径长度。使用累计 segment distance 而非首尾直线距离，具体窗口规则见 [轨迹输入平滑](stroke-input-smoothing.md)。

采用视口相对速度的理由：

- Web 浏览器限制真实屏幕尺寸及 DPI/PPI 信息，操作系统和外接设备也未必可靠报告物理规格，无法稳定换算绝对物理速度。
- 不同尺寸屏幕上的书写动作幅度不同。以 viewport width 为参照缩放速度灵敏度，旨在让不同设备上的相对视觉反馈更一致，而不是要求相同物理运笔速度。
- 采样时的 viewport 速度不能在重放或 viewer zoom 改变后，由当前 viewer 和 world position 可靠恢复。因此半径必须在采样时确定，重放时复用。

## 半径公式

App 输入适配层保留原始位置、pressure 与 pointer timestamp，不在 `InputPoint` 中携带派生速度。drawing 交互从速度估计器取得 viewportSpeed，并读取 SDK 按 Layer 持有的 Brush baseWidth，在传入 SDK 前计算半径：

```text
pressureFactor = pressure == -1 ? 0.4 : 0.4 + 0.6 × pressure
normalizedSpeed = clamp-with-rules(viewportSpeed, 0, 7)
speedFactor = max(0.3, 1 - normalizedSpeed × 0.1)
radius = baseWidth × pressureFactor × speedFactor
```

缺失 pressure 以 -1 表示，并使用基线 0.4，而不是满宽。鼠标报告恒定值，触摸按平台上报一个与笔不可比的数值，两者都无法当作真实笔压，因此都归为缺失；只有 pen 的真实 pressure 会在 0.4～1.0 之间改变宽度。这样同一 Brush 在鼠标、触摸与笔之间保持相同粗细，不会因为设备不同而让手机上写出的字比桌面上细一截。Brush 的默认 baseWidth 为 0.008 world，配合基线 0.4 使默认档位的屏幕上粗细与旧的满宽因子、0.003 world 组合接近。实际 pressure 必须是有限的 [0, 1] 值，App 在计算半径时拒绝非法值。速度规范化规则为：NaN、-Infinity 和负值映射为 0，+Infinity 和大于 7 的值映射为 7。这是 App 的计算规则，SDK 不根据 pressure 或速度重算半径。

在线半径与后验修正复用同一公式，逐点 pressure 和每笔锁定的 baseWidth 不变。原始采样时间只用于 App 输入处理，不等于 SDK 的 Stroke 时间或 Shader 的 render time。

## App / SDK 边界与保存语义

SDK 的 Point 仅包含 x、y、radius；pressure、viewportSpeed、tilt、orientation、timestamp 与 color 均不存入 Point，Shader 也不能读取这些 Point 输入属性。Layer 持有 Material，颜色由其 Shader 参数声明与当前参数值提供，不再有独立的 Layer color。

新提交的笔画保存最终半径；重放、导入与 Shader 复用保存值，不重新计算输入速度。当前 viewer zoom 或后续相机状态不会改变已保存的半径。

默认 Material 的单点半径直接取 Point radius，Segment 使用 Exact Uneven Capsule；CPU/WASM 橡皮擦按相同 reference geometry 检测，命中后擦除整条 Stroke，不切割笔画。几何、AA、自定义 Shader 及旧 Shader 的边界见 [Shader API](../../packages/sdk/docs/shader-api.md)，Point 存储与旧格式兼容规则见 [Paper 文件格式](paper-file-format.md)。

## 输入边界

展开 `getCoalescedEvents()` 时，保留所有原始样本并按原始顺序处理，不为了宽度稳定性丢弃、插值或重排样本。位置平滑只改变 derived 几何，速度仍读取 raw 输入；具体语义见 [轨迹输入平滑](stroke-input-smoothing.md)。

原先保持 pointerup endpoint 补齐的约定已由 [pointerup 只结束 Stroke，不补绘制点](0001-pointerup-stroke-end.md) 取代。时间异常与采样接口选择的实验依据见 [Pointer Events 采样调查](../investigations/pointer-event-sampling.md)。
