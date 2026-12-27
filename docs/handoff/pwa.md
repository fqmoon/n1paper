[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Handoff：PWA（可安装 + 离线启动）方案调研

## 状态

阶段 0a（图标资产）、0b（独立窗口安全区）、1a（manifest 与安装元数据）、1b（离线壳）、1c（开发与测试隔离）、阶段 2（冷启动更新与缓存生命周期）、阶段 3（持久化存储）与阶段 4（工程封口）均已完成并通过验收；可选阶段 5 中 5a（iOS 主屏与 Safari 存储隔离说明）已完成，5b（文件关联）与 5c（安装引导）已决定不做，5d 未开工。1b 的断网冷启动已于 2026-12-25 在真机 iOS 上验证通过，但只能用无 Cloudflare Access 的临时隧道；dev 出口 `paper.fqmoon.cc` 的 Access 会干扰离线壳（见“已确认的决定”）。安全区规则见 [ADR 0028](../adr/0028-safe-area-insets.md)。路线已确认：**方案 C（vite-plugin-pwa + Workbox，generateSW 模式）**，并顺带生成 manifest。更新策略已确认：不做用户确认与热更新，新版只在下次冷启动生效（见“阶段划分”）。本文件记录已核实的现状、候选方案、阶段划分与验收口径。

## 背景

仓库中此前只在两处提及 PWA：

- `WHY.md` 中英文版的“后面再说”路线图各有 `PWA` 一项。
- `docs/hardening/app-ui-foundation-maintenance.md` 的“浮层高度上限与焦点环尚未统一”一节写明：`viewport-fit=cover` 与 `env(safe-area-inset-*)` 等 PWA 落地时一并补，不要只给某一个弹窗加。

除此之外没有相关 ADR、设计文档或代码。全仓（除 `node_modules`）没有 manifest、service worker、可安装性相关内容。

当前应用基底：

- 部署为 GitHub Pages 项目页 `https://fqmoon.github.io/n1paper/`，Vite `base` 为 `/n1paper/`。纯静态，无后端、无账号、无遥测、无第三方运行时资源（字体、wasm、文档均随构建产物发布）。
- 用户数据在本机 IndexedDB（库名 `n1paper`，schema 版本 3），导入导出为 `.n1paper` / `.n1workspace` 文件，所以“数据离线”已经成立。
- 真正依赖网络的是载入应用壳：HTML、JS、CSS、wasm、图标等；关掉页面再开必须联网。
- 已有图标：`favicon.ico`（16/32）、`apple-touch-icon.png`（180×180）、`og-image.png`（1200×630）；阶段 0a 已补 `icon-192.png`、`icon-512.png` 与 `maskable-512.png`。阶段 1a 已生成 `manifest.webmanifest`（`name`/`short_name` `-1paper`、`/n1paper/` 前缀、standalone、主题/背景 `#f7f8fa`、三张图标）并在 `index.html` 写入 `theme-color`；阶段 1b 已生成并注册 service worker，预缓存除 `sw.js` 与 Workbox 运行时外的全部构建产物（18 项），导航回退到 `index.html`（仅生产构建注册）。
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
- **更新与数据安全**：IndexedDB 对不兼容 schema 直接报错，不做迁移；自动保存有 3 秒去抖；Shader 草稿不参与自动保存。service worker 更新不能静默接管并自动刷新，否则可能打断正在绘制或产生旧页/新缓存错配。采用等待态更新：不调用 `skipWaiting`、不启用 `clientsClaim`、不自动刷新，新版本只在用户关闭所有旧页面后的下一次冷启动生效；旧缓存保留到没有旧页面使用再清理。
- **既有启动失败路径**：`packages/app/index.html` 的静态启动遮罩与脚本加载失败提示要保留给真正的资源缺失/损坏场景，缓存层不能掩盖它们。
- **iOS 差异**：
  - 主屏安装的 Web 应用与 Safari 标签页在 iOS 上存储相互隔离，首次安装看到空工作区，需要导出/导入迁移（2026-12-27 真机实测确认）；对应说明见 5a。
  - 独立模式没有浏览器刷新/返回按钮，且现有 `docs/hardening/app-ios-unload-unsaved-loss.md` 记录的“立刻刷新/关标签丢最后一笔”仍存在。
  - 阶段 0b 已补 `viewport-fit=cover` 与安全区处理，独立全屏模式按 [ADR 0028](../adr/0028-safe-area-insets.md) 执行。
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

### 方案 C：vite-plugin-pwa + Workbox（已确认）

用构建插件自动生成预缓存清单、service worker，并生成 manifest。

- 效果：与 B 相同的离线能力，开发量最小，生态成熟；对 Vite 8 有明确 peer 支持。
- 代价：构建依赖树明显变重（见下节）；更新策略必须显式配置为用户确认，不能吃默认的自动接管；需适配 `/n1paper/` 基路径并接入现有校验与测试隔离。

### 方案 D：包装分发（TWA / Capacitor / Tauri / Electron）

不是 PWA；只有需要应用商店或更深系统集成时才考虑，会引入另一套构建与分发链路，本轮不建议。

### 可叠加项（任何路线均可后加）

- **持久化存储申请**：向浏览器申请 persistent storage；安装形态本身通常已提高保留优先级。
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

## 阶段划分

路线已确认 C；更新策略为“只在下一次冷启动生效”，不做确认提示、不自动刷新。每个子阶段可单独验收，大阶段在其所有子阶段通过后视为该部分功能的完成态。

### 阶段 0：前置准备（完成态：PWA 落地所依赖、但不属于 PWA 本体的改动完成）

- **0a 图标资产**：补 192 / 512 / maskable 图标。验收：尺寸、格式正确，maskable 内容在安全区内，产物可被引用；此时不改 manifest。
- **0b 独立窗口安全区**：补 `viewport-fit=cover`、`env(safe-area-inset-*)` 与现有浮层的内边距处理。验收：普通浏览器无回归，独立全屏或模拟刘海下无裁切；不依赖 service worker 即可单独验收。

### 阶段 1：可安装 + 离线冷启动（完成态：应用装得上，断网后关闭再打开仍能进入并绘制）

- **1a manifest 与安装元数据（已完成）**：生成 manifest，包含名称、`start_url`/`scope` 带 `/n1paper/`、standalone、主题色、图标引用等。验收：构建产物中存在合法 manifest，字段和图标路径全部指向 `/n1paper/`；此时不要求安装入口已可用。
- **1b 离线壳（已完成）**：生成并注册 service worker，预缓存全部产物（JS、CSS、wasm、字体、Shader 文档），导航回退到 `index.html`。验收：满足 Chromium 安装条件，联网加载一次后断网、关闭页面再打开仍能进入并绘制，wasm 不卡在启动阶段；原有启动失败兜底仍保留。本机已验证断网导航与预缓存资源命中；本机 WebGPU 不可用，离线后的实际绘制改在真机 iOS 确认。2026-12-25 真机 iOS 经无 Access 的临时隧道验证：联网打开待预缓存完成后断网，仍可离线启动并使用；在 `paper.fqmoon.cc` 的 Access 下则装不起离线壳。
- **1c 开发与测试隔离（已完成）**：开发、HMR 和 Vitest browser 环境不注册 service worker。验收：开发热更新正常，现有浏览器测试不受干扰。2026-12-25 本机验收：开发模式无 SW 注册、无 `sw.js`/workbox 请求；修改样式触发热更新生效且页面不重载，改回同样生效；根目录 `npm test` 通过 2375 失败 91，失败全部是浏览器 GPU 用例（app-browser 失败文件集与 2026-12-24 基线一致，两个浏览器会话的 WebGPU 能力检查报 `Instance dropped in popErrorScope`，node 项目 0 失败），无 SW 干扰迹象。

### 阶段 2：冷启动更新与缓存生命周期（完成态：升级只发生在冷启动，不打断当前页面）

- **2a 等待态更新策略（已完成）**：显式关闭自动接管与自动刷新（不调用 `skipWaiting`、不启用 `clientsClaim`）。验收：v1 页面开着时发布 v2，页面不刷新、不弹提示，新版本停在等待态。2026-12-25 本机验收：受 v1 控制的页面发布 v2 并触发更新检查后，新 SW 停在 waiting，旧页面仍执行 v1 资源、标记保留、未重载，期间旧 hashed JS/CSS 仍可取到 200。
- **2b 冷启动接管与旧缓存清理（已完成）**：关闭所有旧页面再打开时切换到新版并清理旧缓存。验收：冷启动后拿到 v2；旧页面存活期间不会因旧资源被删而报错；旧脚本不会配到新 schema。2026-12-25 本机验收：关闭 v1 页面后新开页面由新 SW 接管，拿到 v2 资源，旧 hashed JS/CSS 已从 precache 移除，无页面错误。无需额外代码改动，现有 Workbox 配置已满足。

### 阶段 3：持久化存储（完成态：申请持久化存储，并有可见、准确的状态反馈）

- **3a 申请与能力检测（已完成）**：检查持久化能力，调用申请接口，处理授予、拒绝、不支持三种情况。验收：三种分支都不报错，现有数据仍可读。2026-12-25 已实现：启动时提交申请、不阻塞渲染，失败只记警告；读取函数实时反映浏览器状态。
- **3b 界面反馈（已完成）**：在设置或状态区展示持久化状态与存储用量。验收：显示值与浏览器实际状态一致，不出现误导性保证文案。2026-12-25 已实现：设置面板「存储」区紧随「界面」，展示持久化状态与已用空间，每次打开设置都重读浏览器状态；仅在未授予时提供「授予」按钮，点击后重新申请并把结果以与诊断导出同样的短暂内联提示呈现；「持久化存储」标签旁问号说明授予失败的常见原因与做法（安装成应用即 PWA）。文案只陈述事实与后果，不承诺数据安全。

### 阶段 4：工程封口（完成态：PWA 行为由产物校验和自动测试固定下来）

- **4a 产物校验（已完成）**：覆盖 manifest、service worker、图标、预缓存清单和基路径。验收：故意删图标、漏预缓存文件或改错基路径时校验必然失败。2026-12-27 已实现：PWA 产物校验从 `verify-dist` 拆到 `pwa-artifacts.mjs`，除既有 manifest/图标/基路径检查外，新增 `sw.js` 存在且引用 Workbox 运行时、预缓存清单恰好覆盖除 `sw.js` 与 Workbox 运行时外的全部 dist 文件、导航回退到 `index.html`、不调用 `skipWaiting`/`clientsClaim` 且清理旧缓存；应用 JS 必须引用 `sw.js`；`verify-subpath` 额外按基路径验证 `sw.js` 与 manifest 图标的可达性和类型。破坏性用例由 `app-node` 测试固定（删图标、预缓存漏文件/多文件、改错基路径、错误更新策略、缺失或多余 Workbox 运行时等 12 项通过）。2026-12-27 完整 App 构建通过该校验（预缓存 18 项）。
- **4b 离线与更新自动验证（已完成）**：覆盖断网冷启动、v1 → v2 冷启动升级、旧缓存清理。验收：对应测试通过，破坏其中任一行为时测试会失败。2026-12-27 已实现：新增根配置 `app-pwa` 项目（`packages/app/scripts/pwa-runtime.e2e.mjs`），由 Node 驱动现有浏览器入口、自行把 App 构建到临时目录并在 `/n1paper/` 下提供静态服务；断网冷启动覆盖安装完成后离线打开、应用完成启动、全部预缓存资源可离线取到 200；更新用例覆盖旧页面打开时新版本停在 waiting、旧页面不重载且旧资源仍可取，关闭旧页面后新版本接管、旧 hashed 资源移出预缓存且旧 Workbox 代际缓存被清理。验收：2 项浏览器运行时用例通过，并已随根 `npm test` 全量跑过。
- **4c 回归与文档（已完成）**：App/SDK typecheck、现有测试、文档与 changelog。验收：全部通过且文档反映最终行为。2026-12-27 已完成：App 版本与 changelog 更新到 0.53.0（中文与英文镜像），README、使用指南补充安装/离线与存储状态说明，开发指南补充 `app-pwa` 验证入口；SDK、App、svg-stroke typecheck 通过；App 构建及 `verify:subpath`（11 个 URL）通过；node 项目 90 项通过；Windows 浏览器链路下根 `npm test` 144 个文件、2501 项全部通过。

### 阶段 5：可选后续

以下事项不阻塞前四个阶段，每项本身可单独验收，进入对应项时再定细节：

- **5a iOS 主屏与 Safari 存储隔离说明（已完成）**：使用指南「文稿存在哪」增加一条并列要点，写清 iOS 上主屏应用与 Safari 标签页是两份存储、装完看到空工作区不代表原来的没了，以及迁移路径（在 Safari 的工作区菜单导出 `.n1workspace` 或 `.n1paper`，在主屏应用里导入，之后固定只用一处）；README 中英文对应句从“个别浏览器”改为 iOS 具体情形与迁移步骤；设置「存储」区问号帮助补同样一条提醒（中英同步）。只陈述事实与做法，不承诺数据安全。2026-12-27 完成，隔离事实经真机实测确认。
- **5d 快捷入口**。

## 已确认的决定

- 阶段 5c 安装引导不做应用内 UX/UI（2026-12-27）：只有 Chromium 系能提供真实的安装按钮，其他浏览器只能给文字说明，应用内做就得同时维护两种形态；安装入口本就由浏览器提供（桌面 Chrome/Edge 地址栏或菜单，iOS 分享菜单「添加到主屏幕」，桌面 Firefox 不支持安装），写进文档即可。安装方式与各浏览器入口写成独立文档 `docs/install.md`，README 与使用指南只留链接，应用内不新增安装相关界面。
- 阶段 5b 文件关联不做（2026-12-27）：它只在 Chromium 系桌面且已安装的 PWA 里生效，覆盖面窄；会把应用从网页变成系统里的文件类型候选者，对操作系统有侵入性；应用也没有“由文件支撑的文稿”概念，双击打开实际等于导入一份新副本，语义容易误导；这类系统级行为进不了现有自动验证链路。导入导出继续走应用内的文件选择与下载。
- 路线选方案 C，可安装与离线壳一起落地（2026-12-23）。
- 更新不做用户确认、不做热更新，只在下一次冷启动生效（2026-12-23）。
- iOS 主屏与 Safari 存储隔离的迁移说明延后为可选项（2026-12-23）。
- 图标资产（192/512/maskable 与 12% 留白）的决定见 [ADR 0027](../adr/0027-site-icons.md)（2026-12-23）。
- 阶段 1a 采用插件默认的 `manifest.webmanifest`；GitHub Pages 对 `.webmanifest` 返回 `application/manifest+json`（2026-12-24 实测）。iOS 安装元数据保持 `theme-color` 默认状态栏，不写 `apple-mobile-web-app-status-bar-style`；iOS 27.3.1 实测 `black-translucent` 会由系统绘制半透明模糊状态栏、底部出现额外空带，且顶部 HUD 等 shader 内容会被状态栏模糊遮挡，未采用（2026-12-24）。
- 开发出口 `paper.fqmoon.cc` 的 Cloudflare Access 门禁会拦截 iOS 添加到主屏幕时的无 cookie 图标请求，主屏图标回退为标题首字母；这是 dev 预览环境限制，生产 GitHub Pages 公开访问正常，不为它修改 Access 或图标文件（2026-12-24）。
- dev 出口 `paper.fqmoon.cc` 的 Cloudflare Access 还会干扰离线壳：同域名下 iOS Safari 连 service worker 都装不起来，Chrome 只有同一标签内离线刷新可用、关闭标签新开失败；同一份 dist 走无 Access 的临时隧道（cloudflared quick tunnel 指向本机 8080）真机断网可用，Tunnel 本身透明。**dev 的 PWA 真机验证统一走临时隧道**，不改 `paper.fqmoon.cc` 的 Access 配置；生产 GitHub Pages 无门禁不受影响（2026-12-25）。
- 阶段 4b 离线与更新运行时验证作为根配置的 `app-pwa` 项目，由 Node 驱动浏览器并自行构建临时产物，不依赖 `dist`；沿用 Windows Chrome 或 `N1PAPER_PW_ENDPOINT`，不进入 CI（2026-12-27）。
- 阶段 1b 采用应用源码自行注册：插件不注入注册脚本，生产构建用 `navigator.serviceWorker` 按 `/n1paper/` 作用域注册生成的 SW，不引入 `workbox-window`；开发与浏览器测试由生产判断和关闭的开发选项隔离。除 `sw.js` 与 Workbox 运行时外的 18 个构建产物（含 wasm、字体、两篇 Shader 文档、图标；`manifest.webmanifest` 由插件自动补入）全部进入预缓存，导航回退到 `index.html`，显式关闭 `skipWaiting` 与 `clientsClaim`、开启旧缓存清理（2026-12-24）。
- 阶段 1b 验证边界：本地静态服务下 Chromium 实测 SW 作用域为 `/n1paper/`，18 项预缓存覆盖 dist 中除 `sw.js` 与 Workbox 运行时外的全部文件（dist 共 20 个文件，无重复项）；断网后新开页面导航由 SW 返回 200，离线取 wasm、Shader 文档、字体与 JS 均 200；开发模式无 SW 注册。本机 WebGPU 启动失败详情为 `Failed to get WebGPU adapter`，断网后的实际绘制未在本机验证（2026-12-24）。

## 验证方向

- 断网冷启动：首次联网加载完成 → 断网 → 关闭页面再打开仍可进入并绘制。
- 更新流程：发布新构建后，旧页面不被打断、不刷新、不弹提示；关闭所有页面再打开拿到新资源，旧缓存被清理。
- 基路径：部署在 `/n1paper/` 下，manifest 图标/启动地址、service worker 作用域均正确；现有 `verify:subpath` 通过。
- 数据：已有工作区在升级后仍可读；IndexedDB schema 不匹配的既有报错路径不被缓存层覆盖。
- iOS：独立模式安全区无裁切；已知刷新丢失窗口未被误认为已修复；存储隔离迁移说明属于可选的 5a。
- 回归：未启用 service worker 时现有桌面/移动端行为与测试不变。
