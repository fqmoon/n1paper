[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：SDK 与 App 边界

## 决定

将工程改为 npm workspaces。`n1paper` 是可发布的 ESM SDK，`n1paper-app` 是私有应用宿主。

SDK 管理任意非空图层集合、图层稳定 ID、显示与合成顺序、活动层及图层生命周期，以及 WebGPU、WASM、PAPER 文件字节和编辑命令；App 通过受控的 `layers` facade 按 Layer ID 操作图层。SDK 只接收 canvas、必填 `wasmUrl` 与归一化笔画样本；App 管理 DOM、PointerEvent、工具预设、文件、IndexedDB、autosave 和用户提示。

SDK 构建把 `packages/sdk/package.json` 的版本同时提供给 JavaScript 和 WASM，并把 WASM 作为公开的 `n1paper-core.wasm` 包内资源独立交付。SDK 不推导默认地址；宿主负责部署该资源并显式传入 `wasmUrl`。初始化读取 `sd_get_version()` 并与 `N1Paper.version` 严格比较，不一致时拒绝继续创建 Renderer 与 Layer。

App 侧的版本号归属与交付方式见 [App 与 SDK 各有一个版本号](version-numbering.md)。

## 后果

宿主不依赖 SDK 的 Layer、Viewer、GPU 或输入状态机实现。PAPER 导入仍先构造候选图层，成功后才原子替换当前文稿。
