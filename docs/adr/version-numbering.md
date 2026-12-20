[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：App 与 SDK 各有一个版本号，SDK 本地链接交付

## 状态

已采用，已实施（2026-12-07）。

## 决定

**两个对外版本号，各自权威，互不比较。** App 的是 `packages/app/package.json`，SDK 的是 `packages/sdk/package.json`。两个号不需要相等，也不做任何「应等于」的断言：App 可以一直跑在旧 SDK 上，SDK 可以在 App 不动的情况下单独发版。根目录是 private workspace，不带 version——没有代码读取它，留着只会让人以为它有意义。

**两个号都是包元数据，在构建期注入，各自只有一个来源。** 版本在运行时不是可查状态，而是产物携带的常量：构建读两份 manifest，用 `define` 注入 bundle，右下角与诊断日志读注入值；启动失败页更要早于任何脚本，所以 `index.html` 另带两个占位符，构建时分别替换，缺任何一个都报错。运行时的 `N1Paper.version` 只用于 SDK 自己的 JS 与 WASM 同批构建检查，不再充当任何显示来源。

**元数据通过包解析读，不猜目录布局。** App 读自己的 manifest；SDK 的版本用 `n1paper/package.json` 解析取得，为此 SDK 在 `exports` 里暴露这一条——这是给工具读元数据的标准入口，也让 App 报出的是真正被装进来的那份 SDK。

**App 用本地链接取 SDK，不经过注册表。** App 对 `n1paper` 的依赖写成 `file:../sdk`，对 `svg-stroke` 写成 `file:../svg-stroke`。版本号与版本范围都不能用：范围一旦与 workspace 里的版本不符，npm 会解析到注册表上的另一份包并装进 `packages/app/node_modules/`，盖住 workspace 链接，App 从此对着已发布的旧 SDK 构建，且没有任何报错。`verify-dist` 检查这两条依赖都必须是 `file:` 路径。

**三个契约号独立于包版本。** Shader API（`SHADER_API_VERSION` 21，兼容下限 20）、文稿容器版本（`0.1`）、IndexedDB schema（`DATABASE_VERSION` 3）各自按接口变更才升，不并进 App 或 SDK 的版本号，也不出现在版本行里。它们的变更规则由各自的 ADR 与读取代码负责。

**升级只动要发的那一处，tag 带包名。** 发 npm 包用 `npm version <x> --workspace=n1paper`，只改 App 用 `--workspace=n1paper-app`；workspace 模式下 `npm version` 只改 `package.json` 与 lock，不提交也不打 tag，因此随后手动提交并打 `n1paper@<x>` / `n1paper-app@<x>` 形式的 tag（`v<版本>` 在两个号独立后表达不了是哪个包）。tag 本身就是发布动作：SDK 的 tag 触发 npm 受信发布（`prepublishOnly` 重跑 release 构建），App 的 tag 触发站点构建、部署与 GitHub Release。同一次发布里两个号各自按需 bump，谁都不以对方为前提。约定之前打过的 `v0.50.0`（指向 `db07482`）留在原处，只作为 0.50.0 上线时间点的历史标记，不补包名、不改指向、不删；它不匹配任何发布 workflow，推它不会触发发布或部署。

**产物要能自证版本。** SDK 的 `verify-dist` 断言 `dist` 报告的版本等于 manifest，避免旧的 dist 顶着新版本号发布。

## 原来的做法

原来只有一个承重的版本号：SDK 的 manifest。App 的 manifest 里也有一个 version，但没有代码读取它，构建期从 SDK 派生，界面只印 `-1paper v0.50.0` 一个号；App 对 SDK 的依赖写的是精确版本 `"n1paper": "0.50.0"`。

这是当时有意的简化：项目还在内部快速开发期，App 与 SDK 总是一起改、一起发，两个号必然同进同退，多一个号只多一处要记得改的地方，收益抵不上成本。

SDK 对外发布 npm 包之后，这个前提不成立了：SDK 有了仓库外的使用者，它的发版节奏由接口与缺陷决定，而 App 的节奏由界面与交互决定，两者不再是一件事。随之而来的两个后果也都不必等到出错才看得出来：App 与 SDK 无法独立演进——分开 bump 时界面上没有任何位置能表达「App 落后于 SDK」，只能靠同号假象掩盖；而精确版本在 bump 之后与 workspace 版本失配，npm 会把注册表上的旧包装进 App 的 `node_modules` 覆盖链接，构建用的 SDK 与仓库里的不是同一份，`npm install` 与 `npm version` 都不报错。

原状见 `git show f40a8a6:packages/app/package.json`、`git show f40a8a6:packages/app/scripts/app-version.mjs`、`git show f40a8a6:docs/adr/sdk-app-boundary.md`。

## 后果

SDK 的 JavaScript 产物与 WASM 之间仍然必须同一版本，不一致时 SDK 拒绝启动——那是一条产物内部的自洽检查，与 App/SDK 之间是否同号无关，留在 [SDK 与 App 边界](sdk-app-boundary.md)。

App 的版本号从装饰字段变成承重字段：它进入 bundle，也进入构建期盖章，因此 App 单独发版不再需要先动 SDK。代价是版本行反映的是「这次构建依据的版本」，不是运行时代码自报的版本；两者不一致只可能来自过期的 `dist`，而那由 SDK 自己的产物断言拦住。
