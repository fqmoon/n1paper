# JS 渲染 Dirty 调度重构

## 背景

当前已修复空擦除触发 GPU 帧的问题：橡皮擦仅在 `Layer` 标记为需重绘时才请求 RAF。

后续应将渲染调度统一为 JS 层职责。输入、视图或 UI 操作可以请求一帧，但只有存在 JS 维护的渲染 dirty 状态时，才创建 GPU command encoder、render pass 并提交命令。

## 职责边界

- C/WASM：维护笔画、擦除、时间线、AABB 等绘画数据；仅报告数据操作结果或提供数据快照。
- JS `Layer`：同步数据到 GPU，并维护图层的渲染 dirty 状态。
- JS `N1Paper` SDK / renderer：决定 RAF 调度、编码 GPU 命令和提交渲染。

C/WASM 不应保存或返回“是否需要渲染”的状态。

## 目标状态

在 JS 中明确区分并消费以下 dirty 原因：

- `viewDirty`：任一图层的 `Viewer` 相比已渲染快照发生平移或缩放。
- `historyDirty`：历史笔画、时间线、擦除结果或 AABB 已同步到 GPU，需要重绘持久纹理。
- `previewDirty`：画笔临时段有新数据，需要实时预览。
- `compositeDirty`：图层透明度、尺寸或其他仅影响最终合成的状态发生变化。

`requestRenderOnce()` 仍负责 RAF 去重；`_renderOnce()` 在没有任何 dirty 原因时直接返回，不调用 `beginFrame`、`Layer.render`、`compositeLayers` 或 `queue.submit()`。

## 实施要点

1. 为 `Layer` 提供可查询的渲染状态，并在笔画历史、擦除、临时笔画、视图和合成状态变化时设置对应 dirty 标记。
2. 在 `_renderOnce()` 先收集所有图层状态；只有存在 dirty 状态时再开始 GPU 帧。
3. 根据 dirty 原因选择最小工作集：仅合成变化时不重绘笔画纹理；仅一个图层历史变化时不重绘无关图层。
4. 在相应 GPU 工作成功编码后清除 dirty 标记。临时笔画段必须在上传并绘制后才清除，避免画笔 move 被错误跳过。
5. 保持第一阶段的橡皮擦门控逻辑；它可作为请求 RAF 前的优化，但正确性不依赖于它。

## 验收与测试

- 所有图层均无 dirty 状态时，断言不创建 encoder、不创建 render pass 且不调用 `queue.submit()`。
- `viewDirty`、`historyDirty`、`previewDirty`、`compositeDirty` 分别验证所需的最小渲染路径。
- 普通画笔连续移动仍能实时显示临时笔迹。
- 空擦除不产生 GPU 帧；命中擦除及手势提交后正确重绘。
- 保持 undo/redo、图层切换、缩放/平移和透明度合成的既有视觉结果。
