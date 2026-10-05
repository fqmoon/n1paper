[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：基于笔画生命周期与 Timeline 的 Undo/Redo

## 状态

已批准 (Approved)

## 背景

`master` 分支中的笔画只有可变的 `visible` 标志。绘制会追加几何数据，擦除会直接把命中的笔画设为不可见；该模型没有可回退的历史状态。

在调研阶段，曾考虑以下方案：由 JS 保存命令栈、在 C 中维护持久化可见性数组，以及让每条笔画维护可见性事件链。它们都能提供 Undo/Redo，但会引入跨语言命令重放、版本页管理，或每笔画动态事件存储等额外状态与同步路径。

本项目的笔画几何一经提交即不再修改，历史操作只有“创建笔画”和“擦除一组笔画”两类。因此，历史可表示为一个单调递增的操作坐标，而无需为每次操作复制或反转可见性。

## 决定

每个 `StrokeContext` 在 C/WASM 中持有独立的 `Timeline`：

```c
typedef struct Timeline {
    uint32_t pos;          // 当前已提交历史位置
    uint32_t end;          // 可 redo 的末端位置
} Timeline;
```

每条 `Stroke` 不再保存 `visible`，而保存半开生命周期区间 `[created_at, erased_at)`：

```c
typedef struct Stroke {
    uint32_t point_idx;
    uint32_t point_count;
    vec2 aabb[2];
    uint32_t created_at;
    uint32_t erased_at;
} Stroke;
```

`UINT32_MAX` 是“尚未创建”或“尚未擦除”的哨兵值。笔画在当前可见位置 `p` 可见，当且仅当：

```text
created_at <= p && p < erased_at
```

决策边界如下：

1. 每个图层拥有自己的 `StrokeContext` 和 Timeline；Undo/Redo 仅作用于当前活动图层。
2. `StrokeContext_concat` 是绘制提交点：它在清理 redo 分支后，为新笔画设置 `created_at = pos + 1`，再推进 `pos` 与 `end`。
3. 擦除分为预览与提交两个阶段：`erase_mark` 在 `StrokeContext` 内的连续 `uint8_t` flags 中累计命中，不修改正式生命周期字段、`pos`、`end` 或 redo 分支。`erase_flush` 在有效手势正常结束时先清理 redo 分支，再为命中笔画设置 `erased_at = pos + 1`，推进历史一次；`erase_cancel` 只丢弃临时标记。因此一次连续擦除只占用一个 Undo 步骤，取消不产生历史操作。
4. Undo/Redo 只移动 `pos`，随后由 C 重算可见笔画的 AABB。发生新绘制或已生效的擦除提交时，未来区间被清理，从而截断 redo 分支。
5. JS 只负责调用语义化的 WASM API、同步 timeline 位置/AABB/笔画元数据到 GPU、请求渲染及维护按钮和快捷键状态；不得直接修改 timeline 位置或生命周期字段。
6. WGSL 接收 `timeline_pos` uniform，并按同一生命周期谓词过滤笔画。绘制预览和分段上下文中的临时笔画显式标记为始终可见，避免被历史过滤隐藏。

## 决策依据

### 1. 利用不可变的笔画几何

已提交的点和笔画几何只追加、不修改；变化的仅是其在历史坐标中的可见区间。两个 `uint32_t` 加一个共享 timeline 即可表达创建、擦除、撤销、重做及 redo 分支截断，不必保存完整快照或命令反操作。

### 2. 保持操作原子性

将绘制提交收束在 `StrokeContext_concat`、将擦除提交收束在 `erase_flush`，使 C 层拥有“何时形成历史操作”的语义。JS 不需要维护未完成操作、取消恢复或 redo 清理的一致性。

### 3. 擦除过程中保持实时反馈

flags 用于跳过已经命中的笔画，也是本次手势命中状态的唯一来源。CPU/WASM 维护连续 `uint8_t` flags，尾部补零至 4 字节对齐；JS 在新增命中后完整上传 flags 到独立 GPU storage buffer。GPU 将四个字节打包为一个 `u32` 读取，内部 helper 逐字节解包，flags 不作为公开 Shader API。`n1_stroke_erased_at()` 对待擦除笔画返回当前 `pos`，其余返回正式值，因此已有生命周期过滤继续工作，也不会显示 redo 分支中的未来笔画。

擦除采样期间不复制或重新上传正式 Stroke metadata，也不修改正式 AABB；整体绘制边界允许比临时可见内容偏大。取消仅清除并完整上传 flags，恢复画面，同时保留完整 redo 分支；有效提交后才上传正式 metadata、清除 GPU flags 并重算 AABB。不保存 index vector 或派生预览笔画数组，不改变 Stroke 布局或文件格式。

### 4. 让 GPU 承担可见性选择

GPU 端按 `timeline_pos` 与生命周期字段过滤，无需在每次 Undo/Redo 时改写每条笔画的可见状态。由于提交或清理 redo 分支可能改动较早笔画的生命周期字段，JS 在绘制提交和擦除 flush 后从偏移 0 重新上传完整 strokes 元数据数组；点数据保持增量上传。

## 考虑过的替代方案

### JS Command 栈

由 JS 记录每次操作影响的 stroke，并在 Undo/Redo 时翻转可见性。该方案改动小，但历史数据与核心笔画状态分散在两种运行时，且需定义擦除手势聚合、取消、redo 截断及 GPU 同步的一致性规则，未采用。

### C 持久化可见性数组 (PersistentArray)

分页写时复制数组可使版本切换为 O(1)，但须维护版本、页引用计数和数组扩展，并在渲染前将版本可见性同步回 GPU。对于只有两种生命周期事件的笔画模型，这些通用版本管理成本没有带来相应收益，未采用。

### 每笔画可见性事件链

每条笔画保存事件序列，再按 action id 查询可见性。该方案适合一个笔画反复经历多种状态转换的场景，但当前生命周期最多是创建与擦除；事件数组、分配和查询逻辑均属冗余，未采用。

## 后果

* Undo/Redo 为每图层独立历史，绘制一笔和一次有效擦除手势各撤销一次。
* Undo/Redo 的核心状态变更为 O(1)，但每次移动位置都需要重算可见笔画的整体 AABB；这符合当前数据规模与正确性优先级。
* 新操作在 Undo 之后有效提交时，C 会失效化未来分支中的生命周期字段；因此调用方必须完整上传 strokes 元数据，不能只上传新笔画或命中的笔画。擦除采样及取消不清理未来分支。
* Draw 与 Erase 取消均丢弃未提交预览，不发送内容变更事件；pointer cancel、双指切换、输入 reset 和销毁使用同一契约。
* C/WASM 是历史数据和事务边界的唯一所有者；JS/App 保持渲染调度、GPU 同步、快捷键与 UI 状态职责。
* 当前模型不支持把任意多个操作合并为一个历史项，也不适合暴露原始 `timeline.pos` 写接口。若未来需要通用批处理、任意组合操作的事务取消或跨图层联合 Undo，必须先在 C 中引入显式 action/transaction 模型，再扩展公共 API。
