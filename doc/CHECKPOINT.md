[//]: # (SPDX-License-Identifier: MIT)

# Stroke codec 阶段检查点

- [DONE] 移除 `SdStrokeDataParts` 及其分配、释放和固定布局 ABI。
- [DONE] 增加显式 measure、调用方 buffer encode 和 metadata decode 接口。
- [DONE] timeline `pos/end` 只通过 JSON 边界传入/传出；`gesture_pos` 不持久化。
- [DONE] decode 使用临时 `StrokeContext`，校验成功后才替换目标，并重建 AABB。
- [DONE] 原生 codec 测试覆盖 round-trip、erase/undo/redo、容量、布局、时间线、范围、非有限浮点和失败不变性。
- [DONE] WASM smoke 使用实际发布文件和显式 buffer ABI。

下一阶段是 TODO 3 的独立 LAYER JSON/PNTS/STRK 编排；NOTE、未知 CHUNK、checksum 和 CHUNK 版本仍不在本阶段。
