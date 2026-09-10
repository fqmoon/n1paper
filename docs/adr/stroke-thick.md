[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：基于视口相对速度的动态笔触粗细设计

## 状态
已批准 (Approved)

## 背景

动态笔触粗细需要一个与运笔速度相关、但不依赖显示设备物理规格的度量。设计中存在两种主要方向：

1. **物理坐标系**：使用真实的物理长度单位（如厘米或英寸/秒）度量绝对速度。
2. **视口相对坐标系（已采纳）**：使用输入采样点在 viewport 中的位移，相对于 viewport 宽度和经过时间进行归一化。

Shader 还必须能够在笔画重放和 viewer zoom 改变后得到与采样时一致的速度语义。Point 只有在采样时才能确定当时的 viewport 速度；Shader 不能从当前 viewer 的 zoom、world position 和 timestamp 可靠地恢复采样时的 viewport 速度。

## 决定

### 1. 速度语义

继续使用**视口相对速度**，而不是 `mm/s` 或其他物理速度单位。Point 的 `viewportSpeed` 定义为：

```text
viewportSpeed = viewport 位移 / viewport 宽度 / 经过时间（秒）
```

其单位是 `viewport-width / second`。因此，`viewportSpeed = 1` 表示该点相对前一点的入段位移，在一秒内相当于一个 viewport width。

`viewportSpeed` 是相对前一点的入段速度，而不是整条 Stroke 的平均速度。首点以及 timestamp delta 非正的 Point 也必须具有有限的 `viewportSpeed` 值；本 ADR 不进一步规定这些情形所使用的具体有限 fallback 数值。

### 2. 数据流与 Shader ABI

`viewportSpeed` 在输入采样时根据当时的 viewport 数据确定，并作为 Point 的持久化属性随 Point 保存、传递和重放。它不是仅存在于 DOM 输入事件或渲染期间的临时派生值。

新的 Shader ABI 公开 Point 的 `viewportSpeed`。默认 Material 直接使用该属性进行速度相关的宽度计算，不再从 world position 与 timestamp 推导速度，也不使用当前 viewer 的 zoom 反推采样时的速度。默认宽度响应为：

```text
width = baseWidth × max(0.3, 1 - viewportSpeed × 0.1)
```

在 Shader 进行宽度计算前，`viewportSpeed` 必须规范化到 `[0, 7]`：NaN、`-Infinity` 和有限负数规范化为 `0`；`+Infinity` 规范化为最大有效速度 `7`；有限值超过 `7` 时也取 `7`。因此非有限输入不会把宽度计算传播为非有限结果。

这意味着本决定包含真实的数据模型和 ABI 变化，而不只是单位名称或文案修改：Point 的持久化结构和公开 Shader ABI 均发生破坏性升级。旧 Point 数据和旧 Shader ABI 不需要兼容；本次升级不承担旧数据迁移或旧材质继续工作的承诺。

### 3. 输入样本边界

展开 `getCoalescedEvents()` 时，所有原始 coalesced sample 都必须保留，并按照原始顺序进入 Point 序列；不得为了速度或宽度稳定性而丢弃、插值或重排原始 sample。`pointerup` endpoint 的补齐语义保持不变。

## 决策依据

### 1. 浏览器技术限制与隐私安全

现代 Web 浏览器为了保护用户隐私、防止指纹追踪，严格限制了对屏幕真实物理尺寸和硬件每英寸像素数（DPI/PPI）的访问。同时，操作系统和外接显示设备（如投影仪或电视）也往往无法报告准确的物理硬件规格。因此，任何基于绝对物理尺寸的计算在 Web 平台上都无法保证稳定性和准确性。

### 2. 人体工程学与设备交互自适应

人类在不同尺寸的屏幕上书写时，其运笔的生理幅度和物理速度具有天然的适应性：

- **小屏幕（如手机）**：手部运笔空间有限，通常仅通过手指或手腕进行微小幅度的移动，运笔的绝对物理速度较慢。
- **大屏幕（如平板、电子白板）**：手臂挥洒空间大，运笔通常是手腕或整臂的大幅度移动，运笔的绝对物理速度极快。

如果采用统一的绝对物理速度作为度量，用户在小屏幕上将很难通过舒适的手速画出纤细的线条，而在大屏幕上则可能因为手臂正常的划动导致线条过度收缩。采用 viewport 宽度归一化的速度，相当于根据画布大小缩放速度灵敏度，使不同设备上的相对视觉反馈更一致。

### 3. 采样时确定，重放时复用

将 `viewportSpeed` 在采样时写入 Point，可以让原始输入、持久化数据、导入数据和 Shader 对同一 Point 序列使用同一速度语义。当前 viewer 的 zoom 或后续相机状态不会改变已经采集的速度值。

## 后果

- **多端体验一致**：速度以 viewport width 为参照，避免依赖 DPI 换算和不可靠的物理尺寸。
- **重放语义稳定**：默认 Material 读取持久化的 `viewportSpeed`，不会因为重放时的 viewer zoom 与采样时不同而重新解释速度。
- **默认响应明确**：宽度使用 `max(0.3, 1 - viewportSpeed × 0.1)`，并在 Shader 内将速度规范化到 `[0, 7]`。
- **升级范围明确**：Point 持久化格式和 Shader ABI 需要同步升级；旧数据与旧材质无需兼容。
- **稳定性问题仍需单独处理**：视口单位和持久化 `viewportSpeed` 本身不等于速度滤波，也不承诺单凭本次升级消除 trackpad 的宽度抖动。速度滤波属于独立的后续行为定义。
