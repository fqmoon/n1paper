[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 浏览器测试环境

## 为什么浏览器不在 WSL 内运行

项目的 browser tests 依赖真实 WebGPU。部分 WSL2 + Mesa 环境下，WSL 内浏览器在默认请求 Core profile 时无法取得项目所需的硬件 adapter，会落到 fallback/SwiftShader，或直接取不到可用 adapter；这些环境中的浏览器只能可靠取得 WebGPU Compatibility profile。此时即使测试跑完，也不代表测到了目标能力。

因此默认做法是让 Vitest 继续运行在 WSL，把实际执行测试的浏览器放在能取得所需 adapter 的主机上（开发时通常是 Windows 主机的 Chrome），并通过 Playwright browser server 连接。该限制会随发行版、Mesa、Chromium/Dawn 的变化而改变，不是永久结论。

「能安装或启动浏览器」不等于「能执行 WebGPU 测试」：目标浏览器、驱动和实际 adapter 仍须按[测试规则](../../.agents/rules/testing.md)在承载本轮测试的浏览器中确认。

### 现象与判别

在受影响的环境中，Dawn/Chromium 默认按 Core profile 请求 adapter 时取不到目标硬件 adapter，会落到 fallback/SwiftShader 或直接失败；显式请求 Compatibility profile 后，可以取得非 fallback 的硬件 adapter，并完成实际 GPU 计算与 readback。这说明硬件本身支持 Core WebGPU，限制来自 WSL2 的 Mesa/Vulkan 暴露链，而不是显卡能力。

判别方式：

- 显式请求 Compatibility profile，并与不传 `featureLevel` 的 Core 请求对比结果：

```js
navigator.gpu.requestAdapter({ featureLevel: 'compatibility' })
```

- 检查取得的 adapter 是否为 fallback adapter，以及能否完成设备创建与一次真实计算/readback。
- 需要确认图形栈时查看 `chrome://gpu` 的 adapter 与后端信息。
- 在 Node/Dawn 下可用 `GALLIUM_DRIVER=d3d12 WEBGPU_FEATURE_LEVEL=compatibility node test.mjs` 复现该路径。

该现象与发行版、Mesa、Chromium/Dawn 版本有关，不是所有 WSL2 环境的固定结论；环境变化后须重新验证。

## provider 选择

App 与 SDK 共用 `vitest-browser-provider.mjs`，通过环境变量切换：

- `N1PAPER_BROWSER_PROVIDER=playwright`（默认）：
  - 设置 `N1PAPER_PW_ENDPOINT` -> 连接外部 Playwright browser server（见下一节）。
  - 未设置 -> 在运行 Vitest 的主机上启动 Google Chrome（headless、`channel: 'chrome'`、`--enable-unsafe-webgpu`）；该主机需已安装 Chrome。
- `N1PAPER_BROWSER_PROVIDER=preview`（回落）：Vitest/Vite 提供测试页面，自行在浏览器中打开输出的 runner URL，没有 Node 侧自动化能力。

根目录 `vitest.config.mjs` 的 `test.projects` 调度 App browser、SDK browser 与 SDK node 三个项目。App 与 SDK browser 项目各使用 Chromium instance 与 `maxWorkers: 1`，`test.api` 端口分别为 `9000` 与 `9001`，不要并行运行同一项目的多个测试进程。

## 连接外部 Playwright browser server

在目标主机上用 Playwright 的 `chromium.launchServer()` 启动浏览器，取得其 ws endpoint，再通过未提交到仓库的环境变量交给 Vitest：

```bash
export N1PAPER_PW_ENDPOINT='ws://<host>:<port>/<token>'
cd <仓库根目录>
npm test
```

要点：

- endpoint 必须是 Playwright browser server endpoint，而不是普通 Chrome 通过 `--remote-debugging-port` 暴露的 CDP endpoint。
- 目标主机侧的 Playwright 与运行 Vitest 一侧的 Playwright 版本必须一致。
- 通过 `connectOptions` 连接 `launchServer` 时，Playwright 会忽略每次连接的 `launchOptions`，headless、浏览器通道与启动参数只能由 server 端决定，修改 Vitest 侧配置不会生效。
- server 的启动方式、绑定地址与参数由提供方决定，本仓库只约定通过 `N1PAPER_PW_ENDPOINT` 连接。

## 备选路径

- **preview provider**：设置 `N1PAPER_BROWSER_PROVIDER=preview`，从仓库根目录运行 `npm test`，并在目标浏览器中打开 Vitest 输出的 browser runner URL。也可以在 shell 环境中把 `BROWSER` / `BROWSER_ARGS` 配置为调用目标浏览器的命令让 Vite 尝试自动打开；仓库不设置或修改这些环境变量。使用另一台主机的浏览器时，先确认它能访问 WSL 中的 Vitest/Vite 地址（优先验证 WSL2 的 `localhost` 转发，否则按本机网络选择可达地址并确认监听与防火墙）。适用于只需在 browser 页面内使用 API 的场景，或无法连接 browser server 时的人工验证。
- **本机 Chrome 启动**：不设置 `N1PAPER_PW_ENDPOINT` 时，Playwright 在运行 Vitest 的主机上启动 Chrome（headless、`channel: 'chrome'`、`--enable-unsafe-webgpu`）。适用于该主机本身能取得所需 adapter 的情况；在 WSL 主机上会受上文限制约束。

## 安全与生命周期

Playwright WebSocket 能完全控制浏览器：应限制 browser server 的监听范围，并只允许可信来源访问，不要暴露给局域网或不受信任的进程；如需入站规则，只对所选端口和来源开放。

Vitest 结束时会关闭自己的 browser 连接；server 进程的启动、复用与回收由使用方按实际生命周期管理。

无论使用哪条路径，都不得仅凭「能连接或打开页面」推断 WebGPU 可用，仍须在承载本轮测试的浏览器中完成能力检查。
