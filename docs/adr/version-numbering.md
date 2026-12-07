[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：App 与 SDK 各有一个版本号，SDK 本地链接交付

## 状态

已采用，已实施于工作区（2026-12-07），尚未随版本发布。

## 决定

**两个对外版本号，各自权威，互不比较。** App 的是 `packages/app/package.json`，SDK 的是 `packages/sdk/package.json`。两个号不需要相等，也不做任何「应等于」的断言：App 可以一直跑在旧 SDK 上，SDK 可以在 App 不动的情况下单独发版。根目录 `package.json` 的 version 没有代码读取，跟着 App 走即可，不参与判断。

**界面同时给出两个号。** 右下角与启动失败页都是 `-1paper app@0.50.0 sdk@0.50.1` 这一种格式，诊断日志里是「应用版本」与「SDK 版本」两行。启动失败页存在的理由正是 bundle 没有跑起来，因此两个号必须在构建期就写进静态 HTML：`index.html` 带两个占位符，构建时分别替换；缺任何一个都报错，而不是把占位符发上线。

**App 用本地链接取 SDK，不经过注册表。** App 对 `n1paper` 的依赖写成 `file:../sdk`，对 `svg-stroke` 写成 `file:../svg-stroke`。版本号与版本范围都不能用：范围一旦与 workspace 里的版本不符，npm 会解析到注册表上的另一份包并装进 `packages/app/node_modules/`，盖住 workspace 链接，App 从此对着已发布的旧 SDK 构建，且没有任何报错。`verify-dist` 检查这两条依赖都必须是 `file:` 路径。

**三个契约号独立于包版本。** Shader API（`SHADER_API_VERSION` 20，兼容下限 20）、文稿容器版本（`0.1`）、IndexedDB schema（`DATABASE_VERSION` 3）各自按接口变更才升，不并进 App 或 SDK 的版本号，也不出现在版本行里。它们的变更规则由各自的 ADR 与读取代码负责。

**升级只动要发的那一处。** 发 npm 包用 `npm version <x> --workspace=n1paper`，只改 App 用 `--workspace=n1paper-app`；`npm version` 会自行提交并打 tag，随后 `npm publish`（`prepublishOnly` 重跑 release 构建）、部署站点。根 `package.json` 的 version 人工跟着 App 同步，不参与任何判断。同一次发布里两个号各自按需 bump，谁都不以对方为前提。

## 原来的做法

原来只有一个承重的版本号：SDK 的 manifest。App 的 manifest 里也有一个 version，但没有代码读取它，构建期从 SDK 派生，界面只印 `-1paper v0.50.0` 一个号；App 对 SDK 的依赖写的是精确版本 `"n1paper": "0.50.0"`。

这是当时有意的简化：项目还在内部快速开发期，App 与 SDK 总是一起改、一起发，两个号必然同进同退，多一个号只多一处要记得改的地方，收益抵不上成本。

SDK 对外发布 npm 包之后，这个前提不成立了：SDK 有了仓库外的使用者，它的发版节奏由接口与缺陷决定，而 App 的节奏由界面与交互决定，两者不再是一件事。随之而来的两个后果也都不必等到出错才看得出来：App 与 SDK 无法独立演进——分开 bump 时界面上没有任何位置能表达「App 落后于 SDK」，只能靠同号假象掩盖；而精确版本在 bump 之后与 workspace 版本失配，npm 会把注册表上的旧包装进 App 的 `node_modules` 覆盖链接，构建用的 SDK 与仓库里的不是同一份，`npm install` 与 `npm version` 都不报错。

原状见 `git show f40a8a6:packages/app/package.json`、`git show f40a8a6:packages/app/scripts/app-version.mjs`、`git show f40a8a6:docs/adr/sdk-app-boundary.md`。

## 后果

SDK 的 JavaScript 产物与 WASM 之间仍然必须同一版本，不一致时 SDK 拒绝启动——那是一条产物内部的自洽检查，与 App/SDK 之间是否同号无关，留在 [SDK 与 App 边界](sdk-app-boundary.md)。

App 的版本号从装饰字段变成承重字段：它进入 bundle，也进入构建期盖章，因此 App 单独发版不再需要先动 SDK。代价是每个显示版本的位置都要同时拿两个来源，构建脚本与失败页各有一套占位符必须同时存在。
