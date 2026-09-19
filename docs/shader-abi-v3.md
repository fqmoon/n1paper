[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader ABI v3 实现说明

本文记录 n1paper 对 Shader API v3 的实现策略。面向 Shader 作者的接口参考见 [Shader API v3](../packages/sdk/src/shader-api-v3.md)。

## Module composition

BrushMaterial 保存用户拥有的 WGSL module。创建 pipeline 时，renderer 保留 module 开头的 WGSL directive（`enable`、`requires`、`diagnostic`），随后注入私有 runtime，再追加用户 module 的其余内容。

renderer 以 `triangle-strip` topology 执行一次 `draw(4, 1)`。topology、vertex count、compute work、texture、Layer 输入、previous-frame 输入与额外 bind group 都不是可配置项。

组合器会将 compiler diagnostic 映射回用户源码行；来自注入 runtime 的 diagnostic 标记为 Shader ABI runtime diagnostic。

## 私有 runtime

公共 API 以外的 declaration、bind group、binding、storage variable、uniform、packing、alignment 与 lifecycle encoding 都是私有实现细节。它们可在任意版本变更，不能作为兼容性依据。

私有 runtime 使用 `n1_internal_*` namespace。WGSL 禁止以两个 `_` 开头的 identifier，因此 `__n1_*` 不能出现在合法 WGSL module 中。WGSL 只有一个 module scope，这不是安全边界：用户可主动依赖私有 declaration 或声明 raw binding，但这些 source 不受支持。runtime 会对用户源码中的 `n1_internal_*`、`__n1_*`、`@group` 与 `@binding` 输出非阻断 warning，且忽略 comment。

## 持久化

使用 v3 API 的 Material 持久化为：

```ts
{ type: 'wgsl', version: 3, shaderApiVersion: 3, shaderSource: string }
```

`version` 是 Material file schema version；旧 schema 会被有意拒绝导入。`shaderApiVersion` 是 shader source 编写时声明的 WGSL API version：导入接受任意正 `u32`，与当前 runtime v3 不一致时作为 warning，并将 source 按 runtime v3 尝试编译。导入后的 runtime Material 和后续导出均声明 v3；若编译失败，则保留 source 并使用默认 pipeline fallback。
