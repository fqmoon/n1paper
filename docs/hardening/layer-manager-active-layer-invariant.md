[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# LayerManager 激活图层不变量加固

## 问题

一个可编辑的文稿至少包含一个图层，因此在文稿处于可用状态时，必须恰有一个激活图层。

当前 `LayerManager` 使用 `LayerId | null` 表示 `activeId`。`null` 同时覆盖了尚未初始化和已销毁两种生命周期状态，并通过 `N1Paper.activeLayerId` 暴露给调用方。这使“可用文稿一定有激活图层”的不变量无法由公开类型表达。

`null` 不是正常文稿状态，也不应成为新 PAPER 文件写入的状态。PAPER 的 `activeLayerId` 缺失或为 `null` 仅用于兼容旧文件；导入时必须解析为一个实际图层 ID。

## 目标

- 已初始化且未销毁的 `LayerManager` 始终拥有一个有效的激活图层 ID。
- 已初始化且未销毁的 `N1Paper.activeLayerId` 始终返回 `LayerId`。
- 未初始化或已销毁对象不能伪装成“没有活动层的可用文稿”；访问依赖图层集合的公开 API 时应得到稳定的生命周期错误。
- 兼容旧 PAPER 文件的回退规则在导入边界完成，不把 `null` 传播为运行时文档状态。

## 建议设计

### 内部生命周期与公开契约分离

内部字段可以保留 nullable 表示资源尚未建立或已经释放：

- 构造完成但尚未 `init()`；
- `destroy()` 完成后。

但公开的就绪态读取 API 不应返回 nullable 值。`activeId` 应在图层集合为空时抛出稳定错误；在集合非空时返回 `LayerId`。相应地，`N1Paper.activeLayerId` 应只在就绪状态返回 `LayerId`。

不要使用虚构 ID、空字符串或“无活动层”作为替代状态。这些值会破坏图层选择、绘制目标、视图恢复和 PAPER 写入的共同不变量。

### 导入边界归一化

PAPER 解码可继续将缺失或 `null` 的 `activeLayerId` 表示为“文件没有指定”。`N1Paper.importPaperFile()` 随后必须在创建新管理器前选择确定的 ID：

1. 文件提供了有效 ID：使用该 ID；
2. 文件未提供：若当前激活 ID 存在于导入图层中，使用它；
3. 否则：使用导入顺序的首层。

候选图层、活动 ID 和运行时 opacity 必须先完整建立，再原子替换旧管理器。任何校验或导入失败均不得改变旧文稿。

## 实施事项

- 收紧 `LayerManager` 的公开读取契约，使就绪态 `activeId` 为非空 ID；为无图层访问定义稳定错误。
- 审查 `N1Paper` 中所有图层相关 getter 与操作，统一其未初始化、已销毁和正常就绪的错误语义。
- 让 `exportPaperFile()` 依赖非空的活动 ID，不再接受“可用文稿但无活动层”的分支。
- 保留 PAPER 文件对缺失/null `activeLayerId` 的兼容读取，但不向完成导入后的运行时状态传播 `null`。
- 更新公开类型、测试替身和文档，避免宿主把 `null` 当作正常选择状态处理。

## 验收测试

- `createInitial()` 和任何成功的 `fromEntries()` 后，`activeId` 总属于 `ids`。
- 删除当前层后，新的 `activeId` 总属于剩余 `ids`；最后一层不能被删除。
- 导入带有效 `activeLayerId` 的文件后，活动 ID 与文件指定值一致。
- 导入旧文件（缺失/null `activeLayerId`）后，活动 ID 按兼容回退规则确定且非空。
- 访问未初始化或已销毁对象的图层读取 API 得到稳定错误，不返回可被误用的 `null`。
- 正常就绪状态下，TypeScript 公共契约不要求调用方为 `activeId` 编写 `null` 分支。
