[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 发布与更新说明的遗留项

## 范围与状态

更新说明（两份 `CHANGELOG.md` 加 [check-changelog.mjs](../../scripts/check-changelog.mjs)）已经落地并在 CI 里守住了版本对齐，发版路径也已经由 tag 触发。这里记的是同一条线上四件已知、可延后、彼此独立的事，不要求一次处理，也不预设处理顺序。

## 与 tag 约定不符的 v0.50.0

[version-numbering](../adr/version-numbering.md) 定下的形式是 `n1paper@<x>` 与 `n1paper-app@<x>`，带包名，因为两个号独立之后 `v<版本>` 表达不了是哪个包。仓库里仍有一个 `v0.50.0`（指向 `db07482`，2026-12-04），产生于这条约定之前，看不出归属。

不妨碍任何流程：没有任何 workflow 匹配 `v*`，推它不会触发发布或部署。它现在只作为「App 0.50.0 上线」这个时间点的标记存在。

要动它的时候注意三件事。删远端 tag 是可逆的：本地还留着 tag object 时 `git push origin refs/tags/v0.50.0` 能原样推回去，只有本地也删掉并 gc 之后才真的没了。`git tag -fa` 可以让它改指向别的提交，代价是 force push，且原 tag object 的消息不会自动回来。而「补一个 `n1paper-app@0.50.0` 指向同一个提交」这条路走不通：`db07482` 上还没有 [App 的更新记录](../../packages/app/CHANGELOG.md)，`n1paper-app@*` 会触发发布流程并在 changelog 校验那一步失败，只会多一条红 run。所以它现在只有两个选项：留着，或者删掉。

## App 内的「更新内容」面板

[App 的更新记录](../../packages/app/CHANGELOG.md)是应用变更文案的唯一来源，但 App 内没有读取它的入口，用户只能在 GitHub Release 或仓库里看到。

延后的原因是要先回答三个语义问题，其中最后一个会新增状态：空态写什么；只显示当前版本还是显示跨版本差异；是否记住「已读」（涉及持久化，与「谨慎增加状态变量」直接冲突）。在语义定下来之前动手，等于先写一份会被推翻的 UI。

真要动的时候：App 侧没有任何 markdown 渲染依赖，Shader 帮助是把原文用 `?url` 交给浏览器打开，不是应用内渲染。面板只能按 `##` 与 `- ` 极简解析，不能指望现成渲染器。

## changelog 译文文件

现在两份都是单文件：App 中文、SDK 英文，没有 `CHANGELOG.en.md` 这类译文。检查脚本曾经有过一条「译文只查形状、不比对版本」的分支，后来删掉了——它绕过了词表与版本对齐这两道门禁，等于开了一条能悄悄写错的后门。

延后的原因是目前没有多语言站点的需求；真要做时，译文必须同时查词表语言与版本集合对齐，不能回到只查形状。

## check-changelog 的自动化测试

[check-changelog.mjs](../../scripts/check-changelog.mjs) 由 CI 直接调用，自身没有测试；根 `scripts/` 不被任何 vitest 项目收集（根配置只收三个包的配置）。失败路径靠一次性手验覆盖过：改 manifest 触发「改了没写」、换分组词触发词表错误，各测一次。

延后是因为它只做只读校验，不写任何文件，出错面窄。要补测试时先决定归属：给根 `scripts/` 建一个 vitest 项目，或者把脚本移进某个包内——后者会连带改动 `npm run verify:changelog` 的位置与 CI 里的步骤名。
