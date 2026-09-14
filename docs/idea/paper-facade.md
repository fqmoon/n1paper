[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 当前不引入 `Paper` facade

## 结论

当前不在 `N1Paper` 下额外增加 `paper: Paper` facade，也不迁移现有 Paper 级 API。`N1Paper` 本身与一份已加载的 Paper 一对一绑定，已经是该 Paper 的唯一公开入口。

调用方继续使用：

```ts
paper.layers.add();
paper.newPaper();
const bytes = paper.exportPaperFile();
await paper.importPaperFile(bytes);
```

不引入只会转发的 `paper.layers`、`paper.resetToEmpty()`、`paper.exportFile()` 或 `paper.importFile()`。

## 当前边界

一个 `N1Paper` 同时拥有并协调：

- 一个 canvas、WebGPU renderer 和 WASM runtime；
- 一组当前图层及其 active layer；
- 笔画输入、视图、渲染和内容变化事件；
- 当前 Paper 的新建、导入和导出。

`newPaper()` 与 `importPaperFile()` 都是替换这唯一图层集合的操作；它们不会在同一个 `N1Paper` 内保留第二份 Paper。因此，额外的 `Paper` 对象既没有独立的数据所有权或生命周期，也不能隔离内部实现，只会增加一层恒等转发。

## `PaperLayer` 不构成反例

`PaperLayer` 和 `PaperLayers` 值得公开，是因为它们在 `N1Paper` 与内部 `Layer` / `LayerManager` 之间建立了真实边界：

- `PaperLayer` 是稳定的公开 Layer handle，不暴露内部运行时 Layer；
- `PaperLayers` 封装集合顺序、active layer 和集合操作；
- 删除图层、创建新 Paper 或导入 Paper 后，旧 `PaperLayer` handle 会失效，调用方不能继续操作已被替换的内部 Layer。

相比之下，当前没有独立于 `N1Paper` 的内部 Paper 对象可供 facade 隔离。

## 多份已保存文件不等于需要 facade

App workspace 可以保存和切换多份 Paper 文件，但切换时只是把选中的文件导入同一个 `N1Paper`。这不表示一个 runtime 同时拥有多份文档，也不要求 `Paper` 成为独立公开对象。

## 重新评估条件

仅当出现明确的新边界时再引入 `Paper`：

- 一个 `N1Paper` 需要同时管理多份彼此独立、可切换或并存的 Paper；或
- Paper 需要脱离 canvas、renderer 和 WASM runtime 独立存活、编辑、序列化，并拥有自己的生命周期。

届时 `Paper` 才可成为拥有图层集合、文档元数据、格式版本和导入导出能力的独立对象；`N1Paper` 则收敛为承载或渲染该对象的 runtime。当前不为这种未出现的模型提前增加 API。
