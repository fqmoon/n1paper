[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Handoff：Render Time 与统一动画调度

## 状态

阶段 1「Scheduler 帧上下文」至阶段 5「动画 tick 的 Layer 选择」均已实施。阶段 5 的 App 集中默认配置为 30 FPS。后续会话应以本文作为已完成的实现记录与验收依据；本任务没有后续待实施阶段。

## 已实施进度

### 阶段 1：Scheduler 帧上下文

`RenderScheduler` 现在向其内部 render callback 传递 RAF timestamp 与 `RenderFrameReason` bitmask：

- `Ordinary = 1`：只有 ordinary request；即使 continuous source 存在，只要 tick 未到 due time，仍为此值；
- `Continuous = 2`：只有 due continuous tick；
- `Ordinary | Continuous = 3`：同一 callback 同时消费 ordinary request 与 due continuous tick。`Mixed` 仅是该组合值的便利别名，不是第三个独立原因。

`N1Paper` 已接收 timestamp 与 reason 并传入 `_renderOnce()`；阶段 5 已据此在纯 continuous tick 选择 dynamic Layer。`RenderFrameReason` 仅是 Scheduler → Paper 的内部类型，未从 SDK package public export 导出。

已修改：

- `packages/sdk/src/render-scheduler.ts`
- `packages/sdk/src/n1paper.ts`
- `packages/sdk/src/render-scheduler.test.mjs`

已验证：

- `npm test -- packages/sdk/src/render-scheduler.test.mjs`：14 tests passed；
- `npm run typecheck --workspace=n1paper`：passed。

### 阶段 2：Render Time 与 Shader API v4

Scene Uniform 已扩展为 16-byte layout：`resolution: vec2f` 位于 offset 0，`time: vec2<u32>` 位于 offset 8。`N1Paper` 在每个实际开始编码的 render frame 中，将 RAF timestamp 转换为 Unix epoch integer microsecond，拆分为 low/high `u32` 后传入 Renderer；被 Scheduler FPS gate 跳过的 RAF 不会调用该路径。

Shader API 已升级为 v4：prelude 公开 vertex / fragment 均可调用的 `n1_time()`；Material schema 仍为 v3，运行时导出与新建 Material 的 `shaderApiVersion` 为 4。SDK package 仅导出 v4 文档，App Shader Editor 使用 v4 帮助。

已修改：

- `packages/sdk/src/n1paper.ts`
- `packages/sdk/src/webgpu-renderer.ts`
- `packages/sdk/src/shader-abi.ts`
- `packages/sdk/src/shader-abi-prelude.wgsl`
- `packages/sdk/src/shader-api-v4.md`
- `packages/sdk/src/paper-file/layer-file.ts`
- `packages/sdk/package.json`
- `packages/sdk/vite.config.js`
- `packages/sdk/scripts/verify-dist.mjs`
- `packages/app/src/shader-editor/shader-editor-window.tsx`

已验证：

- `npm test -- packages/sdk/src/webgpu-renderer.test.mjs packages/sdk/src/layer.test.mjs packages/sdk/src/paper-file/layer-file.test.mjs packages/sdk/src/n1paper.test.mjs packages/sdk/src/brush-material.test.mjs`：163 tests passed；
- `npm run typecheck --workspace=n1paper`：passed。

### 阶段 3：文件头 directive 与 Material 有效状态

已实现连续文件头 `// @n1paper ...` directive 区块的 host 扫描。仅精确的 `animation on` / `animation off` 有效；空行、普通注释、WGSL directive 或代码均停止扫描；重复或非法 animation directive 作为 recoverable candidate failure 提交默认 fallback。

动画 marker 已纳入 BrushMaterial 的 candidate → commit / fallback 事务：pending 时保留旧有效 marker，成功 candidate 与 pipeline 一起提交新 marker，directive 无效或 GPU 编译 fallback 的有效 marker 均为 false。Layer 仅以内部查询向 Paper 提供该状态；导入候选 Layer 不会计入当前 Paper。

已修改：

- `packages/sdk/src/shader-abi.ts`
- `packages/sdk/src/brush-material.ts`
- `packages/sdk/src/layer.ts`
- `packages/sdk/src/n1paper.ts`
- `packages/sdk/src/layer.test.mjs`
- `packages/sdk/src/n1paper.test.mjs`

### 阶段 4：Paper 级唯一 continuous source

已新增 `N1Paper.setAnimationFrameRate(frameRate)`：`0` 关闭、有限正数限制最高 FPS、`Infinity` 映射为 Scheduler 的 `0` display-rate sentinel；非 number、`NaN` 与负数同步抛出 `RangeError`。SDK 默认关闭动画。

Paper 依据当前 manager 的有效 dynamic Layer 汇总维护唯一 continuous source。在 Material 提交或 fallback、Layer 增删、newPaper、导入成功交换、destroy 和 device lost 时同步或释放 source；候选导入不影响当前 Paper，device lost 后不会重建 source。

### 阶段 5：动画 tick 的 Layer 选择与 App 配置

`N1Paper._renderOnce()` 现在仅在 reason 严格等于 `Continuous` 时选择 dynamic Layer：每个 dynamic Layer 强制重绘，static Layer 跳过 `render()`；随后仍 composite 全部 Layer 的 `persistTex`。ordinary 与 mixed frame 保留原有全 Layer 普通渲染路径，Scene Time 仍在每个实际 frame 写入。

App 在创建 `N1Paper` 成功后集中调用 `setAnimationFrameRate(30)`；未增加设置 UI 或持久化配置。

阶段 3 至阶段 5 的最终验证：

- 相关 SDK browser tests：94 tests passed；
- App `app-ui.test.tsx`：21 tests passed；
- `npm run typecheck --workspace=n1paper`：passed；
- `git diff --check`：passed。
- App typecheck 仍受既有 Shader API v3 mock、autosave 类型和 SDK dist WebGPU 类型错误阻塞，未在本任务修改。

## 目标

完成 Render Time、统一动画调度和按 Material 自动识别的 dynamic Layer 刷新：

- Shader API v4 公开当前 render frame 的 Unix epoch microsecond 时间；
- App 为一个 `N1Paper` 配置统一动画 frame rate；
- Shader 通过显式 WGSL marker 请求动画；
- Paper 在存在有效 dynamic Material 时持有唯一的 continuous source；
- 纯动画 tick 仅刷新 dynamic Layer；static Layer 复用既有 `persistTex`，但仍参与最终 composite。

## 已确认的公开语义

### Render Time

- 语义：`u64`、Unix epoch、microsecond；
- WGSL 表示：`vec2<u32>`，`x` 为 low 32 bits，`y` 为 high 32 bits；
- RAF timestamp 仍只属于调度时钟。进入 Paper render frame 后由 Paper 转换：

```ts
Math.round((performance.timeOrigin + rafTimestamp) * 1000)
```

- 不在 Scheduler 中进行 Unix 时间转换；
- `n1_time() -> vec2<u32>` 返回当前实际 render frame 的时间，vertex 与 fragment entry point 均可调用；
- 不增加 seconds、delta time、point age 或 WGSL u64 运算 helper。

### 统一动画帧率

新增：

```ts
N1Paper.setAnimationFrameRate(frameRate: number): void
```

- `0`：关闭动画连续渲染；不影响普通绘制、擦除、视图变化等 render request；
- 有限正数：动画 render 的理论最高 FPS；
- `Infinity`：display-rate；
- `NaN`、负数、非 number（包括 `null`）：同步抛出 `RangeError`；
- 此值是最高速率限制，不保证实际达到该 FPS；RAF、系统负载和后台节流均可能降低实际频率；
- 普通 request 可以绕过动画 FPS gate。

帧率是 Paper 级调度策略，不是 Layer 或 Material 属性。App 在一个集中位置配置为默认 30 FPS；本任务不增加设置 UI 或持久化配置。SDK 默认不启用动画，除非调用方设置大于零的值。

### WGSL 动画声明

Shader source 通过文件头 directive 声明动画：

```wgsl
// @n1paper animation on
```

- directive 是 host 静态扫描的 source metadata，不是 GPU 内的运行时副作用，也不新增 WGSL prelude 函数；
- 仅扫描文件开头连续的 `// @n1paper ...` 行；遇到任意其他行（包括空行、普通注释、WGSL directive 或代码）立即停止；
- `// @n1paper animation on` 请求动画，`// @n1paper animation off` 明确关闭；缺失时默认为 `off`；
- `animation` 值仅接受大小写敏感的 `on` 或 `off`；同一 directive 区块内多次声明 `animation` 为无效配置；
- 无效配置进入 recoverable candidate failure / fallback 路径，最终有效 marker 为 false；
- 即使使用 `n1_time()`，未声明 `animation on` 也不会自动保持 RAF；它只会在其他实际 render frame 中获得新时间；
- 不存在独立的 public `dynamic` 状态或 Layer setter。

动态性是当前有效 Material source 的派生状态。只有 candidate 成功编译并提交为有效 pipeline 后，新的 marker 才生效；pending candidate 保持旧有效 marker，fallback 的有效 marker 为 false。

### 动画 tick 的 Layer 工作集

- Paper 只维护一个 continuous source，不让每个 Layer 持有 source；
- 当且仅当动画帧率大于零且至少一个 Layer 的有效 Material 请求动画时，Paper 持有 source；
- 纯 continuous tick：刷新 dynamic Layer，跳过 static Layer 的 `Layer.render()`，随后 composite 全部 Layer；
- ordinary request 或 ordinary request 与 continuous tick 同帧：按普通渲染变更路径处理，不能因 static 身份跳过必要的更新；
- Layer 删除、newPaper、导入替换、Shader 替换、fallback、Paper destroy 和 device lost 都必须重新汇总或释放唯一 source。

## 现有实现事实

- `RenderScheduler` 已支持普通 request、continuous source、0 代表内部 display-rate、正数 FPS gate、以及 ordinary request 绕过 gate。
- 当前 Scheduler 会取全部 continuous source 的最高 FPS；本方案不再把该机制暴露为每 Layer FPS，而是只由 Paper 使用一个 source。
- `N1Paper` 从 Scheduler 接收 RAF timestamp 与内部 `RenderFrameReason`；纯 continuous tick 已使用它选择 dynamic Layer 渲染路径。
- `WebGPURenderer` 的 Scene Uniform 为 16-byte layout：`resolution: vec2f` 位于 offset 0，`time: vec2<u32>` 位于 offset 8。
- Layer 有 `persistTex`；纯 continuous tick 只重绘有效 dynamic Layer，随后仍 composite 全部 Layer；ordinary 与 mixed frame 重绘全部必要 Layer。
- `BrushMaterial` 的异步 candidate → commit / fallback 事务已包含动画 marker 提交边界。

## 实施计划

### 阶段 1：Scheduler 帧上下文（已完成）

Scheduler → Paper 的内部 callback 已传递 RAF timestamp 与非空 `RenderFrameReason` bitmask。它以 `Ordinary` 和 `Continuous` 两个独立 bit 表达普通请求与 due continuous tick；两者同时存在时按位或，不是独立的第三种原因。

此 reason 不是公共 SDK API；阶段 5 已仅在 reason 严格等于 `Continuous` 时跳过 static Layer。

### 阶段 2：Render Time 与 Shader API v4（已完成）

已完成 16-byte Scene Uniform、RAF timestamp 到 Unix epoch microsecond 的转换与 low/high `u32` 写入、`n1_time()` prelude、Shader API v4、v4 文档 export 和 Editor 帮助切换。Material file schema 保持 v3，旧文件仍仅报告 warning 并按当前 v4 best-effort compile；这不构成旧 ABI 兼容承诺。
### 阶段 3：文件头 directive 与 Material 有效状态（已完成）

已按上述事务边界完成 directive 扫描、recoverable fallback、有效 marker 提交和导入候选隔离。

### 阶段 4：Paper 级唯一 continuous source（已完成）

已按“配置帧率 + 当前有效 dynamic Layer 数量”同步唯一 source，并在所有 Layer 集合替换与终止路径释放它。

### 阶段 5：动画 tick 的 Layer 选择（已完成）

已使用阶段 1 的 `RenderFrameReason`：只有严格的纯 continuous frame 跳过 static Layer，ordinary 与 mixed frame 保持普通路径。未实现完整 dirty-reason、per-Layer due time 或 composite cache。

## 验收条件

### Render Time 与 ABI

1. RAF timestamp 可正确转换、拆分并还原为 Unix epoch microsecond。
2. Point time 与 Render Time 具有同一 low/high `u32` 格式和时间单位。
3. Scene Uniform 采用正确的 16-byte layout。
4. `n1_time()` 能由用户 WGSL 编译和读取。
5. 每个实际 render frame 更新 time；FPS-gated RAF 不写 time、不创建 GPU frame。
6. ordinary request 触发的实际 frame 也写当前 Render Time。
7. Shader API、模板、SDK 文档 export、Editor 帮助、文件导出均使用 v4；Material schema 保持 v3。

### 帧率与 marker

8. `0` 不保持动画 RAF；有限正数按现有 Scheduler FPS 规则工作；`Infinity` 为 display-rate。
9. 非 number、NaN、负数被拒绝。
10. ordinary request 绕过动画 FPS gate。
11. 有帧率配置但无 dynamic Material 时，不保持 RAF。
12. 有效 source 包含 marker 时创建唯一 Paper source；最后一个 dynamic Material 消失时释放它。
13. 仅文件开头连续 directive 区块内的精确 `// @n1paper animation on` 触发动画；`off`、缺失、扫描停止后的注释与仅 `n1_time()` 均不触发；重复 `animation` 进入 fallback。
14. fallback source 不触发动画；异步候选未提交前不改变旧 Material 的动画状态。
15. 删除 Layer、newPaper、import 替换、Paper destroy、device lost 后不残留 continuous source 或 RAF。

### Layer 工作集

16. 纯 continuous tick 只调用 dynamic Layer 的 render，static Layer 不调用 render。
17. 纯 continuous tick 仍 composite dynamic 与 static Layer。
18. ordinary 或 mixed frame 中，static Layer 的正常更新不因动画选择逻辑遗漏。

## 明确延期

以下问题已记录在 [`docs/idea/brush-material-render-scope.md`](../idea/brush-material-render-scope.md)，本任务不改变其现有 drawing 架构，也不承诺相关正确性：

- drawing 时 history 与 active drawing 是统一输入还是分次输入；
- dynamic Material 在 active stroke 期间的完整重建语义；
- BrushMaterial 是否支持 Layer-wide background、网格或全局 Stroke 效果；
- time-dependent 的细粒度 dirty reason、per-Layer due time、cache invalidation；
- selective composite cache；
- delta time、point age、timeline、动画参数、速度控制与正式动画模板。

## 相关文件

- `packages/sdk/src/render-scheduler.ts`
- `packages/sdk/src/n1paper.ts`
- `packages/sdk/src/webgpu-renderer.ts`
- `packages/sdk/src/layer.ts`
- `packages/sdk/src/brush-material.ts`
- `packages/sdk/src/shader-abi.ts`
- `packages/sdk/src/shader-abi-prelude.wgsl`
- `packages/sdk/src/shader-api-v4.md`
- `packages/sdk/src/paper-file/layer-file.ts`
- `packages/app/src/shader-editor/shader-editor-window.tsx`
- `packages/app/src/app.tsx`
- `packages/app/src/app-ui.test.tsx`
- `packages/app/src/templates/system-shader-templates.ts`
- `docs/adr/triple-context.md`
- `docs/hardening/render-scheduler-layer-selective-rendering.md`
