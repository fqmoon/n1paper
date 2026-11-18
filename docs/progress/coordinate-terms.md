[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan

## Goal

把视图与坐标的四个已有术语划严，使文稿坐标、归一化视图坐标、CSS 像素、渲染像素能按画面结果区分开。不新增术语。

## Progress

- Current: 未开始
- Next: Phase 1

## Relevant Intent / Gate / Constraints

Intent:

- 术语表要能挡住「屏幕空间」「view space」「画布空间」这几种混称。
- 归一化视图坐标不是笔画输入专用。位置和长度尚未套用图层视图；文稿平移、缩放不改变它在画面上的位置，也不改变长度占视口宽度的比例。
- CSS 像素是页面显示尺寸的单位，不是另一套坐标空间。渲染像素会随渲染倍率改变页面上的大小。

Gate:

- 只改 `docs/terminology/sdk.md`。
- 不新增条目，不改术语索引。
- 归一化视图坐标的定义不写原点。
- 不改 Shader 参数标签、Shader 指南、代码注释或 ADR。
- `_Avoid_` 只是用词建议，不构成重命名指令。

画面边界：

| | 文稿平移 | 文稿缩放 | 视口变宽 | 渲染倍率变化 |
|---|---|---|---|---|
| 文稿坐标 | 跟着纸走 | 跟着变大 | 已存数值不变 | 已存数值不变 |
| 归一化视图坐标 | 留在画面上 | 占视口宽度的比例不变 | 比例不变，CSS 像素变 | 页面大小不变 |
| CSS 像素 | 留在画面上 | 页面上的像素数不变 | 像素数不变，比例变 | 页面大小不变 |
| 渲染像素 | 留在画面上 | 像素数不变 | 随渲染尺寸 | 页面大小变 |

## Current State

四个定义都在 `docs/terminology/sdk.md` 的「视图与坐标」。归一化视图坐标目前写成「笔画输入使用」。同文件的点、笔画样本、最终半径仍把文稿坐标称作「文稿空间」。`docs/CONTEXT.md` 只链接到该文件，没有重复定义。

彩虹和描边笔的参数都叫「屏幕空间」，含义不同；本次不改这些标签。

## Technical Direction

就地收紧四条定义，并让同文件里的「文稿空间」改称文稿坐标。定义保持一到两句，只写是什么和与相邻空间的边界。

## Phases

### Phase 1

Status: pending

Purpose:

- 让四个坐标术语的定义与上表一致，并去掉同文件里的「文稿空间」别称。

Changes:

- `docs/terminology/sdk.md`
- **归一化视图坐标（Normalized View Coordinates）** 改为：尚未套用图层视图的位置与长度。X 和 Y 都以视口宽度为尺度，Y 轴向上。文稿的平移和缩放不改变它在画面上的位置，也不改变长度占视口宽度的比例。`_Avoid_`: 屏幕空间, view space, 画布空间
- **文稿坐标（World Space）** 改为：保存几何的坐标空间，Y 轴向上。视图平移和缩放只改变它如何显示，不改变已保存的数值。`_Avoid_`: 画布空间, canvas space, 文稿空间
- **CSS 像素（CSS Pixels）** 改为：画布在页面布局中的像素单位，表示页面上的显示尺寸。它不随文稿缩放或渲染倍率变化；视口变宽时，同样的像素数占画面的比例会变。它不是归一化视图坐标。`_Avoid_`: 屏幕空间
- **渲染像素（Render Pixels）** 改为：渲染目标的像素单位，原点在左上角，X 向右、Y 向下。Shader 入口位置和 Pointer 快照使用它。文稿平移和缩放不移动这些像素，但渲染倍率会改变同样像素数在页面上的大小。`_Avoid_`: 屏幕空间
- 点、笔画样本、最终半径三处的「文稿空间」改为「文稿坐标」。不改这三条的其余含义。

Gate:

- 术语索引仍是原来的六个视图与坐标名称。
- 定义中不出现原点、Shader 名称或落叶笔。
- 文件其余条目不动。

Notes:

- 「文稿空间」补进文稿坐标的 `_Avoid_`，因为同文件正在用它指同一空间。这不改变已确认的边界。

## Deferred / Out of Scope

- 彩虹、描边笔参数上的「屏幕空间」标签。
- `packages/sdk/src/shader-api.md`、Viewer 注释、ADR 里已有的像素换算说明。
- 落叶笔改到归一化视图坐标的实现。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

目标文件就是本 Plan：`docs/progress/coordinate-terms.md`。
