[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# SDK 开发者诊断的稳定代码与本地化边界

## 范围与状态

这是有意延后的 Debt，不是当前阻塞项。多语言只服务面向最终用户的界面文案与内置展示文本；面向 Shader 作者的诊断可以降低要求，保留英文原文。

当前 SDK 自有诊断中，ABI 卫生警告与文件导入的参数恢复警告已经携带稳定 `code` 与英文原文，由 App 决定是否按 `code` 显示本地化文案。另一类仍是英文原文、没有稳定 `code`：

- `scanShaderParameters()` 产生的元数据解析诊断（元数据块结构、属性与标签、参数声明与默认值/范围/类型、参数数量上限等）；
- `Layer` 产生的 Shader API 版本不兼容与持久缓冲超过设备限额诊断。

它们都通过 `ShaderCompilationDiagnostic { line, column, message }` 传给宿主，App 在 Shader 编辑器回退默认渲染块里原样显示 `message`，只本地化「第 N 行第 M 列」等界面外壳。中文界面下作者读到的是英文消息。

WGSL 编译错误来自浏览器编译器，只有英文原文，不属于要补 `code` 的对象，也不翻译。

## 现状与锚

- 公开类型 `ShaderCompilationDiagnostic` 只有位置与 `message`，没有 `code`：`packages/sdk/src/shader-abi.ts`。
- 元数据解析器通过多处 `report(line, message)` 生成英文消息：`packages/sdk/src/shader-abi.ts` 的 `scanShaderParameters`。
- 版本不兼容与持久缓冲限额消息由 `packages/sdk/src/layer.ts` 构造，同样走 `ShaderCompilationDiagnostic`。
- App 的回退渲染警告块直接渲染这些英文 `message`：`packages/app/src/shader-editor/shader-editor-window.tsx`；界面外壳与行号已本地化。
- 稳定的 ABI 卫生警告 `ShaderDiagnostic { kind, line, code, message }` 与参数恢复警告是已本地化的对照形态。

## 为什么可以延后

- 这些是面向开发者的排错信息，不是最终用户界面文案；`shader-api.md` 以英文为规范，作者需要能直接对应源码里的属性、参数名与类型。
- 翻译它们需要为三十多处解析错误定义稳定 `code` 与结构化参数，并维护一整套 App 中英文 WGSL 术语字典，成本远高于最终用户界面文案。
- 当前行为不会产生错误数据或阻塞发布：失败源码整体回退默认渲染并显示诊断，作者仍能用英文定位问题。

## 如果将来处理

如果以后希望中文界面的 Shader 作者也读到中文解析错误，按既有「稳定 code + 英文原文、App 决定翻译」的形态做，不改变 SDK 不读界面语言的边界：

- 给 SDK 自有的 `ShaderCompilationDiagnostic` 增加可选 `code`（必要时附结构化参数），保留英文 `message` 作为原文、控制台与未知 code 的兜底；WGSL 编译器诊断继续只有 `message`。
- App 按 `code` 显示本地化句子，未知 `code` 与编译器诊断回落英文 `message`；SDK 不接收也不保存界面语言。
- 补解析器与编辑器测试。只扩展 JS 侧诊断形状与措辞，不改变 WGSL 语法、合成结果或参数 schema，不需要为此升 `SHADER_API_VERSION`。

相关决定见 [ADR 0025](../adr/0025-app-localization.md) 的「更新说明与开发者诊断」。
