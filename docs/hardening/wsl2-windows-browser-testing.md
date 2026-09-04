[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# WSL2 中运行 Vitest、Windows 主机运行浏览器

## 背景

项目包含依赖真实 WebGPU 的 browser tests。开发环境使用 WSL2，但 WSL 内 Chromium 受限于 WSL 图形栈和显卡驱动版本，可能无法获得项目所需的 WebGPU 支持。因此，不能把「WSL 内能安装 Playwright Chromium」视为「WSL 内能执行 WebGPU 测试」。

本项目当前选择继续在 WSL2 内运行 Vitest，并沿用 root workspace 与每个 browser 项目 `maxWorkers: 1` 的方案；不在当前实现中把浏览器迁移到 Windows。本文件记录未来需要该能力时的可选方案及约束。

## 当前约束

- 当前依赖为 `vitest@2.1.9`、`@vitest/browser@2.1.9`、`playwright@1.60.0`。
- Vitest 2 的 Playwright provider 会在运行 Vitest 的机器上调用 `playwright.chromium.launch()`；因此从 WSL 启动时，浏览器仍是 Linux 浏览器。
- 当前根目录以 `vitest.workspace.mjs` 统一执行 App browser、SDK browser 与 SDK node 三个项目。
- browser 项目限制 `maxWorkers: 1`，以避免共享浏览器测试环境下的并发干扰。

## 方案一：Vitest preview provider 打开 Windows 浏览器

这是不升级 Vitest 的较轻量方案。

Vitest 的 `preview` provider 不负责控制或启动 Playwright 浏览器，只让 Vite 打开测试页面。将 WSL 的 `BROWSER` 与 `BROWSER_ARGS` 配置为通过 `powershell.exe`、`cmd.exe` 或 Windows Chrome 打开 URL，即可让测试页面在 Windows 浏览器执行，而 Vitest server 和 runner 继续留在 WSL2。

此方案的限制：

- 不支持 headless。
- 不提供 Playwright 的 Node-side `Page`、CDP、截图等自动化能力。
- workspace 中每个 preview browser 项目必须使用不同的 browser API 端口；App 与 SDK 原先使用的 `9000`、`9001` 可作为端口分配。
- Windows 浏览器必须可访问 WSL 的 Vitest/Vite 地址。先验证 `localhost` 转发；若环境未启用该能力，则需让服务监听 WSL 网卡并使用对应的 WSL 地址。

当前测试只通过 `@vitest/browser/context` 使用 browser-side API，因此若将来需要实际迁移，优先验证此方案。

## 方案二：Vitest 3 连接 Windows 的 Playwright browser server

若测试需要 Playwright 自动化能力，可升级到 Vitest `3.2.7`。Vitest 从 `3.2.0` 开始支持 Playwright provider 的 `connect` 配置；`3.2.7` 与当前 `vite@5.4.21` 兼容。不要仅为此直接升级至 Vitest 5，因为 Vitest 5 要求 Vite 6 或更高版本。

运行方式：

1. 在 Windows 安装与 WSL Playwright 主、次版本相同的 Playwright，例如两端均为 `1.60.x`。
2. Windows 端用 `chromium.launchServer()` 启动 Windows Chromium、Chrome 或 Edge，并取得 `wsEndpoint()`。
3. WSL 的 Vitest Playwright provider 配置为连接该 endpoint，而非 `launch` 本地浏览器。
4. 验证 Windows 浏览器到 WSL Vitest/Vite server 的网络可达性。

概念配置如下：

```js
browser: {
  enabled: true,
  name: 'chromium',
  provider: 'playwright',
  providerOptions: {
    connect: {
      wsEndpoint: process.env.VITEST_PLAYWRIGHT_WS_ENDPOINT,
    },
  },
}
```

`wsEndpoint` 必须是 Playwright browser server 的 endpoint，**不是**普通 Chrome 使用 `--remote-debugging-port` 暴露的 CDP endpoint。Vitest provider 使用的是 `playwright.chromium.connect()`；它要求由 `launchServer()` 创建的服务，且连接端与启动端的 Playwright 主、次版本一致。

## 安全与生命周期

- Playwright WebSocket 可完全控制浏览器，endpoint 不得暴露给局域网或不受信任的进程。应限制监听地址，并以 Windows 防火墙仅允许 WSL2 访问。
- Vitest 完成时会关闭 provider 所连接的 browser。Windows browser server 应按一次测试运行的生命周期启动和回收，或在实现前明确处理复用与关闭语义。
- 此方案应在真实 Windows 显卡驱动与目标浏览器版本上验证 `navigator.gpu`、adapter 获取及项目实际 WebGPU 测试，而不只验证浏览器窗口能够启动。
