[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# README 素材生成

README 里的四份素材不是设计稿，是 App 真实渲染的截图与动画。这个目录负责其中可脚本化的三份，让素材能一次性重录，而不是每次手拖。第四份 `guide.png` 不在这里：截图与标注都由人完成。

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

当前成片：1600×619，103 帧 × 40ms ≈ 4.1s，`q=80`，约 0.59MB。无限循环（`-loop 0`）：写完的整句会直接跳回空白重新写。

### 和 logo 那份的区别

**不透明。** 网格纸、墨迹、落叶都要在画面里，所以这一份保留网格纸层，并在合成时压上 App 的画布底色（页面里是纯白）——纸色来自页面样式，不在图层里，不压上去就会得到透明底。

**字是驱动出来的，不是录出来的。** 每帧把当前笔画推进一点、把指针挪到最新采样点并按住、再设定该帧的时间，所以落叶恰好长在笔尖经过的地方。字形是模块里手写的单线路径（`GLYPHS`），改完用 `--preview` 看一眼，不必等整段重录。

**落叶参数被调大过。** 模板默认 20px 在这个舞台尺寸下只是一粒彩点，脚本把数量、大小、速度与生存时间都调高了一档。

**笔画用重影笔，并且带手抖。** 墨迹层装的是重影笔（墨色本体加一块沿固定方向错开的红色投影），与 logo 那份是同一支笔。轨迹在平滑之后、等距重采样之前，沿自身法向叠三层谐波作为手抖，再叠一个极小的基线漂移——白噪声会让边缘发糊，谐波才像手。相位由固定种子的伪随机数给出，所以同一版本重录得到同样的抖动。

**成片是一条横幅，不是整页。** 裁切框由全部笔画的包围盒加上留白算出（左右 60、上下 90 像素），留白是为了给落叶飞出画面的余地。

## 站点图标与 og:image

```bash
node tools/readme-assets/make-site-icons.mjs          # 默认取动画第 0 帧
node tools/readme-assets/make-site-icons.mjs --frame 42
```

一次写七个文件，都在 `packages/app/public/`：`og-image.png`（1200×630）、`favicon.ico`（16+32，透明底）、`apple-touch-icon.png`（180×180，纸色底）、`icon-192.png`、`icon-512.png`（纸色底，manifest 用的普通图标）、`maskable-512.png`（纸色底，与普通图标同样 12% 留白，保持同一构图与观感）。**不需要 GPU，也不需要 webp 工具**：Chromium 自己解码动画 WebP，脚本把那一帧画进 canvas 再按目标尺寸截图。生成的背景与取舍见 [ADR 0027](../../docs/adr/0027-site-icons.md)。

### 为什么是静帧

- **og:image 只能是静态图。** Slack、微信、Facebook 的抓取器不认 WebP，更不认动画。所以「用 logo 动图做 og image」落地成「取动画的一帧」。
- **favicon 基本不播动画。** Chrome/Edge 只画第一帧，只有 Firefox 认 SVG 里的 SMIL。16px 下彩虹条纹本来就成噪点。
- 因此 `favicon.ico` 就是原图下采样，没有重画：16 与 32 各一帧，四周留 6% 余量，免得上沿被标签栏切掉。

### 已知取舍

| 项 | 取值 |
| --- | --- |
| 底色 | `favicon.ico` 透明（标签栏深浅两色都得成立）；其余 PNG 都铺 `#f7f8fa` 纸色——iOS 会把透明底填成黑色，抓取器也把透明当白或黑，maskable 还会被系统裁形，更不能透明 |
| maskable 留白 | 与普通图标同为 12%：已实测墨迹最远点为半边的 43.4%，略超 40% 安全圆，常规圆形/圆角遮罩不会裁切，只有更激进的非圆遮罩可能削到笔尖；为了主屏上的观感接受这点风险 |
| 帧 | 第 0 帧（彩虹从左上进入）。换时间点用 `--frame` |
| 16px | 糊。这是几何决定的：原图笔画在 16px 里只有 1–1.5px 宽，换矢量也一样 |
| `og:image` 的 URL | 写死在 `packages/app/index.html` 里，是绝对地址；站点换域名时要一起改 |

## architecture.png

```bash
FB=~/.agents/skills/focusboard/focusboard.mjs                 # focusboard 0.2.4
node $FB check architecture.board.json --text                 # 先自查
node $FB submit architecture.board.json --out /tmp/arch        # 出 board.svg
node render-svg.mjs /tmp/arch/board.svg ../../docs/assets/architecture.png --width 1600
```

`architecture.board.json` 是唯一源，改图改这个文件而不是改 PNG。`check` 先跑：它查越界、框重叠、线穿框、文字溢出、文字过密与整页无嵌套，`submit` 有 error 时一个字节都不写。`render-svg.mjs` 只做栅格化，不认识这张图——任何 focusboard 板都能用，`--pad` 是板子的格单位（100 单位 = 一格），底色从 SVG 自带的页底读，所以换主题不用改脚本。

### 为什么这样做

**不用 mermaid。** GitHub 虽然原生渲染 mermaid 代码块，但那样就没有 `architecture.png` 这个文件了，与素材规格冲突；mermaid-cli 还要另装 puppeteer 并联网拉浏览器。

**亮色，不写 `theme`。** focusboard 0.2.4 的默认主题就是亮色「纸」（`#f7f3e9`），与本项目其它素材、以及 App 的画布底一致。0.2.3 只有暗色，图是一块深色卡片；升级后这个问题消失了。

**外层那个虚线框是分组，不是装饰。** 0.2.4 会把「一页全是同级框」报成 `flat_board`（info 级）。这条报得对：App、SDK、两个内核与图层链都在浏览器里跑，本来就该有一个容器把它们圈起来。容器同时替掉了原稿页尾那句「runs entirely in the browser」。

**文字大小由列数决定，所以选 `medium` 档。** 一个字高固定 0.78 格，板子越宽字相对越细。这张板 36 列宽，1600 像素的 PNG 里字高约 35 像素，README 按 800 宽显示时约 17 像素。用 `large`（48 列）试过，同样宽度下字只有 13 像素。

**单行框一律 `h=1`。** focusboard 的文字在框内顶对齐：`h=1` 装一行刚好居中，`h=2` 装一行会在下面空出一整行；两行字的框用 `h=2` 则刚好装满。

**注释不是框。** `buffers can persist across frames` 是 `border: "none"` 的 rect——focusboard 里无边框 rect 就是写句子用的，不参与「文字过密」检查，也不会被当成可连线的节点。

### 规格与已知取舍

| 项 | 取值 |
| --- | --- |
| 尺寸 | 1600×888（README 按 800 宽显示，即 2 倍图） |
| 底色 | `#f7f3e9`，focusboard 亮色主题，不透明 |
| 字体 | monospace，全图英文 |
| 重录成本 | 改 JSON → `check` → `submit` → `render-svg.mjs`，四步；同版本重跑得到字节相同的 PNG |

没有浅色/暗色两版：focusboard 只有两套主题，而 README 只引用一张 `<img>`。图上文字全英文，是因为图里是 App / SDK / WASM / WebGPU 这类在中文正文里也保留英文的技术名词——不是为了对齐某个语言的 README（默认页是中文，英文在 `README.en.md`）。只有一份图，两版自然复用。
