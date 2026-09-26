[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：三上下文增量绘制

## 状态
已被 [完整 Layer 输入与 Layer 级 full-rebuild](full-layer-rebuild.md) 取代 (Superseded)。

## 当时的决定
当前笔画必须与已提交 history 分开，以支持取消而不污染历史。为避免每次输入都光栅化整笔 AABB，当时除 history 与完整 active stroke 上下文外，另以 segment 上下文记录新增路径的 dirty AABB；在该局部范围内评估完整 active stroke SDF，覆盖增量尾端留下的 AA 端帽。

## 当时的取舍
局部光栅化降低了绘制中的 fragment 工作量，但需要第三上下文及逐帧 reseed，且局部覆盖与 history/drawing 分次写入不能保证依赖完整 Layer 内容或时间变化的材质正确。因此后续改用完整 Layer 输入与 full-rebuild；取消语义仍由 history 和 active stroke 分离保证。
