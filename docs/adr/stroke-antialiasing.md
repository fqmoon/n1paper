[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：笔画 AA 与亚像素覆盖

## 状态与决定

已接受 (Accepted)。默认 [rollerball-pen.wgsl](../../packages/sdk/src/rollerball-pen.wgsl) 当前采用下述**方案 2：最小屏幕宽度 + SDF gradient AA**，优先保持缩小后细笔画的可见性与覆盖稳定性。方案 1 是此前的实现；方案 3、4 尚未实现。本记录合并原有的最小屏幕宽度与 fragment bounds gradient AA 两份 ADR，集中记录四种路线及当前实现边界。

## 背景与术语

默认 Stroke material 对单 Point 求圆盘距离，对相邻 Point 求 Exact Uneven Capsule 距离，再取最近有符号距离 `min_distance`。SDF 描述边界距离；AA 将几何转换为像素 coverage，再用 `source_alpha = layer_color.a * coverage` 做预乘 src-over 合成。

这里的亚像素指笔画宽度或位置小于一个屏幕像素；灰度 AA 使用各颜色通道共用的 coverage，不涉及 RGB 子像素渲染。四种路线都可以输出这样的 coverage，区别在于如何估算覆盖，以及是否加宽渲染几何。

需要区分三个量：

- **几何宽度**：参与距离或面积计算的笔画宽度。
- **AA 覆盖范围**：coverage 非零的空间范围，可以超出几何边界。
- **总覆盖量**：多个像素的 coverage 之和；覆盖多个像素不等于这些像素都完全不透明。

本文 `px` 指渲染目标像素，`pixel_size = 1 / (resolution.x * viewer.zoom)` 是对应的 world-space 长度。

## 四种路线

| 方案 | 核心做法 | 亚像素细笔画的行为 | 实现状态 |
| --- | --- | --- | --- |
| 1. 原有 SDF gradient AA | 保留保存半径，用最近边界距离与 `fwidth` 构造 coverage ramp | 近边与远边的影响未被完整建模，亮度可能随亚像素相位波动 | 此前已实现，被方案 2 替代 |
| 2. 最小屏幕宽度 + SDF gradient AA | 渲染半径至少 0.5px，AA 半宽限制为 0.5～1px | 缩小后保持至少 1px 的几何宽度，优先维持可见性 | **rollerball-pen.wgsl 当前采用** |
| 3. 解析 coverage | 计算笔画形状与像素区域的相交面积 | 保留真实几何，细线通过降低 coverage 表现得更淡 | 未实现 |
| 4. 多采样 coverage | 在像素内多次采样，用平均值估计覆盖面积 | 近似真实覆盖，精度与成本取决于采样数及分布 | 未实现 |

### 方案 1：原有 SDF gradient AA

原有公式为：

```text
aa_width = clamp(0.5 * fwidth(min_distance), 1e-6 * pixel_size, pixel_size)
coverage = clamp(0.5 - min_distance / (2 * aa_width), 0, 1)
```

它用最近边界距离近似像素覆盖，适用于局部可视作单条边界的情况。取水平等宽直线、固定 AA 半宽 0.5px 的简化模型，笔画半宽为 `0 < r < 0.5`（单位 px）：中心线落在像素中心时，总覆盖为 `0.5 + r`；落在两行像素之间时，总覆盖为 `2r`。因此真实宽度越小，两种相位的亮度差异越明显，缩放或平移时可能表现为断续、闪烁。

此前按旧公式、fragment bounds 与 quad 导数进行的 CPU 复现也指向覆盖模型不适配薄形状，而非简单的 coverage 归零或几何查询漏点。仅调整 bounds 无法解决这一问题。

### 方案 2：最小屏幕宽度 + SDF gradient AA

在 Point 的局部渲染副本上加宽半径，同时限制 AA 半宽，继续使用最近边界距离的 coverage ramp。相比解析面积或多采样，该路线沿用现有 SDF、BVH 和合成结构；代价是低缩放下视觉宽度不再等于保存的几何宽度。当前具体公式与裁剪规则见下一节。

“加宽后再乘以真实宽度 / 渲染宽度来衰减 alpha”是此路线的一种覆盖量补偿变体，当前未采用。该比例对直线可作近似，不能直接保证圆点、圆头、变宽及交叠形状的面积正确。

### 方案 3：解析 coverage

对像素区域 `P` 与真实笔画形状 `S`，盒滤波的精确面积 coverage 为：

```text
coverage = area(P ∩ S) / area(P)
```

这是用几何公式计算面积，不要求在像素内增加 SDF 采样。水平等宽直线远离端点时，可直接计算笔画区间与像素垂直区间的重叠长度。例如 0.2px 宽的水平线完全落在一行内时 coverage 为 0.2；居于两行之间时各为 0.1，总覆盖量不随垂直平移改变。

在这一水平直线模型中，像素中心到中心线距离为 `d_px`、真实半宽为 `r_px`，可写为：

```text
coverage = clamp(0.5 + r_px - abs(d_px), 0, min(1, 2 * r_px))
```

这个公式不能直接当作任意方向或曲线的精确面积。SDK 的一般情况还需要处理斜线、圆头、单点圆盘与 Uneven Capsule；同一像素内多个形状交叠时，应求并集覆盖，直接累加面积会重复计数。

当前查询只保留一个 `min_distance`，通常不足以反推出精确面积。解析方案需要保留或重新查询足够的局部几何及交叠关系，不能简单地替换最后一行 coverage 公式。因此本次未采用，保留为后续路线。

### 方案 4：多采样 coverage

在一个像素内取多个位置，各自用 SDF 判断是否处于真实笔画内，再平均得到 coverage。这是面积积分的数值近似，有限采样仍可能漏掉极细笔画，并随采样相位产生波动；增加采样数可以提高精度，同时增加几何查询成本。

在 fragment shader 内显式多次查询 SDF 属于 supersampling，更接近 SSAA。硬件 MSAA 通常提供 rasterized primitive 的多采样覆盖；当前采用 fullscreen primitive，直接开启 MSAA 不会自动对 shader 内定义的笔画边界进行多次 SDF 判断，需要额外的按 sample 求值安排。`fwidth` 使用相邻 fragment 的导数，也不等于像素内部的多采样面积覆盖。

当前未采用此方案，避免增加每个像素的 BVH/SDF 求值成本。

## rollerball-pen.wgsl 当前实现

### 渲染半径与 AA

```text
MIN_HALF_PX = 0.5
min_radius = MIN_HALF_PX * pixel_size
r_eff = max(point.radius, min_radius)
aa_width = clamp(0.5 * fwidth(min_distance), min_radius, pixel_size)
coverage = clamp(0.5 - min_distance / (2 * aa_width), 0, 1)
```

`render_point()` 只改变局部副本。单点、线段、BVH 及未索引的 linear suffix 都使用相同的渲染半径下限。没有按真实宽度额外衰减 alpha，也没有解析面积或像素内多采样。

**1px 是最小几何宽度，不是最终 AA 覆盖范围。** 对固定 AA 半宽的等宽直线截面，coverage 在 `|d| < r_eff + aa_width` 内非零。最细笔画半径为 0.5px，AA 半宽为 0.5～1px，对应连续空间中的覆盖范围宽度为 2～3px。实际影响哪些像素取决于像素中心的位置；这不是每个像素都具有完全不透明的覆盖。

约 1px 的水平笔画中心线恰好位于 quad 两行之间时，两个采样点的边界距离可能近乎相等，`fwidth` 会接近零。0.5px 的 AA 半宽下限避免退化导数放大浮点误差，同时保留较大梯度的自适应 AA。

### 查询裁剪与 derivative guard

每个 Layer 继续通过 fullscreen stage 与 previous image 生成完整累计图像。Host 的 `n1_draw_bounds()` 按保存半径计算，仅供默认 Shader 优化查询，不限制自定义 Shader 的 raster 范围。

- BVH 的 centerline bounds 距离下界减去 `max(node.max_radius, min_radius)`，与加宽几何一致。
- 线性查询的 Stroke AABB 已包含保存半径，只额外外扩 `min_radius` 作为半径增长的保守上界，不重复添加保存半径。
- visible bounds = reference bounds + 0.5px 半径增长上界 + 1px AA padding，即外扩 1.5px。
- evaluation bounds = visible bounds + 1px derivative guard，即外扩 2.5px。

evaluation bounds 内评估 BVH/SDF，之外使用有限的正距离 `eval_padding`；所有 fragment 在分支汇合之后执行 `fwidth(min_distance)`，随后 visible bounds 外返回 previous image。`fwidth()` 之前不按 fragment 位置退出或 discard，避免在分歧控制流中求导。derivative guard 将 evaluation 外的 fallback 与可见 AA 边缘隔开。

evaluation bounds 同时是查询自身的上界：超出它不求真值，所以带内遍历的剪枝阈值与界外返回的常值就是同一个数。墨迹一侧按同一余量饱和，因此返回值是真实距离夹在这两条边界之间；两条边界的性质、余量取值的依据与配置写法见 [笔画距离查询双侧有界](stroke-distance-query-bounds.md)。本决策不改变可见范围，也不改变 Shader API。

## 后果与验证边界

- 保存的 Point 半径、PNTS、`.n1paper` 持久化、导入数据、Shader API 和 pipeline 结构均不因最小宽度改变。对外行为见 [Shader API](../../packages/sdk/docs/shader-api.md)。
- CPU/WASM eraser 仍按保存的 world-space 半径判定，不包含最小宽度增长或 AA fringe；低缩放下可见范围可能大于命中范围。
- 自定义 material 自行决定覆盖模型，不自动继承该下限；已保存文稿中的 Shader 源码仍按既有兼容规则加载。此前恢复 gradient AA 时，App 已停止随附独立的“呼吸”系统模板。
- 缩小后最细笔画维持至少 1px 几何宽度，极端缩放时不同笔画可能并拢。全屏 fragment 保留范围判断与 derivative 工作，昂贵查询仍局限在 evaluation bounds 内。本决策不定义 material influence 或 dirty suffix。
- 在水平直线简化模型下，最细笔画的总覆盖稳定；实际 `fwidth` 随局部几何变化，不能保证任意方向或曲线完全无闪烁。
- 现有 GPU 回归覆盖水平细线的亚像素相位与连续 zoom 下的列覆盖稳定性、单点与斜线的紧 bounds、加宽参考几何与 brute-force/BVH 像素一致性、多层 BVH、未索引后缀及 timeline visibility；另有保存半径与 WASM eraser 命中范围的回归。测试不构成任意几何完全无闪烁的保证。
