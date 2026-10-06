[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 触摸板笔画粗细稳定性待办

## 现象

启用 `pointermove.getCoalescedEvents()` 后，笔记本触摸板绘制的笔画粗细抖动更明显。触摸板移动本身不够平滑、摩擦感较强时尤为明显。

## 当前速度数据流

触摸板通常作为 `pointerType === 'mouse'` 输入。App 将其 pressure 标记为缺失值 `-1`，对应的 pressure 因子为 `1`。App 输入层处理每个样本：

```mermaid
flowchart TD
    A[CanvasInput: timestamp + position + pressure] --> B[Stroke-local short-window velocity estimate]
    B --> C[Brush baseWidth + pressure + estimated speed → radius]
    C --> D[SDK Point: x, y, radius]
```

绘制速度已从 **per-sample instantaneous velocity** 改为 **short-window velocity estimate**。设置页“输入 → 粗细平滑强度”提供 0–100、每 10 一档的带刻度滑杆，默认 20；名称后的圆圈问号支持悬停或点击查看说明，不在设置对话框中常驻说明正文。名称表达用户可感知的粗细效果，底层仍通过速度估计平滑实现，不新增 radius 或 position 滤波。强度不代表时间单位；通过独立函数映射到窗口大小，当前恰好映射到同数值的毫秒数（正强度对应 10–100ms），后续可调整映射而不改变 UI 参数的含义。强度 0 关闭平滑，恢复相邻样本瞬时速度；首点或非正时间差返回 `0`。启用平滑时，按时间而不是固定 point count 保留历史；额外保留窗口起点前紧邻的一个样本，恰好位于 cutoff 的样本则直接作为起点。速度等于这段历史的累计 segment distance / 实际 elapsed，保留边界前驱时实际覆盖时间可能超过 20ms。x/y 已按 viewport width 归一化，输出单位仍是 `viewport-width / second`。曲线路径使用累计路径长度，不使用首尾弦长。

保存的是速度平滑强度，为本地 App 偏好，不进入 Paper 持久化格式。每笔开始时采样并锁定映射后的窗口，下一笔使用新设置（包括启用／关闭）；修改不重建 Pointer 监听器、不打断当前笔画。较高强度目前对应较长窗口，对时间抖动更稳，但笔宽响应更慢；它不能平滑位置，也不能消除历史不足时的异常。

启用平滑时，首点速度为 `0`；非正 timestamp delta 沿用上次有限速度（没有则为 `0`），并只重建估计器的时间基准。非有限 timestamp 清空估计历史并沿用上次有限速度，后续首个有效样本重新以 `0` 播种。stroke end/cancel 及其他退出绘制的路径清空历史，下一笔不继承上一笔估计。

App 将估计速度按原有规则规范化到 `[0, 7]`（NaN、`-Infinity` 和负值变为 `0`，`+Infinity` 和大于 `7` 的值变为 `7`），以 `max(0.3, 1 - normalizedSpeed × 0.1)` 作为速度因子，并与 pressure 因子和 `baseWidth` 相乘得到最终 world-space `radius`。pressure 和半径响应公式不变；输入适配层的 `InputPoint.viewportSpeed` 仍保留逐段接口，但不再决定 drawing radius。

这是针对 **timestamp jitter** 的稳定化，不是 position stabilization。单个极短 interval 不再单独决定有历史覆盖时的估计速度，但窗口只会稀释异常，不保证完全恢复正常速度；起笔或时间基准重建后的历史不足、异常长间隔仍可能造成变化。raw sample 的位置、顺序、timestamp 和数量均不被修改。输入层 timestamp、pressure 和速度不随 Point 持久化，Shader 只能读取已保存的半径。

## 边界

- 展开 coalesced event 时保留全部原始 sample，按原始顺序逐点处理；不能为缓解抖动而丢弃、插值或重排 sample。
- `pointerup` 边界遵循 [pointerup 只结束 Stroke，不补绘制点](../adr/0001-pointerup-stroke-end.md)：不再追加 endpoint。App 输入实现已更新；MOVE 原始 sample 保留约束继续适用。
- SDK 仅接收 `{x, y, radius}`；不在此待办中修改 Point / PNTS v4 / Shader API、WASM API 或双指手势处理。
- App 对速度的规范化与短窗口估计都不是所有 trackpad 笔迹平滑的保证；position jitter 尚未处理，后续 position stabilization 是独立的 App/input 层问题。

## 后续方向

timestamp jitter 的短窗口速度稳定化已落实；其他稳定性问题继续按以下现象独立调查：

- 中心线抖动：位置采样噪声，需要评估路径平滑或滤波。
- 粗细抖动：若短窗口后仍存在，应区分历史不足、持续 timestamp 偏差、位置噪声导致的路径长度变化及压力变化，再评估输入速度／半径响应；不能以丢弃、插值或重排原始 coalesced samples 为代价。
- 仅收笔末端异常：UP 不补点决策已落实；若末端异常仍出现，再调查最后几个 MOVE sample 的速度及压力，不恢复 UP 补点。

当前回归测试还覆盖滑杆的 0–100 范围与每 10 刻度、强度与时间窗口的独立映射、关闭时恢复逐段速度、0／100 在下一笔生效、无效配置回退及本地强度偏好的保存与重载恢复。速度测试覆盖匀速与不同采样率、短／长 timestamp interval、非正时间差及恢复、stroke reset、曲线路径和窗口边界；输入集成覆盖 mouse/trackpad、pen、touch 的普通及 coalesced MOVE，验证 Point 数量、顺序、x/y 与 pressure 语义不变。测试同时保留历史不足的极短首段限制，不把冷启动行为误写成稳定性保证。导入仍仅复用已保存的 Point `radius`，不复算或让 Shader 读取原始速度。
