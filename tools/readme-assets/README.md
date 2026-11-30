[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# README 素材生成

README 里的五份素材不是设计稿，是 App 真实渲染的截图与动画。这个目录负责其中可脚本化的部分，让素材能一次性重录，而不是每次手拖。

## 前置条件

- **一个能取到硬件 WebGPU 的浏览器**。WSL 内不行：容器里只有 CPU 侧的 Vulkan 实现（llvmpipe），Chromium 只能拿到 SwiftShader，App 启动即报设备丢失。可行做法是在 Windows 侧开一个独立的 Chrome 实例，从 WSL 通过 CDP 连过去：

```bash
pwsh.exe -NoProfile -Command "Start-Process 'C:\Program Files\Google\Chrome\Application\chrome.exe' -ArgumentList '--remote-debugging-port=9222','--remote-allow-origins=*','--user-data-dir=' + (Join-Path $env:TEMP 'n1paper-capture')"
```

- **libwebp 工具**：`sudo apt install webp`，提供 `img2webp` 与 `webpinfo`。
- **已构建的 SDK**：`npm run build --workspace=n1paper`。

## logo.webp

```bash
node tools/readme-assets/capture-logo.mjs      # 抓 84 帧到 tmp/frames/logo/
node tools/readme-assets/encode-logo.mjs       # 合成 docs/assets/logo.webp
```

`capture-logo.mjs` 会自己起一个专用的 dev server（端口 5174，见 `vite.capture.config.mjs`），抓完自动关掉；加 `--no-server` 可复用它已起好的那个。可选参数：`--frames`、`--step-ms`；环境变量 `CDP_URL`、`APP_URL`。`encode-logo.mjs` 可选 `--quality`、`--delay`、`--method`。

### 为什么这样做

**画自己的画布，不走 App 界面。** 网格纸层不接受笔画，因此在图层栏里根本不出现，界面上没有把它隐藏的入口。脚本改为直接用 SDK 建一份文稿，图层描述里就不含网格纸——透明底是构造出来的，不是截出来的。

**相位是算出来的。** SDK 公开了"暂停动画""设定毫秒时间""取回成品图"三件事，并会在每帧提交时报告该帧的时间。抓帧因此是：设定时间 → 等到时间匹配的帧提交 → 取图。同一个时间点重录得到同一张图，换帧率、只重录一段都不需要重新对齐。

**取图而不是截屏。** 页面截图会连页面背景一起合成，透明会被吃掉。`captureImage()` 读回的是提交过的视口内容，含 alpha。

**按两倍尺寸渲染再缩到 640。** 舞台是 1600×1000，backing 是 3200×2000，脚本按不透明像素的包围盒裁切、留白、再缩到 640 宽——比直接在输出尺寸上抗锯齿便宜。

### 规格与已知取舍

| 项 | 取值 |
| --- | --- |
| 尺寸 | 640 宽，按内容包围盒决定高度（当前 640×539） |
| 帧 | 84 帧 × 50ms = 4.2s，无限循环 |
| 编码 | `img2webp -lossy -q 75 -m 4`，当前约 1.75MB |
| 背景 | 透明（alpha 保留）。彩虹笔画在浅色与深色主题下都清楚 |

调色板周期是 4.194304 秒，84 × 50ms = 4200ms 与之相差 0.14%，接缝处不可见。帧间隔受编码器 10ms 粒度限制，无法再逼近。

`-quality` 只影响体积：实测 70/80/90 分别约 1.7/1.9/2.3MB。ImageMagick 6 的 WebP 委托不认这个参数——质量 20 与 90 输出字节完全相同——这是换成 `img2webp` 的原因。

## 另外三份素材

`stroke-writing.webp` 需要在真实界面里投递带压力的笔事件；`paper.png` 与 `guide.png` 需要先有真机截图。它们尚未脚本化。
