[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 阶段二：有限切层动画播放改造

- Repository：`fqmoon/n1paper`（项目正式名称：-1paper）
- 目标分支：`dev`，实施以分支实际代码为准。
- 状态：待实施，依赖阶段一完成。
- 范围：SDK / Layer 动画需求 / Render Scheduling / 默认 Stroke Shader。
- 前置阶段：[Shader 参数与 API 改造](./shader-parameter-api.md)。

## 目标与前置条件

默认 Stroke Shader 的切层透明度动画只有 0.3 秒，本阶段让它按有限需求播放，在最终稳定帧成功输出后停止无意义的连续调度。

阶段一已提供 Material 的解析配置、同名 Shader API、CPU/GPU 一致的 Runtime Uniform、Warning/Error 分类及命名 ADR。旧 `animation on/off` 参数不兼容，按未知参数 Warning 忽略。本阶段直接使用新参数能力，复用现有 `PaperAnimation` 帧率与播放控制。

## 动画需求的数据来源

使用现有 `LayerManager.stateChangedAtUs`（Layer 激活状态变化的 Unix 微秒时间戳）和 Material 配置：

- `n1_animation_continuous`：持续动画声明。
- `n1_animation_layer_switch_time`：切层动画时长，单位秒。

CPU 将时长转换为微秒，计算：

```text
endTimeUs = stateChangedAtUs + durationUs

activeLayerSwitchDemand =
    stateChangedAtUs > 0 AND durationUs > 0 AND nowUs < endTimeUs
```

计时与 Shader 的 `n1_real_time()` 一致。不要新增时间源，也不要持久化运行时 Transition 状态。

## 全 Layer 需求聚合

每次需要做出动画调度决策时，统一扫描所有 enabled Layer，读取持续动画配置、切层时长、状态变化时间戳和当前真实时间，聚合：

| 结果 | 含义 |
|---|---|
| `continuousDemand` | 至少一个 enabled Layer 声明持续动画 |
| `activeLayerSwitchDemand` | 至少一个 enabled Layer 存在未到期切层动画 |
| `animationDirtyFrom` | 当前具有动态重绘需求的最早 Layer |

正常播放需求是 `continuousDemand OR activeLayerSwitchDemand`。已到期但尚未成功输出稳定状态的 Layer 仍需纳入有效重绘范围，具体衔接见最终帧要求。

扫描不意味着空闲时轮询，不维护独立的未完成 Transition 列表。主要重新计算时机：

- Layer 激活状态变化。
- 实际动画渲染帧。
- Shader 参数或 Material 变化。
- Layer 添加、删除、启用、禁用。
- FPS、Pause、Resume 状态变化。
- 页面可见性变化及必要的渲染生命周期更新。

无动画需求且没有其他变化时，不应继续运行 RAF。谨慎增加状态变量，复用现有 dirty、缓存与提交生命周期，只保留证明最终输出所必需的信息。

## Layer 切换与最终帧

切换 active Layer 时：

1. LayerManager 更新切换前后 Layer 的状态时间戳。
2. 扫描 enabled Layer，重新计算动画需求和重绘范围。
3. 有效 FPS 大于 0 且存在动态需求时启动或维持连续调度。
4. Shader 依据真实时间与声明时长计算过渡进度。
5. 到期后输出最终稳定帧；成功后重新计算需求与范围。
6. 没有剩余动画或最终帧需求时释放连续调度。

重复激活当前 Layer 不重新触发动画。快速切层以最新时间戳为准，不能让旧事件的完成判断清除新事件需求。

时间到期不代表稳定画面已输出。例如 15 FPS 下，最后一次正常采样可能发生在 300ms 之前。因此：

- 对应 Layer 的稳定状态成功输出前，不能使其退出有效动态重绘范围。
- 渲染未完成或失败不能被视为最终帧已成功输出。
- 其他 Layer 的持续动画、有限动画和待输出稳定状态不能被提前停止。
- 多 Layer 的最终帧可以合并，无需逐 Layer 独立提交。
- 允许在现有 FPS 机制的下一次调度机会输出最终帧，无需高精度到期计时器。
- 最终状态输出后不保留无意义的 RAF，并保持稳定前缀缓存正确。

实施时明确现有渲染链路中“成功输出”的判据，以及失败重试、异步完成期间的新切层/Material 更新如何保留需求。

## FPS、暂停与页面可见性

保留现有 API：

```ts
paper.animation.setFrameRate(fps);
paper.animation.pause();
paper.animation.resume();
```

| 状态 | 持续动画 | 切层动画 |
|---|---|---|
| FPS > 0 | 正常播放 | 正常播放 |
| FPS = Infinity | 按显示刷新率调度 | 按显示刷新率调度 |
| FPS = 0 | 不持续播放 | 立即显示稳定状态 |
| Paused | 停止播放 | 立即显示稳定状态 |
| Resumed | 恢复播放 | 不重放已过期事件 |

FPS 为 0 或暂停时，仍需通过必要的渲染请求输出稳定画面，不能仅停止 Source 而遗留中间透明度。默认 Shader 在 `n1_animation_rate() == 0.0` 或 duration 为 0 时直接输出稳定透明度。

有限动画使用真实时间，页面隐藏、恢复和暂停期间经过的时间不能被重新计时。恢复时重新扫描需求；已过期事件直接输出稳定状态，仍未到期事件按已有真实时间进度处理。

## 默认 Stroke Shader 的最终声明

移除第一阶段暂时保留的持续动画声明，最终只保留：

```wgsl
// @n1paper param begin
// n1_animation_layer_switch_time 0.3
// @n1paper param end
```

时长继续通过 `n1_animation_layer_switch_time()` 获取，使用现有 `n1_layer_index()`、`n1_active_layer_index()`、`n1_layer_state_changed_at()`、`n1_real_time()`、`n1_animation_rate()`，保持现有 `smoothstep` 视觉行为。

## 实施顺序与 Change Surface

1. 确认阶段一参数链路，调查当前需求聚合、dirty 范围、稳定前缀缓存及渲染成功判据。
2. 实现全 enabled Layer 的需求扫描，接入切层与相关生命周期变化。
3. 实现到期最终帧保障及成功后的需求释放，处理快速切换与失败场景。
4. 协调 FPS、Pause/Resume、可见性及 Source 生命周期。
5. 移除默认 Shader 的持续动画声明，验证有限播放与静止调度停止。
6. 同步播放语义文档；若实际 ABI 或兼容性决策变化，更新阶段一 ADR。

| 重点检查文件 | 职责 |
|---|---|
| `layer-manager.ts` | 激活状态变化时间戳与重复激活行为 |
| `layer-compositor.ts` | 全 Layer 需求、重绘范围、缓存、最终帧 |
| `n1paper.ts` | 播放状态与渲染需求协调 |
| `render-scheduler.ts` | 现有 FPS 调度和 Source 生命周期 |
| `brush-material.ts`、`layer.ts` | 配置变化及实际 Pipeline 元数据 |
| `stroke.wgsl` | 最终默认声明与稳定状态输出 |

以真实模块职责为准，不要求机械修改全部文件。Layer/Shader 业务语义保留在 SDK 对应模块，不下沉到通用 RenderScheduler。

## 验收条件

- [ ] 每次调度决策正确扫描所有 enabled Layer，无需求时不持续轮询。
- [ ] 持续动画仍正常播放，默认 Stroke Shader 静止时不持续渲染。
- [ ] 切层启动有限动画，重复激活不重触发，快速切层使用最新时间戳。
- [ ] 到期后成功输出稳定帧，再退出动态重绘范围并释放调度。
- [ ] 低 FPS 下不遗留过渡画面；未完成或失败渲染不误判最终帧成功。
- [ ] 不同 Layer 时长、持续动画与有限动画正确共存，最终帧可合并。
- [ ] FPS > 0、Infinity、0 及 Pause/Resume 行为正确。
- [ ] 暂停或 FPS 为 0 时输出稳定状态，恢复不重放已过期事件。
- [ ] 页面隐藏与恢复按真实时间处理，并正确输出稳定状态。
- [ ] Material 更新、Layer 添加/删除/启用/禁用后无遗留调度需求。
- [ ] 稳定前缀缓存与 Shader Fallback 无回归；文件加载遵循阶段一约定，旧参数不恢复持续动画语义。
- [ ] 默认 Shader 只声明切层时长 0.3，CPU/GPU 使用阶段一同一份配置。
- [ ] 播放语义文档与 ADR 和最终实现一致。
- [ ] 在根目录运行 `npm test` 通过；运行 `npm run typecheck --workspace=n1paper-app` 通过。

常规测试由根目录统一调度，不与独立 App/SDK 测试进程并行运行。覆盖实际调度生命周期、最终帧和失败条件，而非仅验证时间比较公式。

## 非目标与完成定义

不实现 Pointer/Hover/Click 等事件动画、通用事件注册系统、关键帧或时间轴；不进行 GPU 稳定性检测或 GPU→CPU 完成反馈；不向 WASM 传递动画配置，不修改 Stroke 数据或 BVH，不增加独立切层 FPS、逐 Layer RAF、额外时间源或持久化 Transition 状态。

完成后，默认 Shader 切层时播放 0.3 秒有限动画，成功输出最终稳定画面，在无其他需求时真正停止连续调度；持续动画仍可通过 `n1_animation_continuous 1` 声明，并与有限动画及现有播放控制共同工作。
