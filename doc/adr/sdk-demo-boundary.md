[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：SDK 与 Demo 边界

## 决定

将工程改为 npm workspaces。`n1paper` 是可发布的 ESM SDK，`n1paper-demo` 是私有参考宿主。

SDK 管理固定双图层、WebGPU、WASM、PAPER 文件字节和编辑命令；它只接收 canvas、可选 `wasmUrl` 与归一化笔画样本。Demo 管理 DOM、PointerEvent、工具预设、文件、IndexedDB、autosave 和用户提示。

SDK 构建把 `packages/sdk/package.json` 的版本传给 WASM 的 `SD_APP_VERSION`，并把 WASM 作为包内资源交付。消费者可用 `wasmUrl` 覆盖默认的包内 WASM 地址。

## 后果

宿主不依赖 SDK 的 Layer、Viewer、GPU 或输入状态机实现。PAPER 导入仍先构造候选图层，成功后才原子替换当前文稿。
