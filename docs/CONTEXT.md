[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# -1paper

本文是项目术语入口，收录 App 与 SDK 共用的名称。工程标识使用 `n1paper`。

## 术语索引

| 分类 | 术语 | 备注 |
|------|------|------|
| Language | 文稿（Paper）, 文稿持久化（Paper Persistence）, N1Paper SDK, App | App 与 SDK 共用的核心概念 |

## Language

**文稿（Paper）**:
可编辑的完整文档，由文稿级信息和一个或多个图层组成；文稿文件是它的持久化形态，App 中用于列表展示的名称和时间等信息不属于该文件。
_Avoid_: 笔记（Note）

**文稿持久化（Paper Persistence）**:
把文稿写入文稿文件或 App 本地数据库，使内容在会话结束后仍可恢复。它单指写入存储这一侧，不包含工作区信息、当前文稿选择与模板记录，与层持久缓冲的跨帧留存也不是同一概念。

**N1Paper SDK**:
嵌入宿主 canvas 的文稿编辑器 SDK，管理图层、渲染、编辑命令和文稿文件字节。它接收宿主提供的 canvas、WASM 资源地址及归一化笔画样本，不管理宿主 DOM、输入事件或浏览器持久化。

**App**:
-1paper 的应用宿主，管理界面、输入事件、工具选择、文件、浏览器持久化、自动保存与用户反馈。它通过 SDK 编辑文稿，并按显式图层目标执行图层操作。

## More terminology

- [SDK 术语](./terminology/sdk.md)
- [App 术语](./terminology/app.md)
