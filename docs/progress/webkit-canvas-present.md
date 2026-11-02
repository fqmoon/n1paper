[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan

## Goal

在 WebKit 上把最终画面呈到 8 位画布，修掉半精度画布透明像素变成黑底的问题。其他引擎继续半精度整张拷贝。图层纹理、纸的透明语义和截图不变。

## Progress

- Current: Phase 1 等待人工验收
- Next: 在 iOS 或 macOS Safari 上确认空白纸是白色
- Blocker: 无

## Relevant Intent / Gate / Constraints

- 空白纸仍是预乘透明黑，白色仍由页面背景透出。不要把白画进底图、网格纸或图层结果。
- 只转换存储格式：预乘显示值原样写入 8 位无符号归一化，不做 gamma，不做 tone mapping。
- 图层输出、底图和笔画目标保持 `rgba16float`。半精度累积不退回 8 位。
- 开关覆盖 WebKit，而不是只认 Safari 字符串。iOS 上的其他浏览器同样是 WebKit。
- 非 WebKit，以及现有单元测试里没有 UA 的 `navigator` 桩，保持今天的半精度画布和 `copyTextureToTexture`。
- `alphaMode` 继续是 `premultiplied`。

## Current State

图层结果是 `rgba16float`。呈现时 `endFrame` 把最后一层整张拷到同样格式的画布上。空白像素是 `(0, 0, 0, 0)`，桌面浏览器按预乘 alpha 合成到 `.canvas-area` 的白色上。iOS 在 8 位画布上这条路径是对的；换成半精度画布后，WebKit 丢掉 alpha，透明黑变成不透明黑。

画布格式和笔画目标格式现在绑在一起：初始化用 `LAYER_TEXTURE_FORMAT` 配置画布，再把同一格式交给笔画管线和底图。图层纹理自己也使用这个常量。截图读的是图层纹理，不读画布。

这个故障在合成器里，纹理读回仍是透明黑，不能靠 GPU 读回探测。

## Technical Direction

只在 WebKit 上把画布改回 `getPreferredCanvasFormat()` 的 8 位格式，并用一次全屏绘制代替同格式拷贝。绘制用 `textureLoad` 读取半精度图层，把预乘颜色写入 8 位画布；目标格式是 `bgra8unorm` 时也不要在着色器里交换通道。非 WebKit 不创建这条管线，呈现保持整张拷贝。

引擎判断在初始化时做一次，结果固定到该 renderer：

- UA 含 `iPhone`、`iPad` 或 `iPod`：走 8 位呈现。这覆盖 iOS 上的 Chrome、Firefox 和 Edge。
- `platform` 为 `MacIntel` 且 `maxTouchPoints > 1`：走 8 位呈现。这覆盖请求桌面网站的 iPad。
- UA 含 `AppleWebKit`，且不含 `Chrome`、`Chromium`、`Edg`、`OPR`、`CriOS`、`FxiOS`、`EdgiOS`：走 8 位呈现。这覆盖 macOS Safari。
- 其余情况，包括桌面 Chromium 和缺 UA：保持半精度拷贝。

笔画管线、底图和图层纹理在两条路径上都保持 `rgba16float`。初始化时不能再把画布格式传给笔画管线。

超出 `[0, 1]` 的值只在 WebKit 的屏幕呈现上被 8 位裁剪。图层纹理和截图不裁。这是接受的呈现差异，不是 tone mapping。

## Phases

### Phase 1

Status: awaiting-human
Result:
- WebKit 画布改为平台首选 8 位格式，呈现是全屏绘制；其他引擎仍是半精度整张拷贝。
- 检测、格式选择和 8 位绘制在 `packages/sdk/src/canvas-present.ts`。渲染器只负责配置画布并在呈现时调用它。
- 笔画目标与底图保持半精度。空白清屏仍是透明黑。
- `canvas-present.test.mjs`、`webgpu-renderer.test.mjs` 与 `webgpu-capability.test.mjs` 已通过（sdk-browser，33 项）。
Remaining:
- iOS 或 macOS Safari 目视：空白纸为白，网格可见，不透明笔画颜色不变。

Purpose:

- 让 WebKit 的屏幕呈现回到可用的 8 位预乘合成，同时不改变图层结果。

Changes:

- `packages/sdk/src/webgpu-renderer.ts`：画布配置与呈现分叉；笔画目标和底图与画布格式解耦。
- `packages/sdk/src/webgpu-renderer.test.mjs`：锁住两条呈现路径和笔画目标格式。
- 不改 `layer-compositor` 的 `endFrame(finalTexture)` 调用，不改图层纹理格式，不改 `captureImage`。

Gate:

- 非 WebKit 的 `configure` 仍是 `rgba16float` 与 `premultiplied`，有最终纹理时仍是 `copyTextureToTexture`。
- WebKit 的画布格式是首选 8 位格式，有最终纹理时是全屏绘制而不是拷贝；笔画管线目标和底图仍是 `rgba16float`。
- 无图层时仍只做透明清屏，两条路径都是 `(0, 0, 0, 0)`。
- 空白纸的图层读回仍是透明黑。

Notes:

- 判断函数用明确的 UA、platform 和 `maxTouchPoints` 输入做单元测试，不要依赖跑测试的真实浏览器。
- 现有 renderer 测试把 `navigator` 换成只有 `gpu` 的桩。缺 UA 必须落在半精度路径，否则现有 `rgba16float` 断言会坏。
- WebKit 分支的测试桩要提供 `getPreferredCanvasFormat`。
- 自动化测试看不到合成器的黑底。iOS 目视是这条故障的实际验收：空白纸为白，网格可见，不透明笔画颜色不变。

### Phase 2

Status: done
Result:
- ADR 0009 与颜色合成记录已写明 WebKit 只回退画布格式，不改颜色空间，也不只认 Safari。

Purpose:

- 让已记录的画布格式决策和实现一致，避免以后被改回单一格式。

Changes:

- `docs/adr/0009-float16-layer-textures.md`：说明图层仍是半精度；只有 WebKit 的画布退回 8 位，并用一次不改变颜色空间的全屏绘制呈现。
- `docs/hardening/encoded-space-color-compositing.md`：更正“画布一律是半精度”这一句，保留编码空间合成不变的结论。

Gate:

- 文档不把白底、gamma 或 tone mapping 写成这次的修复。
- 文档不把开关写成只认 Safari。

Notes:

- 只改与这条呈现分叉直接冲突的句子，不重写 ADR。

## Cross-cutting Changes

没有公开 API、文稿格式或 Shader 契约变化。App 的画布 CSS 不动。

## Deferred / Out of Scope

- 不把纸或底图改成不透明白。
- 不按 WebKit 版本号猜测故障是否已修复。
- 不在 Chromium 上改为 8 位呈现。
- 不探测或修改 `webgpu-capability` 里单独配置的半精度上下文；那不是应用的呈现画布。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

iOS 或 macOS Safari 上的目视结果不能用当前 GPU 读回测试代替。Phase 1 的自动化完成后，应把计划标为等待人工验收，而不是标成已在设备上验证。
