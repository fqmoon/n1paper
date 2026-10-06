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

```text
viewportSpeed = viewport 位移 / viewport 宽度 / 经过时间（秒）
```

其单位是 `viewport-width / second`。因此，`viewportSpeed = 1` 表示该点相对前一点的入段位移，在一秒内相当于一个 viewport width。

`viewportSpeed` 是相对前一个输入样本的入段速度，而不是整条 Stroke 的平均速度。首个样本以及 timestamp delta 非正时，App 使用有限的速度 fallback；当前实现为 `0`。

### 2. 数据流、默认半径与 Shader ABI

用于速度计算的 pointer timestamp 仅存在于 App 输入层（不等于 SDK 的 Stroke 时间或 Shader 的 render time）。App 在采样时根据位置、pointer timestamp 与当时的 viewport 计算 `viewportSpeed`，并读取 SDK 按 Layer 持有的 Brush `baseWidth`，在传入 SDK 前计算最终 world-space `radius`：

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
- **稳定性问题仍需单独处理**：视口相对速度不等于速度滤波，也不承诺单凭该单位消除 trackpad 的宽度抖动。速度滤波属于独立的后续行为定义。
