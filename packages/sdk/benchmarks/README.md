[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 层持久缓冲最小性能基准

对照 ADR [Layer 持久缓冲（storage buffer）](../../../docs/adr/0010-layer-persistent-buffer.md) 的“性能”一节：
确认 storage buffer 累积路线不会明显慢于纹理 ping-pong。基准**不属于正式测试套件，不并入 CI**。

## 运行

在一台有真实 WebGPU adapter 的机器上（浏览器通过仓库的 Playwright provider 启动）：

```bash
cd packages/sdk
npx vitest run --config vitest.benchmark.config.mjs
```

需要连接外部浏览器时，按 `docs/dev/browser-test-environment.md` 设置 `N1PAPER_PW_ENDPOINT`；
回落到手动打开 runner 时设置 `N1PAPER_BROWSER_PROVIDER=preview`。

无可用 GPU 或真实渲染失败时，输出形如：

```text
[persist-benchmark] 未取得计时：<reason>
```

这是预期结果：不崩溃，也不产生任何数字。

## 读哪些数字

成功时控制台打印一行 `[persist-benchmark] {...}` JSON：

- `adapter` / `limits`：实际 GPU 与设备限制。
- `width` / `height` / `frames` / `warmup`：基准参数（默认 128×128、warmup 8、测量 64 帧）。
- `results[].name`：`buffer-inplace`（原地，9 个 fragment storage buffers）、
  `buffer-pingpong`（ping-pong，10 个）、`texture-pingpong`（8 个）。
- `results[].msPerFrame`：该变体每帧平均 wall time。
- `note`：`msPerFrame` 含 CPU 编码与 GPU 执行，不是 GPU-only 计时。

判断方式：比较 `buffer-inplace` / `buffer-pingpong` 与 `texture-pingpong` 的 `msPerFrame`。

## 通过 / 失败阈值

**计划与 ADR 都没有规定数值阈值。** ADR 只描述方向：若 buffer 路线“明显慢于纹理 ping-pong”，
就回退旧的 MRT 纹理设计。因此 go / no-go 是运行者对上述数字的判断，本基准不自行设定阈值。

若需要一条可操作的建议（**不是 ADR 要求**）：在同一机器、同一参数下，buffer 变体
`msPerFrame` 若不超过 `texture-pingpong` 的约 1.5 倍，可视为“不明显慢”；明显超过时再人工复核。

## 覆盖范围

- 只测逐像素本地累积；不覆盖随机访问、跨单元读取、收敛或失败语义。
- 只在本机 GPU 上有意义；Apple / 移动端需在对应设备上单独运行。
