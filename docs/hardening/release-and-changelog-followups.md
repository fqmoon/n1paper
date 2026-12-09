[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 发布与更新说明的遗留项

## 范围与状态

更新说明（两份 `CHANGELOG.md` 加 [check-changelog.mjs](../../scripts/check-changelog.mjs)）已经落地并在 CI 里守住了版本对齐，发版路径也已经由 tag 触发。这里记的是同一条线上仍未处理、可延后、彼此独立的三件事，不要求一次处理，也不预设处理顺序。[App 内的版本说明面板](#app-内的版本说明面板已实现)已经落地，留在本文的只有它带出来的缺口。

## 与 tag 约定不符的 v0.50.0

[version-numbering](../adr/version-numbering.md) 定下的形式是 `n1paper@<x>` 与 `n1paper-app@<x>`，带包名，因为两个号独立之后 `v<版本>` 表达不了是哪个包。仓库里仍有一个 `v0.50.0`（指向 `db07482`，2026-12-04），产生于这条约定之前，看不出归属。

不妨碍任何流程：没有任何 workflow 匹配 `v*`，推它不会触发发布或部署。它现在只作为「App 0.50.0 上线」这个时间点的标记存在。

要动它的时候注意三件事。删远端 tag 是可逆的：本地还留着 tag object 时 `git push origin refs/tags/v0.50.0` 能原样推回去，只有本地也删掉并 gc 之后才真的没了。`git tag -fa` 可以让它改指向别的提交，代价是 force push，且原 tag object 的消息不会自动回来。而「补一个 `n1paper-app@0.50.0` 指向同一个提交」这条路走不通：`db07482` 上还没有 [App 的更新记录](../../packages/app/CHANGELOG.md)，`n1paper-app@*` 会触发发布流程并在 changelog 校验那一步失败，只会多一条红 run。所以它现在只有两个选项：留着，或者删掉。

## App 内的版本说明面板（已实现）

[版本说明](../../packages/app/CHANGELOG.md)是应用变更文案的唯一来源，App 内的 [release-notes](../../packages/app/src/release-notes/) 直接读它：`?raw` 把文件打进 bundle，[changelog.ts](../../packages/app/src/release-notes/changelog.ts) 按 `##` / `###` / `- ` 三种行切出最新一版，不引入 markdown 渲染器。门禁因此加了一条 App 专属规则：条目里不得出现行内 Markdown，否则面板会把符号原样显示出来。

现在的入口有两个：版本号与 `n1paper.app.release-notes-version` 不同（或没存过）时，运行时就绪后自动弹出一次；侧栏顶栏的「-1paper」连同它的图标就是应用菜单的触发器，菜单里也有一项「版本说明」，随时可以打开。两条路走同一个面板、同一个 open 状态与同一个写入点，不存在“自动弹过”与“手动看过”两种标记。菜单项当场执行，不等菜单退出，弹窗记录的开场焦点是应用菜单的触发器，关闭后焦点也回到它。面板固定只显示最新一版，历史由底栏外链交给 GitHub。

状态只有一个键：上次面板显示时的版本，写入点是面板打开的那一刻。它同时决定「弹不弹」和元信息里那句「之前用的是 X」，两者由 [previous-version.ts](../../packages/app/src/release-notes/previous-version.ts) 一次读取给出，不新增「已弹过」这类并行标记。

留下的缺口，都还没有做：

- **发布前必须 bump 版本并写本版条目**：面板上线后，存量用户首屏会看到一次当前版本（现为 0.50.1）的说明；这一版若没有自己的条目，展示的就是上一版的文案。
- **面板只认「最新一版」**。跳过若干版本的用户看不到中间版本的变化，只能走外链。若将来要补，代价是引入「上次看过的位置」这一层判断，以及随之而来的折叠或标记。
- **没有「有新版本可用」的检测**。没有 service worker 时，页面只在加载那一刻知道自己是不是新版；要提前告知需另取一个无缓存的小文件比对，与 PWA 的更新协商一起考虑。

## changelog 译文文件

现在两份都是单文件：App 中文、SDK 英文，没有 `CHANGELOG.en.md` 这类译文。检查脚本曾经有过一条「译文只查形状、不比对版本」的分支，后来删掉了——它绕过了词表与版本对齐这两道门禁，等于开了一条能悄悄写错的后门。

延后的原因是目前没有多语言站点的需求；真要做时，译文必须同时查词表语言与版本集合对齐，不能回到只查形状。

## check-changelog 的自动化测试

[check-changelog.mjs](../../scripts/check-changelog.mjs) 由 CI 直接调用，自身没有测试；根 `scripts/` 不被任何 vitest 项目收集（根配置只收三个包的配置）。失败路径靠一次性手验覆盖过：改 manifest 触发「改了没写」、换分组词触发词表错误，各测一次。

延后是因为它只做只读校验，不写任何文件，出错面窄。要补测试时先决定归属：给根 `scripts/` 建一个 vitest 项目，或者把脚本移进某个包内——后者会连带改动 `npm run verify:changelog` 的位置与 CI 里的步骤名。
