[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Handoff：PWA（可安装 + 离线启动）方案调研

## 状态

调研完成，未开工。本文件记录已核实的现状、候选方案、依赖与体积口径、建议路线和跟进事项，不含代码改动。

当前倾向：**方案 C（vite-plugin-pwa + Workbox，generateSW 模式）**，并顺带生成 manifest（即把“可安装”与“离线壳”一起落地）。待用户确认后再进入实施。

## 背景

仓库中此前只在两处提及 PWA：

- `WHY.md` 中英文版的“后面再说”路线图各有 `PWA` 一项。
- `docs/hardening/app-ui-foundation-maintenance.md` 的“浮层高度上限与安全区尚未统一”一节写明：`viewport-fit=cover` 与 `env(safe-area-inset-*)` 等 PWA 落地时一并补，不要只给某一个弹窗加。

除此之外没有相关 ADR、设计文档或代码。全仓（除 `node_modules`）没有 manifest、service worker、可安装性相关内容。

当前应用基底：

- 部署为 GitHub Pages 项目页 `https://fqmoon.github.io/n1paper/`，Vite `base` 为 `/n1paper/`。纯静态，无后端、无账号、无遥测、无第三方运行时资源（字体、wasm、文档均随构建产物发布）。
- 用户数据在本机 IndexedDB（库名 `n1paper`，schema 版本 3），导入导出为 `.n1paper` / `.n1workspace` 文件，所以“数据离线”已经成立。
- 真正依赖网络的是载入应用壳：HTML、JS、CSS、wasm、图标等；关掉页面再开必须联网。
- 已有图标：`favicon.ico`（16/32）、`apple-touch-icon.png`（180×180）、`og-image.png`（1200×630）；缺 192、512 与 maskable 图标，没有 manifest、theme-color、service worker。
- 构建校验脚本：`packages/app/scripts/verify-dist.mjs` 与 `packages/app/scripts/verify-subpath.mjs`，检查产物引用与子路径可达性；新增 PWA 文件需纳入同类检查。

## 目标拆解

“要 PWA”实际包含四件可独立决定的事，不要把选项混为一谈：

1. **可安装**：manifest + 图标 + 独立窗口/主屏入口。
2. **可离线启动**：service worker 预缓存应用壳，断网/弱网也能冷启动。
3. **数据更稳**：申请持久化存储，降低浏览器回收本地数据的概率。
4. **系统集成**：文件关联（双击 `.n1paper`）、快捷入口等。

前两项是能力层；上轮讨论的 A/B/C/D 是路线层，不要当成并列的独立模块（见“方案之间的关系”）。

## 关键约束

- **子路径与托管形态**：站点在 `/n1paper/`，GitHub Pages 不能自定义响应头。manifest 的 `start_url`/`scope`/图标地址、service worker 注册路径与作用域都必须带此前缀；service worker 只能控制 `/n1paper/` 以下，对本应用够用。
- **更新与数据安全**：IndexedDB 对不兼容 schema 直接报错，不做迁移；自动保存有 3 秒去抖；Shader 草稿不参与自动保存。service worker 更新不能静默接管并自动刷新，否则可能打断正在绘制或产生旧页/新缓存错配。应采用“发现新版本 → 提示用户，用户决定刷新或下次冷启动生效”，并保留旧版本缓存直到无页面使用。
- **既有启动失败路径**：`packages/app/index.html` 的静态启动遮罩与脚本加载失败提示要保留给真正的资源缺失/损坏场景，缓存层不能掩盖它们。
- **iOS 差异**：
  - 主屏安装的 Web 应用与 Safari 标签页在 iOS 上存储相互隔离，首次安装看到空工作区，需要导出/导入迁移。
  - 独立模式没有浏览器刷新/返回按钮，且现有 `docs/hardening/app-ios-unload-unsaved-loss.md` 记录的“立刻刷新/关标签丢最后一笔”仍存在。
  - 当前 `index.html` viewport 未带 `viewport-fit=cover`，没有 `env(safe-area-inset-*)` 处理；独立全屏模式需一并补。
- **WebGPU 不受影响**：安装形态不改变渲染引擎与 WebGPU 可用性，不解决也不恶化浏览器/设备兼容。
- **无后端**：推送通知、后台同步、账号同步都无落点；PWA 只做安装与离线壳。
- **测试环境**：service worker 必须在开发与浏览器测试中关闭，避免干扰现有 Vitest browser 测试与 HMR。

## 方案

### 方案 A：只做可安装

manifest + 图标 + theme-color 等，不加 service worker。

- 效果：独立窗口/主屏图标；首次打开仍需联网，无离线启动。
- 成本低，适合先落地安装形态。
- 注意各浏览器对安装入口判定不同，不应把“自动弹安装提示”当保证；Chromium 外需用户自行“添加到主屏幕”。

### 方案 B：自研最小 Service Worker

手写 service worker + 构建期生成预缓存清单。

- 效果：完整离线冷启动；缓存与更新节奏完全可控，零新增依赖；自写 service worker 体积通常仅几 KB。
- 代价：自行实现清单生成、导航回退、版本清理、多标签页与更新提示，并补测试与产物校验。

### 方案 C：vite-plugin-pwa + Workbox（当前建议）

用构建插件自动生成预缓存清单、service worker，并生成 manifest。

- 效果：与 B 相同的离线能力，开发量最小，生态成熟；对 Vite 8 有明确 peer 支持。
- 代价：构建依赖树明显变重（见下节）；更新策略必须显式配置为用户确认，不能吃默认的自动接管；需适配 `/n1paper/` 基路径并接入现有校验与测试隔离。

### 方案 D：包装分发（TWA / Capacitor / Tauri / Electron）

不是 PWA；只有需要应用商店或更深系统集成时才考虑，会引入另一套构建与分发链路，本轮不建议。

### 可叠加项（任何路线均可后加）

- **持久化存储申请**：向浏览器申请 persistent storage；安装形态本身通常已提高保留优先级。
- **文件关联**：manifest 声明 `.n1paper` / `.n1workspace` 打开方式。仅 Chromium 桌面端支持较好，且应用目前没有“启动时接收外部文件”的代码，需要新增启动处理。
- **安装引导界面**：Chromium 可监听安装事件在合适位置提示，其他浏览器给文字引导。
- **快捷入口**：如“新建文稿”启动参数，需要应用侧处理。

## 方案之间的关系（为何“A + C”）

A 是能力目标，B/C 是离线壳实现路线，不在同一维度：

- `vite-plugin-pwa` 本身就带 manifest 生成，配置名称、主题色、图标即可产出。因此“A + C”实际是 C 顺带完成 A，不额外增加依赖，也不需要先单独实施 A。
- 只有暂不上 service worker、只要安装形态时，A 才作为独立阶段存在。
- 反过来可以只做离线不配 manifest，但那样没有独立窗口/图标入口，价值少一块，不建议。

## C 的依赖与体积口径

以下来自调研时的 npm registry 元数据与 jsDelivr 文件大小（2026-12 快照），实施前应复核版本。

### 开发/构建依赖（不进入部署产物）

- `vite-plugin-pwa@2.0.0`：解包约 242 KB，直接依赖 5 个：`debug`、`tinyglobby`、`pretty-bytes`、`workbox-build`、`workbox-window`；peer 支持 Vite 3–8。
- 大头是 `workbox-build@7.4.1`：28 个直接依赖，包含 Babel 7（core / preset-env / runtime）、Rollup 4 及其插件（babel、node-resolve、replace、terser）、ajv、glob、fs-extra、source-map 等；展开为百级 npm 包、几十 MB 的 node_modules 量级。
- 参照：当前仓库 `package-lock.json` 为 124 个包，引入后开发依赖树会明显增重，影响本地安装、CI 安装与缓存，但不增加用户下载。
- 可选 peer `@vite-pwa/assets-generator` 不建议引入（会带原生图像依赖）；图标用项目现有 logo/脚本导出即可。

### 部署产物（dist）

- `sw.js`：`generateSW` 只打包用到的 Workbox 运行时。按 7.4.1 的 prod 文件计：precaching 7009 B + strategies 6934 B + routing 3476 B + core 3126 B ≈ 20.5 KB；加预缓存清单与胶水代码，整文件约 25–35 KB，gzip 后约 8–10 KB。
- `manifest.webmanifest` 约 1 KB。
- 图标：补齐 192、512、maskable 等，视设计几十到几百 KB；可压到约 100 KB 量级。
- 主应用 JS 可基本不增：自己用 `navigator.serviceWorker` 注册并做更新提示即可零增量；若使用插件虚拟模块的更新提示，会引入 `workbox-window`（prod 约 3.3 KB 压缩前 / gzip 约 1.5 KB）。

### 用户浏览器存储

- 预缓存会把整站静态资源复制到 Cache Storage，与 HTTP 缓存并存。当前最大固定资产是约 305 KB 的 wasm，加 JS/CSS/字体/图片/两篇 Markdown，整站量级估计为几 MB；会增加用户本地占用，不改变服务器包体积。

## 建议实施方向

1. **确认路线**：选 C（或 B）。
2. **先落能力基线**：manifest（名称、`start_url` 与 `scope` 带 `/n1paper/`、`display: standalone`、theme/background color、lang）、192/512/maskable 图标、theme-color、iOS 所需标记；同时补 `viewport-fit=cover` 与安全区（按 hardening 条目的要求连现有浮层一并处理）。
3. **离线壳**：`generateSW` 预缓存全部构建产物，导航回退到缓存 `index.html`；更新策略选用户确认型（不自动刷新）；清理旧缓存时机要保证活着的旧页面仍可用。
4. **持久化存储**：在合适时机申请 persistent storage，可在设置/状态区体现。
5. **校验与测试**：扩展 `verify-dist.mjs` / `verify-subpath.mjs` 覆盖 manifest、service worker、图标与基路径；开发与 Vitest 环境关闭 service worker；补离线启动、更新提示、缓存清理边界的手测/自动验证。
6. **可选后续**：文件关联（含应用启动接收文件的新逻辑）、安装引导、快捷入口。

## 需要用户确认的开放问题

- **路线**：C 还是 B？（若不愿增加构建依赖/倾向完全手控，选 B。）
- **安装形态**：是否本轮就要独立窗口/图标（要则 manifest 一并做）。
- **更新交互**：新版本提示放在现有哪个界面（状态/设置/启动时提示），以及是否允许下次冷启动自动生效。
- **iOS 存储隔离提示**：安装后首次为空是否给出导出/导入说明，放在哪个入口。
- **文件关联**：是否本轮纳入，还是作为后续独立任务。

## 验证方向

- 断网冷启动：首次联网加载完成 → 断网 → 重新打开站点仍可进入并绘制。
- 更新流程：发布新构建后，旧页面不被打断；出现更新提示；确认刷新后使用新资源，旧缓存被清理。
- 基路径：部署在 `/n1paper/` 下，manifest 图标/启动地址、service worker 作用域均正确；现有 `verify:subpath` 通过。
- 数据：已有工作区在升级后仍可读；IndexedDB schema 不匹配的既有报错路径不被缓存层覆盖。
- iOS：主屏安装后首次为空、导出/导入可用；安全区无裁切；已知刷新丢失窗口未被误认为已修复。
- 回归：未启用 service worker 时现有桌面/移动端行为与测试不变。
