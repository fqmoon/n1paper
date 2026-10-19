[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App 粗细控件的数值范围与显示精度

## 状态

部分问题已不适用：WidthControl 已复用 NumericControl，以整数格式显示并对超长文本省略。原“长小数不截断而溢出 Toolbar”的实现描述已过时。读取域与用户调整域不一致的问题仍保留，未据此修改 Paper 数据。

## 当前行为

App 从活动 Layer 画笔读取 `baseWidth`，乘以 1000 后作为 UI 值。读取时以 12 位有效数字消除浮点尾差，但不将实际读取值限制为整数或 1～100；用户调整时则取整并限制到 1～100，再换算写回 Paper。

[WidthControl](../../packages/app/src/toolbar/width-control.tsx) 设置 `decimalPlaces={0}`，[NumericControl](../../packages/app/src/components/numeric-control/NumericControl.tsx) 使用格式化值显示，数值文本由 CSS 限制溢出并省略。Toolbar 粗细区域仍固定为 64px；格式化不等于改写底层值，`aria-valuenow` 仍反映实际数值。

例如 `baseWidth = 0.011111` 时底层 UI 值为 `11.111`，文本显示 `11`，按增大写入 `12`，按减小写入 `10`；`baseWidth = 0.15` 时读取值为 `150`，首次调整可能直接变为 `100`。因此首次调整仍可能丢失小数精度或发生明显跳变。

正常通过 `setBrush()` 修改、切换图层或加载文稿时，Toolbar 通过事件订阅同步读取值；主要未决事项是数值契约，并非缺少数据同步。

## 暂缓事项与验收

后续需明确 App 是否要求 Paper 中的画笔粗细始终对应 UI 的 1～100 整数。若规范化，应在明确的数据处理边界执行，覆盖加载文稿、切换图层及外部画笔更新，避免在 UI 渲染过程中隐式改写数据。

规范化会改变实际绘制粗细与后续保存值，例如 `0.011111` 变为 `0.011`、`0.15` 变为 `0.1`，不能视为纯显示修复。

- 明确格式化文本、可访问数值、可调整范围与 Paper 数据之间的契约。
- 验证小数值及范围外值的首次调整符合选定语义，不能仅凭文本为整数就认定数据已归一化。
- 保留长文本省略及固定宽度的回归保护；若修改数据，验证显示、实际绘制和保存值一致，且无重复写入或事件循环。
