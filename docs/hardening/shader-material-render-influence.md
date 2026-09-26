[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader Material 的渲染影响范围

## 当前限制

Layer full-rebuild 会清空整张 `persistTex`，但 stroke draw 的 raster bounds 仍取 history AABB 与 active stroke AABB 的并集。完整笔画输入不代表 Shader 会在整张 Layer 上执行；超出该 bounds 的效果不会生成像素。

因此，依赖笔画范围之外像素的材质效果（例如模糊、外发光或整层背景效果）无法仅凭当前 bounds 正确呈现。当前 Shader API 明确不保证笔画 bounds 之外的材质效果可见；Material 的影响范围尚未定义或实现。

## Hardening 目标

定义并实现材质效果对基础 Stroke bounds 的影响范围，使 Layer 的 raster bounds 能覆盖效果实际需要绘制的区域，同时保留默认材质现有的正确性与合理性能。支持全 Layer 效果时，也需明确其渲染范围语义，不能将清空整张持久纹理误认为已执行全屏绘制。

## 验收条件

- 对超出基础 Stroke AABB 的材质效果，扩展区域能正确写入 Layer 持久纹理；无效果扩展时不产生不必要的范围扩张。
- full-rebuild、绘制中 active stroke、历史重建及缩放场景均遵循一致的渲染范围语义。
- 有测试覆盖效果边界外的像素，并验证不相关区域不会因范围计算产生错误绘制或裁切。
- Shader API 文档明确说明影响范围的表达方式、单位、边界行为及不支持的效果。
