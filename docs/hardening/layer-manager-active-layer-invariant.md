[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# LayerManager 激活图层不变量加固

## 状态

部分目标已完成，内部契约仍待加固。旧文档提到的公开 `N1Paper.activeLayerId` 已移除，不应重新引入。

当前 [PaperLayers](../../packages/sdk/src/paper-layers.ts) 通过 `paper.layers.active` 返回非 nullable 的 `PaperLayer`。其就绪态约定是文稿恰有一个激活图层；调用方无需把 `null` 当作正常选择状态。

[LayerManager](../../packages/sdk/src/layer-manager.ts) 的内部 `activeId` 仍为 `LayerId | null`，`activeLayer` 也允许 `null`。[N1Paper](../../packages/sdk/src/n1paper.ts) 的 `_getActivePaperLayer()` 与 `_activeRuntimeLayer()` 在 `_assertReady()` 后使用非空断言；导出仍把管理器的 `activeId` 交给文件编码器。因此公开类型收紧不等于内部不变量已由类型或读取守卫完整表达。

## 保留的目标

- 已初始化且未销毁的 LayerManager 必须恰有一个激活 ID，且属于当前集合。
- 内部 nullable 值只表示未初始化或已销毁，不是可用文稿的正常状态。
- 依赖图层集合的读取在无可用图层时应给出稳定的生命周期错误，不能只依赖非空断言。
- 正常导出必须依赖有效的激活 ID；不把内部空状态写成新 PAPER 的可用状态。

## 导入边界

PAPER 对缺失或 `null` 的 `activeLayerId` 保留旧文件兼容读取。`importPaperFile()` 已把文件指定值与当前激活值交给 `LayerManager.fromEntries()`，由管理器验证指定 ID 或回退到候选集合中的有效 ID。这是现有行为，后续内部契约收紧应保留。

文件指定有效 ID 时使用指定值；文件未指定时，当前 ID 若在导入集合中则保留，否则回退首层。候选资源和活动 ID 应在替换旧管理器前完整建立，失败不能改变原文稿。

## 后续加固与验收

- 审查 LayerManager 的读取边界及 N1Paper 的非空断言，明确内部生命周期错误，不新增另一套公开激活 API。
- 验证 `createInitial()`、成功的 `fromEntries()`、删除激活层后，激活 ID 始终属于剩余集合；最后一层不能删除。
- 保留缺失/null 活动 ID 的旧文件回退、有效 ID 导入及导出回归。
- 验证未初始化或已销毁对象的图层访问稳定报错，公开 `paper.layers.active` 继续保持非 nullable。

本次仅更新文档状态，没有修改 SDK 或重新运行测试。
