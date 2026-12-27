[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：站点图标与分享图由 Logo 动画帧生成

## 状态

已采用，已实现于 App 0.53.0。manifest 引用、离线缓存与更新策略见 [ADR 0029](0029-pwa-offline-shell.md)，不在本 ADR。

## 背景

站点需要 favicon、`apple-touch-icon`、manifest 的 192/512/maskable 图标与 Open Graph 分享图。外观源有两个候选：

- `docs/assets/logo.webp` 是 Logo 的动画成片；
- `docs/logo/logo.svg` 是中心线位置与墨迹覆盖参考，不是最终视觉效果（颜色、粗细、动态由引擎决定，见 `docs/logo/README.md` 与 [ADR 0018](0018-logo-ink-reference.md)）。

各类消费者的约束不同：抓取器不认 WebP 和动画；标签栏有深浅两色；iOS 会把透明底的 touch icon 填黑；maskable 图标会被系统裁成圆形、圆角等形状，并约定中心 40% 半径的安全圆。重新生成图标不应要求机器有 GPU 或系统图像工具。

## 决定

站点图标与分享图统一由 `docs/assets/logo.webp` 的**第 0 帧**生成，脚本为 `tools/readme-assets/make-site-icons.mjs`：用 Playwright 启动 Chromium，浏览器原生解码 WebP，把帧画进 2D canvas 再按目标尺寸导出 PNG。整个过程只用 CPU，不初始化 WebGPU，不引入图像工具依赖。

生成并提交到 `packages/app/public/` 的产物：

| 文件 | 尺寸 | 构图 |
| --- | --- | --- |
| `favicon.ico` | 16×16 + 32×32 | 透明底，6% 留白；标签栏深浅两色都能成立 |
| `og-image.png` | 1200×630 | 第 0 帧居中，纸色 `#f7f8fa` 底，静态图 |
| `apple-touch-icon.png` | 180×180 | 纸色底，12% 留白 |
| `icon-192.png` / `icon-512.png` | 192×192 / 512×512 | 纸色底，与 touch icon 同构图，12% 留白 |
| `maskable-512.png` | 512×512 | 纸色铺满，与普通图标同为 12% 留白 |

- **非 favicon PNG 一律铺纸色 `#f7f8fa`，不用透明底**：iOS 会把透明 touch icon 填黑，抓取器把透明当白或黑，maskable 被裁形后更不能透明。
- **最终外观只认动画帧**：`logo.svg` 不用于栅格化，也不重画近似图；分享图用静帧是因为抓取器不认 WebP 与动画，favicon 用静帧是因为浏览器基本只画第一帧。
- **maskable 与普通图标共用 12% 留白**：实测墨迹最远点为半边的 43.4%，略超 40% 的安全圆，常规圆形/圆角遮罩不会裁切，只有更激进的非圆遮罩可能削到右上笔尖和左下起笔；为保留主屏上的观感，接受这点风险。
- 脚本可重复：同一帧重跑产出逐字节一致的 PNG。换帧或调整构图只改脚本参数并重跑，不手改 PNG。

## 取舍与后果

- maskable 没有用更大的留白（16% 时最远点约 38.9%，可完全落入安全圆）：图标会明显缩一圈，对比后选择与普通图标一致的 12%。
- 16px 的 favicon 会糊，这是笔画几何决定的（下采样后笔画只有 1–1.5px 宽），换成矢量重画也一样。
- 重生成脚本属于开发工具，依赖已有的 Playwright Chromium，不进入部署产物；因此不需要额外图像工具，也不引入 `@vite-pwa/assets-generator` 之类的原生图像依赖。
- 图标文件是静态提交产物，不由构建期现场生成，`vite build` 直接从 `public/` 复制。

## 被否的方案

| 方案 | 否决原因 |
| --- | --- |
| 从 `docs/logo/logo.svg` 栅格化或重画 | SVG 是位置/墨迹参考，不是动画最终外观 |
| 系统图像工具或 Node 原生图像库导出 | 需要额外依赖或本机缺少工具；已有 Chromium 能直接解码真实帧且无需 GPU |
| maskable 用 16–20% 留白进入安全圆 | 安全但主屏上明显缩小，用户对比后选 12% 观感 |
| 共享图/图标使用动画 WebP | 抓取器不认 WebP、不播动画；favicon 也只画第一帧 |
| touch/app 图标保留透明底 | iOS 填黑、抓取器处理不一致、maskable 裁形会露底 |
| 引入 `@vite-pwa/assets-generator` 等生成链 | 带来原生图像依赖与额外构建链；现有第 0 帧脚本已经覆盖 |
