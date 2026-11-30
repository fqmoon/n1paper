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
| 尺寸 | 640 宽，按内容包围盒决定高度（当前 640×538） |
| 帧 | 84 帧 × 50ms = 4.2s，无限循环 |
| 编码 | `img2webp -lossy -q 75 -m 4`，当前约 1.56MB |
| 背景 | 透明（alpha 保留）。彩虹笔画在浅色与深色主题下都清楚 |

调色板周期是 4.194304 秒，84 × 50ms = 4200ms 与之相差 0.14%，接缝处不可见。帧间隔受编码器 10ms 粒度限制，无法再逼近。

`-quality` 只影响体积：实测 70/80/90 分别约 1.7/1.9/2.3MB。ImageMagick 6 的 WebP 委托不认这个参数——质量 20 与 90 输出字节完全相同——这是换成 `img2webp` 的原因。

## stroke-writing.webp

```bash
node tools/readme-assets/capture-stroke.mjs --preview   # 只出一张静态帧，改字形时用
node tools/readme-assets/capture-stroke.mjs             # 带落叶的书写动画
node tools/readme-assets/encode-stroke.mjs              # 合成 docs/assets/stroke-writing.webp
```

当前成片：1600×619，103 帧 × 40ms ≈ 4.1s，`q=80`，约 0.59MB。浏览器里播完停在末帧，不会重头再来。

### 和 logo 那份的区别

**不透明。** 网格纸、墨迹、落叶都要在画面里，所以这一份保留网格纸层，并在合成时压上 App 的画布底色（页面里是纯白）——纸色来自页面样式，不在图层里，不压上去就会得到透明底。

**字是驱动出来的，不是录出来的。** 每帧把当前笔画推进一点、把指针挪到最新采样点并按住、再设定该帧的时间，所以落叶恰好长在笔尖经过的地方。字形是模块里手写的单线路径（`GLYPHS`），改完用 `--preview` 看一眼，不必等整段重录。

**落叶参数被调大过。** 模板默认 20px 在这个舞台尺寸下只是一粒彩点，脚本把数量、大小、速度与生存时间都调高了一档。

**笔画用重影笔，并且带手抖。** 墨迹层装的是重影笔（墨色本体加一块沿固定方向错开的红色投影），与 logo 那份是同一支笔。轨迹在平滑之后、等距重采样之前，沿自身法向叠三层谐波作为手抖，再叠一个极小的基线漂移——白噪声会让边缘发糊，谐波才像手。相位由固定种子的伪随机数给出，所以同一版本重录得到同样的抖动。

**成片是一条横幅，不是整页。** 裁切框由全部笔画的包围盒加上留白算出（左右 60、上下 90 像素），留白是为了给落叶飞出画面的余地。
