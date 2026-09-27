[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# WSL2 中运行 Vitest、Windows 主机运行浏览器

## 背景与当前配置

项目包含依赖真实 WebGPU 的 browser tests。WSL2 内的 Chromium 可能受 WSL 图形栈与显卡驱动限制，无法取得项目所需的 WebGPU adapter；因此，「WSL 内能安装或启动 Chromium」不等于「WSL 内能执行 WebGPU tests」。目标 Windows 浏览器、驱动和实际 `navigator.gpu` / adapter 获取仍需单独验证。

当前使用 Vitest `5.0.2`、Vite `8.3.1`、`@vitejs/plugin-react` `6.1.1` 与 `@vitest/browser-preview` `5.0.2`。根目录 `vitest.config.mjs` 的 `test.projects` 调度 App browser、SDK browser 与 SDK node 三个项目。App 与 SDK browser 项目各配置 Chromium preview instance、`maxWorkers: 1`，并通过 `test.api` 分别使用 `9000` 与 `9001` 端口。browser tests 从 `vitest/browser` 导入 browser-side API。

当前 browser provider 是 `preview()`：Vitest/Vite 提供测试页面，浏览器访问该页面后在浏览器端执行 tests；它不会在 WSL 内启动 Playwright Chromium，也不提供 Playwright 的 Node-side `Page`、CDP 或截图自动化能力。项目不再直接依赖 `@vitest/browser` 或 `playwright`；`@vitest/browser` 仍会作为 preview provider 的传递依赖出现。

## 当前方案：Windows 浏览器打开 Preview 页面

从仓库根目录运行 `npm test`，并在 Windows Chrome/Edge 中打开 Vitest 输出的 browser runner URL。也可以在自己的 shell 环境中将 `BROWSER` / `BROWSER_ARGS` 配置为调用 Windows 浏览器的命令，让 Vite 尝试自动打开 URL；仓库不设置或修改这些环境变量。

先确认 Windows 浏览器能够访问 WSL 中的 Vitest/Vite 地址，优先验证 WSL2 的 `localhost` 转发。若该环境未启用转发，再按本机网络情况选择可达的 WSL 地址，并相应确认服务监听地址与防火墙规则。Preview 不提供 headless 浏览器自动化；它适合当前只需在 browser 页面内使用 API 的 tests。

App 与 SDK 的 browser API 端口分别保留为 `9000` 与 `9001`。不要同时运行同一项目的多个测试进程，以免争用端口或 browser session。

## 未来方案：连接 Windows Playwright browser server

若未来需要 Playwright 的 Node-side 自动化能力，或要由 Vitest 明确连接 Windows 上启动的浏览器，可评估 Vitest 5 对应的独立 adapter `@vitest/browser-playwright`。它和 `playwright` **不是当前项目的直接依赖**；启用此方案时需显式增加匹配的依赖，并从当前 preview provider 配置切换，而不是与当前方案叠加。

概念配置使用当前 Vitest 5 API：

```js
import { playwright } from '@vitest/browser-playwright';

browser: {
  enabled: true,
  provider: playwright({
    connectOptions: {
      wsEndpoint: process.env.VITEST_PLAYWRIGHT_WS_ENDPOINT,
    },
  }),
  instances: [{ browser: 'chromium' }],
}
```

连接流程：

1. 在 Windows 安装与 WSL 端匹配的 Playwright 版本，并用 Windows 端的 Playwright `chromium.launchServer()` 启动目标 Chromium、Chrome 或 Edge，取得 browser server 的 `wsEndpoint`。
2. 将 endpoint 通过未提交到仓库的环境变量提供给 WSL Vitest `connectOptions.wsEndpoint`；确认 Windows browser server 与 WSL Vitest/Vite 测试页面之间网络可达。
3. 在目标 Windows 浏览器与显卡驱动上验证 `navigator.gpu`、adapter 获取及项目实际 WebGPU tests；仅能连接或打开页面不足以证明 WebGPU 可用。

`wsEndpoint` 必须是 Playwright browser server endpoint，**不是**普通 Chrome 通过 `--remote-debugging-port` 暴露的 CDP endpoint。Playwright WebSocket 可完全控制浏览器：应限制 browser server 的监听范围，并以防火墙仅允许可信的 WSL 侧访问；不要暴露给局域网或不受信任的进程。Vitest 结束时会关闭其 browser 连接；Windows 端 browser server 的启动、复用与回收仍须按实际生命周期明确管理。
