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
- `results[].name`：`buffer-inplace`（原地，`vec4f`，每像素 16 字节，9 个 fragment storage buffers）、
  `buffer-inplace-f16-parity`（原地，`vec2f`，每像素 8 字节，与 16 位纹理同数据量，9 个）、
  `buffer-pingpong`（ping-pong，`vec4f`，10 个）、`texture-pingpong`（`rgba16float` ping-pong，每像素 8 字节，8 个）。
- `results[].element` / `results[].bytesPerPixel`：载体元素类型与每像素字节数，用于判断两组对比是否同数据量。
- `results[].msPerFrame`：该变体每帧平均 wall time。
- `note`：`msPerFrame` 含 CPU 编码与 GPU 执行，不是 GPU-only 计时。

判断方式：`buffer-inplace-f16-parity` 与 `texture-pingpong` 每像素字节数相同，对比这两者得到「同数据量下 buffer 与纹理的差」；
对比 `buffer-inplace` 与 `texture-pingpong` 得到的差额里同时包含字节量差异（2 倍），不能单独归因于访问方式。

## 通过 / 失败阈值

**计划与 ADR 都没有规定数值阈值。** ADR 只描述方向：若 buffer 路线“明显慢于纹理 ping-pong”，
就回退旧的 MRT 纹理设计。因此 go / no-go 是运行者对上述数字的判断，本基准不自行设定阈值。

若需要一条可操作的建议（**不是 ADR 要求**）：把**每次运行内部**的比值作为判断依据，并优先看**同数据量**的一对
（`buffer-inplace-f16-parity` 对 `texture-pingpong`，均为每像素 8 字节）。`buffer-inplace` / `buffer-pingpong` 的
每像素字节数是纹理的 2 倍，与纹理直接相减得到的差额里同时包含带宽差异，不宜套用同一条阈值。

本项目在 1080p 的实测为：同数据量一对约 1.24 倍，16 字节对 8 字节约 1.65 倍，结论为保留 buffer 路线，
详见 [层持久缓冲性能测量记录](../../../docs/investigations/layer-persist-buffer-performance.md)。
跨 session 的绝对毫秒数不可比，见下文。

## 覆盖范围

- 只测逐像素本地累积；不覆盖随机访问、跨单元读取、收敛或失败语义。
- `buffer-inplace-f16-parity` 只对齐**每像素字节数**（`vec2f` 8 字节 vs `rgba16float` 8 字节），不对齐元素构成：
  前者是 2 个 32 位浮点，后者是 4 个 16 位浮点。当前 Shader ABI 没有 16 位元素类型，设备也未请求 `shader-f16`，
  真正的 4×f16 buffer 变体需要先扩 ABI。
- 同一台机器上不同浏览器 session 之间的绝对毫秒数会有明显漂移（实测差可达约 40%），跨 session 只应比较**同一次运行内部**的比值。
- 只在本机 GPU 上有意义；Apple / 移动端需在对应设备上单独运行。
