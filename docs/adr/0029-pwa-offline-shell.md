[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：可安装与离线冷启动（PWA）

## 状态

已采用，已实现于 App 0.53.0。站点图标见 [ADR 0027](0027-site-icons.md)，独立窗口安全区见 [ADR 0028](0028-safe-area-insets.md)。

## 背景

应用此前只有浏览器标签页一种打开方式，数据已经在本机 IndexedDB 里，但应用壳（HTML、JS、CSS、wasm、字体、Shader 文档、图标）每次打开都要联网。目标拆成四件可独立决定的事：可安装、可离线启动、数据更稳（申请持久化存储）、系统集成（文件关联、快捷入口等）。

约束来自站点的托管形态与数据安全：

- 部署为 GitHub Pages 项目页，基路径固定为 `/n1paper/`，且不能自定义响应头。
- IndexedDB schema 不兼容时直接报错、不做迁移；自动保存有 3 秒去抖；Shader 草稿不自动保存。缓存层与更新时机不能打断正在进行的绘制，也不能让旧脚本配到新 schema。
- 无后端、无账号、无遥测：推送通知与后台同步没有落点。
- 既有静态启动遮罩与脚本加载失败提示用于真正的资源缺失或损坏，缓存层不可将其掩盖。
- 开发、HMR 与 Vitest 浏览器测试不能被 service worker 干扰。

## 决定

### 路线：vite-plugin-pwa + Workbox（generateSW）

用构建插件生成预缓存清单、service worker 与 manifest（`manifest.webmanifest`）。manifest 与 service worker 同属一个配置，因此不单独实施「只做 manifest」；两件事一起落地。

- 插件不注入注册脚本（`injectRegister: false`），由 App 在生产构建里用 `navigator.serviceWorker` 按基路径作用域注册生成的 `sw.js`，不引入 `workbox-window`。
- manifest 采用插件默认文件名 `.webmanifest`：GitHub Pages 对它返回 `application/manifest+json`。网站名称 `-1paper`、`standalone` 独立窗口；iOS 安装元数据保持 `theme-color` 默认状态栏，不写 `apple-mobile-web-app-status-bar-style`（真机上 `black-translucent` 会让系统绘制半透明状态栏并遮挡顶部内容）。
- 应用包自行注册与插件虚拟模块的更新提示都不需要：不提供应用内更新 UI。

### 基路径与作用域

`start_url`、`scope`、manifest 图标地址、service worker 的注册路径与作用域全部带 `/n1paper/` 前缀。service worker 只控制前缀之下，对本应用足够。

### 更新只在下一次冷启动生效

不弹更新确认、不做热更新、不自动刷新。采用等待态更新：

- `registerType: 'prompt'`，不调用 `skipWaiting`、不启用 `clientsClaim`：旧页面开着时新版本停在 waiting 状态，不接管、不重载。
- 关闭所有旧页面后再次打开，新版本接管；旧页面存活期间旧 hashed 资源仍可取到，不会因旧缓存被删而报错。
- 开启 `cleanupOutdatedCaches`，激活时清理旧的 Workbox 代际缓存。
- 交付校验只允许被等待态消息处理器包住的 `skipWaiting` 调用，并禁止 `clientsClaim`。

### 预缓存全部构建产物

预缓存清单为 dist 中除 `sw.js` 与恰好一个 `workbox-*.js` 运行时外的全部文件（含 wasm、字体、两篇 Shader API Markdown、图标、manifest）；导航回退到 `index.html`。应用壳的任何一项缺失都只会在离线启动时表现为卡住，所以校验要求「恰好覆盖」，不靠手工列表。

### 持久化存储

启动时非阻塞申请 persistent storage，失败只记警告，不阻塞渲染也不触碰数据；浏览器不支持或拒绝都不算错误路径。设置面板的「存储」区每次打开都重读浏览器实时状态（授予可能在应用外被撤销），显示持久化状态与已用空间，仅在未授予时提供「授予」按钮；申请结果以短暂内联提示呈现。文案只陈述事实与后果，不承诺数据安全。授予后的效果仍只是「降低浏览器因空间不足或站点长期未访问而回收数据的概率」。

### 开发与测试隔离

service worker 只在生产构建注册：插件开发选项关闭，并在注册函数里以生产判断提前返回。开发、HMR 与 Vitest 浏览器测试不产生 `sw.js` 请求。

### 自动验证

- 产物校验 `verifyPwaArtifacts`（`packages/app/scripts/pwa-artifacts.mjs`）由 `verify-dist` 调用：检查 manifest 字段与基路径、图标、`index.html` 引用与元信息、`sw.js` 引用 Workbox 运行时、预缓存恰好覆盖全部产物、导航回退、更新策略与旧缓存清理、应用包按基路径注册；`verify-subpath` 另按基路径验证 `sw.js` 与 manifest 图标可达。破坏性用例由 app-node 项目的测试固定。
- 运行时行为由根配置的 `app-pwa` 项目验证（`packages/app/scripts/pwa-runtime.e2e.mjs`，Node 驱动真实浏览器、自行把 App 构建到临时目录、不依赖 `dist`）：覆盖断网冷启动、旧页面开着时新版本停在 waiting、关闭旧页面后的冷启动接管与旧缓存清理。它需要能完成 App 启动（WebGPU 可用）的浏览器，不进 CI。

### iOS 差异

- 主屏安装的 Web 应用与 Safari 标签页在 iOS 上存储互相隔离：首次安装看到空工作区，需在 Safari 导出 `.n1workspace` 或 `.n1paper` 后在主屏应用导入。该事实与迁移做法写进 `docs/install.md`、README、使用指南与设置问号帮助。
- 独立模式没有浏览器刷新/返回按钮；「刚画完立刻刷新/关标签丢最后一笔」是既有缺口，仍由 [app-ios-unload-unsaved-loss.md](../hardening/app-ios-unload-unsaved-loss.md) 承载，不因 PWA 而改变。
- 安全区规则见 ADR 0028。

### 不做的系统集成

- **文件关联不做**：只在 Chromium 系桌面且已安装的 PWA 中生效，覆盖面窄；会侵入操作系统文件类型注册；应用没有「由文件支撑的文稿」概念，双击实际等于导入一份新副本，语义误导；系统级行为进不了现有自动验证链路。导入导出继续走应用内文件选择与下载。
- **应用内安装引导不做**：只有 Chromium 系能提供真实安装按钮，其他浏览器只能文字说明，应用内维护两种形态不划算；安装入口本就由浏览器提供，写进独立文档 `docs/install.md`，README 与使用指南留链接。
- **快捷入口（未做）**：作为可选附加项保留，不阻塞上述能力。
- **推送与后台同步**：无后端，无落点。

## 取舍与后果

- 构建依赖树明显变重（`vite-plugin-pwa` 传递 `workbox-build` 展开为百级 npm 包），只影响本地与 CI 安装，不增加用户下载。
- 部署产物增加 `sw.js`（含 Workbox 运行时，约 25–35 KB，gzip 约 8–10 KB）、约 1 KB 的 manifest 与补的图标；主 JS 基本零增量。
- 用户浏览器的 Cache Storage 会额外存一份整站静态资源，与 HTTP 缓存并存，量级几 MB。
- 新版本只在下次冷启动生效：长时间不关闭页面就停留在旧版本。这是为避免打断绘制与旧页/新缓存错配付出的代价。
- `prompt` 模式仍会注入等待态消息处理器；校验据此区分「允许的 skipWaiting」与自动接管，适配 Workbox 7.4.1 的 AMD 风格运行时引用。

## 被否的方案

| 方案 | 否决原因 |
| --- | --- |
| 只做 manifest（可安装但不离线） | 安装形态与离线壳由同一插件一并生成，不额外增加依赖；只做安装少了离线启动这一半价值 |
| 自研最小 service worker | 预缓存清单生成、导航回退、版本清理、多标签页与测试都得自己实现；生态成熟的 Workbox 成本更低 |
| 包装分发（TWA / Capacitor / Tauri / Electron） | 不是 PWA，引入另一套构建与分发链路；只有需要应用商店或更深系统集成时才考虑 |
| 自动接管或热更新（skipWaiting / clientsClaim / 自动刷新） | 可能打断正在绘制的内容，造成旧页与旧缓存错配、旧脚本配到新 schema |
| 更新确认弹窗 / 应用内更新提示 | 不做热更新就不需要确认；引入 workbox-window 与额外交互面没有收益 |
| 文件关联、应用内安装引导 | 见「不做的系统集成」 |
| 为 dev 出口的 Cloudflare Access 调整门禁或图标 | Access 干扰的是预览环境的离线壳与主屏图标，生产 GitHub Pages 无门禁；真机验证改用临时隧道 |
