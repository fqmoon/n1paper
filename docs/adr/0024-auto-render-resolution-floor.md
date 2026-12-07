[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：自动渲染分辨率的质量下限

## 状态

已采用，已实现于 App。倍率换算见 `packages/app/src/settings/app-settings.ts`，用户可见文案见 `docs/guide.md` 的设置一节。

## 背景

渲染分辨率以「相对屏幕物理像素的每轴比例」计量，记作质量系数 `q`：`q = 1` 是原生，`q = 0.5` 是每边减半、像素数只剩四分之一。画布的尺寸输入以 CSS 像素给出，所以实际倍率是 `q × DPR`。

自动档此前是「1 渲染像素 = 1 CSS 像素」，也就是画布栅格直接跟 CSS 像素 1:1 对齐。

CSS 像素不是设备像素：一个 CSS 像素在 DPR 2 上覆盖 2×2 个设备像素。所以这个对齐在 DPR 3 的设备上等于按原生的三分之一采样，再由合成器放大三倍，细笔画与边缘明显发糊；DPR 2 时是二分之一。开发环境常见 DPR 1 与 1.25，两者接近重合，这个差异在那里看不出来。

## 与其他图形库的默认一致

对齐 CSS 像素不是这个 App 的疏忽，是这类库的通行默认。

| 库 | 默认 | 显式跟随设备像素 | 理由 |
| --- | --- | --- | --- |
| three.js | `pixelRatio = 1` | `renderer.setPixelRatio(window.devicePixelRatio)` | 无公开说明。issue #16747 的论证是库无法安全地自动处理：后处理与离屏 target 的 `gl_FragCoord` 会随渲染目标尺寸变化 |
| Babylon.js | `adaptToDeviceRatio` 默认 `false` | 传 `adaptToDeviceRatio: true` | 官方《Optimizing Your Scene》：「By default, Babylon.js no longer adapts to device ratio. It now focuses on performance rather than quality after many community requests.」 |
| Cesium | `useBrowserRecommendedResolution` 默认 `true` | 设成 `false`，或调 `resolutionScale` | CHANGES：「This ensures Cesium rendering is fast and smooth by default」 |
| PixiJS | `resolution` 默认 1、`autoDensity` 默认 `false` | 显式传 `resolution: devicePixelRatio` | `resolution` 同时决定纹理与文本的分辨率，属应用的资源决定 |

MDN 的 2D canvas 教程是反向的：示例明确乘 `devicePixelRatio`，并注明改成 1 就会看到画布变糊。分界在内容：3D 场景的观感主要由几何、光照与纹理决定，多一档像素收益小、成本却按平方；细线与文字是 2D 画布的内容本身，锐度直接可感。

这些默认成型于 DPR 1 的桌面世界，移动端 WebGL 当时尚未普及；高 DPR 后来才经手机与 Retina 桌面普及，Babylon 与 Cesium 在普及之后按性能压力显式调整过默认。所以「默认 1」是性能优先的保守选择，不是认为 DPR 无关。

本文的默认值与它们一致（DPR 不超过 1.43 时仍是 CSS 栅格），只补一个下限：笔迹是内容本身，糊在这里是缺陷；而默认原生又要按平方付费，所以取中间。

## 决定

自动档的质量系数取下限 0.7：

```
q_auto = max(1 / DPR, 0.7)
scale  = q_auto × DPR = max(1, 0.7 × DPR)
```

常量是 `AUTO_MIN_RENDER_QUALITY`，滑杆读数与渲染倍率都从 `autoRenderQuality` 派生，不各自重算。

手动态不受影响：滑杆上的百分比直接就是 `q`，与屏幕物理像素为基准。存储值集合、默认值与持久化格式不变，`auto` 仍是默认值，没有迁移。

## 覆盖面

下限只在 `DPR > 1 / 0.7 ≈ 1.43` 时生效。DPR 1 与 1.25 完全不变，其中前者是原生、后者是 CSS 栅格。

| 设备 | 自动档此前 | 自动档现在 | 像素倍数 |
| --- | --- | --- | --- |
| 3840×2160 CSS，DPR 1 | `q = 1` | 不变 | 1.00 |
| 1280×720 CSS，DPR 1.5 | `q = 0.667` | `q = 0.7` | 1.10 |
| 1440×900 CSS，DPR 2 | `q = 0.5` | `q = 0.7` | 1.96 |
| 390×844 CSS，DPR 3 | `q = 0.333` | `q = 0.7` | 4.41 |

## 为什么保留 CSS 栅格作基准

自动档的第一顺位仍是 CSS 栅格，下限只是兜底，因此 DPR 不超过 1.43 的设备行为完全不变。只有该对齐会把质量压到 0.7 以下时才让步，让步量正好是恢复 0.7 所需的最小值。

也可以直接默认原生，或按有效 DPR 上限截断，清晰度更高，但会连带改动 DPR ≤ 2 的桌面与平板。本次只补下限，把改动面限在原本最糊的那一类设备上。

## 为什么是 0.7

上采样倍数是 `1 / q`，与设备无关：0.5 是 2 倍上采样，0.7 是 1.43 倍，后者落在肉眼难以分辨的区间。代价是手机上像素数约 4.4 倍：390×844 的四层输出纹理约从 10 MB 增至 44 MB，填充与带宽同比例上升。

0.7 不是测量得出的最优值，是当前的取舍点。它集中在一个常量里，需要调整时只改这一处，并同步本文与文案。

## 代价

- `DPR > 1.43` 的设备上，画布像素数不再只由 CSS 尺寸决定。同尺寸窗口在 DPR 2 与 3 上会分配不同大小的画布，内存、填充与像素预算都随之上升；`pixel_size` 与最小屏幕宽度对应的物理宽度也同时变化。
- 手机上像素、内存与填充约 4.4 倍；桌面 DPR 2 约 2 倍。
- 倍率仍然只在窗口尺寸或该设置变化时重置画布，不引入每帧判定。

## 可观察后果

- 自动档的滑杆读数在 DPR 1 是 100%、DPR 1.25 是 80%，其余设备恒为 70%；由于 70 是整十档，自动档在这些设备上恰好占住 70% 那一档。
- DPR 介于 1 与 1.43 之间（例如 1.4）时自动档的读数落在两档之间（71.43%），滑杆会插入一格。
- 按渲染像素锁定宽度的图形在 DPR 2 与 3 的设备上物理变细：DPR 3 时「最小屏幕宽度 0.5 渲染像素」此前是 1.5 个物理像素，现在约 0.71 个，原生是 0.5 个。改默认值后，这些设备上首次打开的描边观感会比此前细。

## 非目标

- 像素预算与超大窗口 × 高 DPR 的保护。今天自动档的大窗口像素量已由 CSS 面积隐式限住，本记录不改这一点。
- 运行时自适应倍率。倍率变化会重建层纹理并清空层持久像素缓冲（见 [ADR：层持久像素缓冲与层持久内存缓冲](0014-layer-persistent-pixel-and-memory.md)），那是独立决定。
- 滑杆上「自动」与 70% 在多数设备同值因此标签冗余，以及 DPR 1 时自动档占掉 100% 档、使「永远原生」无法被单独表达。两者都是当前控件的既定取舍。

## 相关记录

- [ADR：笔画 AA 与亚像素覆盖](stroke-antialiasing.md)：渲染像素单位、`pixel_size` 与最小屏幕宽度的含义，本文的下限改变了这些常量在部分设备上的物理对应。
- [ADR：Layer 纹理与累积缓冲改用 16 位浮点](0009-float16-layer-textures.md)：层输出纹理每像素 8 字节，是本文内存估算的依据。
- [ADR：层持久像素缓冲与层持久内存缓冲](0014-layer-persistent-pixel-and-memory.md)：画布尺寸变化会重新分配并清零像素缓冲，是「不做运行时自适应」的原因。
