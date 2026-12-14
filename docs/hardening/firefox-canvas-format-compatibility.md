[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Firefox 尚不接受 rgba16float 画布格式，页面无法启动

## 状态与当前问题

已知缺口，先记录、暂不处理。2026-12-15 在 Firefox 上启动失败，报错：

`GPUCanvasContext.configure: Canvas texture format rgba16float is not yet supported.`

对应 Mozilla bug 1834395。`rgba16float` 属于 WebGPU 核心规范要求的受支持上下文格式，不是扩展或可选能力；这里是 Firefox 实现尚未补齐，导致画布配置直接抛错，初始化中断。

## 已确认的实现机制

- SDK 的 Layer 输出纹理、底图和画布统一以 `rgba16float` 为目标格式（`packages/sdk/src/webgpu-renderer.ts` 的 `LAYER_TEXTURE_FORMAT`）。初始化时由 `packages/sdk/src/canvas-present.ts` 的 `selectCanvasPresent` 决定画布呈现方式。
- 现有判断只把 WebKit 划入 8 位画布呈现路径：使用平台首选的 8 位画布格式，并通过 `QuantizedCanvasPresent` 做一次全屏绘制，把半精度图层内容原样写入。其他情况走半精度整张拷贝。
- Firefox（桌面与 Android，Gecko 引擎）不在现有 WebKit 判断里，因此仍以 `rgba16float` 配置画布，在 `context.configure()` 阶段即失败，页面无法启动。
- 这与 WebKit 的故障点不同：WebKit 能接受半精度画布配置，问题在合成阶段丢掉预乘 alpha，使透明纸显示成黑色；Firefox 则是画布格式本身被拒绝。二者都能通过现有的 8 位画布加量化呈现路径处理，但触发判断需要分别覆盖。
- iOS 上的 Firefox 是 WebKit 内核，已由现有的 iOS / WebKit 判断覆盖；缺口在桌面与 Android Firefox。
- 能力探查脚本当前直接以 `LAYER_TEXTURE_FORMAT` 配置测试画布（`packages/sdk/src/test-support/webgpu-capability.mjs`），在 Firefox 上会同样失败，且它并未反映渲染器实际选择的呈现格式。
- 项目文档当前把 Firefox 141 及以上（仅 Windows）列为受支持浏览器（`docs/guide.md`），与真实现状不一致。

## 影响范围

- 桌面与 Android Firefox 只要启用 WebGPU，就会在初始化时失败，无法进入编辑界面。
- Chromium、Safari 与 iOS 上的 Firefox 不受影响。
- 8 位量化呈现路径已经存在，缺口不在渲染能力本身，而在画布格式选择、相关测试与文档的覆盖范围。

## 候选方向（均未选择）

- **扩展现有判断到 Gecko 引擎**：Firefox 与 WebKit 共用 8 位画布和量化呈现。改动集中在浏览器判断，Android Firefox 一并覆盖；需要同步调整测试、能力探查以及 ADR 0009 中「只有 WebKit 例外」的表述。
- **初始化时运行时回退**：先用 `rgba16float` 配置，捕获失败后再切到 8 位画布并创建量化呈现。不依赖浏览器名单，对其他引擎实现差异更稳，但会改变现有「初始化一次固定、不做格式能力探测」的设计，还要处理首次配置失败后的上下文与资源清理。
- **仅把画布改成 8 位继续用拷贝呈现**：不可行。源图层是 `rgba16float`，目标画布是 8 位，格式不一致，必须配合一次转换绘制。
- **暂不声明支持 Firefox**：只在能力探查和文档中明确不支持，避免启动时出现未解释错误；但用户仍无法使用。

## 验证方向

- Windows Firefox 真机（当前唯一正式支持 WebGPU 的平台）验证：页面能启动、图层正常显示、透明纸保持白色、基本绘制与导出可用，且控制台无画布格式错误。
- 检查浏览器判断对桌面 Firefox、Android Firefox、iOS Firefox 与桌面 Chromium 的选择结果；确认 WebKit 与 Gecko 都走 8 位呈现，Chromium 保持半精度拷贝。
- 能力探查找回项目实际选择画布格式的同一套判断，确保它在 Firefox 上探查的格式与渲染器一致。
- 不能用 Chromium 改 UA 代替真实验证：Firefox 拒绝的是实现层面的格式支持，UA 伪装无法复现该失败。
