[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Template Library Preview Implementation Plan

使用 1 个 Preview Paper、固定 `GPUCanvasContext`、静态 Tile 快照，Hover 时展示同一个 live canvas。每个模板保存暂停时间，下一次 Hover 从该时间继续。

本文是面向执行 Agent 的实施方案，尚未实现或验证。

## Goal / Gate / Constraints

- Grid 显示真实 shader 输出，使用固定 preview strokes。
- Hover 时播放，离开后停留在暂停画面，再次 Hover 从暂停点继续。
- 一个打开会话只创建一个额外 `N1Paper`。
- Preview Paper 的 canvas、`GPUCanvasContext` 和配置保持不变。
- 播放期间不逐帧取图；截图发生在初次生成和暂停时。
- 沿用 SDK animation scheduler，不增加 Grid 动画轮询。
- `captureImage()` 保留为通用 Paper 截图 API：返回当前 viewport 的最终 composited Paper，保留透明度，尺寸为 canvas backing size，不包含 App UI，也不负责 PNG/JPEG 编码。
- 关闭模板库后销毁 Preview Paper，释放全部 bitmap。
- 预览资源不进入 Paper workspace、autosave 或模板持久化格式。

续播时间和缓存均按打开会话保存；关闭再打开重新初始化，符合既定释放生命周期。同一次打开期间复用未变化的预览，不实现跨关闭缓存。

## Current State

- `packages/sdk/src/n1paper.ts` 将 RAF 时间转换为 epoch microseconds 并传给 compositor，目前不能冻结或恢复 shader 时间；`requestRender()` 只排帧。
- `packages/sdk/src/render-scheduler.ts` 已有 continuous source 和 FPS 限制，可以直接承担 Hover 动画。
- `packages/sdk/src/layer-compositor.ts` 可能跳过无 dirty 的帧，也可能结束未完成合成，目前没有成功帧完成 contract。
- `packages/sdk/src/webgpu-renderer.ts` 从最终累计 texture 复制到固定 canvas。Layer texture 已具备 `COPY_SRC`，canvas 当前没有 `COPY_SRC`。
- `packages/sdk/src/brush-material.ts` 的 shader 修改异步提交，编译失败可启用 fallback 并成功结束，需要显式读取 fallback 状态和 diagnostics。
- `packages/app/src/template-library/template-library.tsx` 的 Tile 是 button，预览区域为空 span；需要增加静态 canvas 和 live canvas 的承载位置。
- 模板目录由 App 管理，UUID 为身份，shader source/API version 为渲染内容；名称变化不影响预览。

## Technical Direction

### 展示结构

```text
Preview Paper：固定 canvas / GPUCanvasContext
    ├─ 初次生成、暂停 → captureImage → bitmap → Tile 的 2D canvas
    └─ Hover 播放     → 同一个 live canvas 显示在目标 Tile 内
```

Preview canvas 由预览 controller 创建并持有，移入不同 DOM 容器时不重建、不重新配置 context。无播放目标时放入隐藏的停放容器。

Tile 的静态 canvas 始终存在。只有对应 shader 的首帧成功后，才显示覆盖其上的 live canvas，避免短暂显示上一模板。

固定 backing size 和宽高比，例如 480×300；Grid、Detail 只调整 CSS 显示尺寸，不随 DOM 尺寸重新 `resize()`。

### 时间与调度分离

SDK 增加可替换的 render time source，默认保持现有真实 epoch 时间；另提供读取最近成功输出帧时间的能力。

建议 contract，名称可在执行时调整：

```typescript
setRenderTimeSource(source: ((actualTimeUs: number) => number) | null): void;
getLastRenderedTime(): number | null;
captureImage(): Promise<ImageBitmap>;
```

- 时间单位继续为 epoch microseconds，WGSL 的 low/high `u32` 编码不变。
- 时间源只影响 shader 时间，不影响 scheduler 的 FPS 判断。
- 最近帧时间只在完整合成并提交成功后更新，不将排帧或 callback 执行视为成功输出。
- 更换时间源应使时间相关输出失效，保证下一次截图能得到指定时间的画面。
- 主 Paper 不设置时间源，行为保持现状。
- 文档说明 `n1_time()` 默认是真实 epoch 时间，也可由 Host 提供虚拟时间；不改变 shader ABI。
- 输入时间的合法范围、时间源抛错及失效处理需在执行时明确，错误不得导致截图 Promise 悬挂。

App 为每个模板保存一个 `pausedTimeUs`，所有模板初始值使用同一个会话 epoch。播放时从这个值按实际经过时间推进，暂停时保存 SDK 最近成功帧时间。

保存实际输出帧的时间，而不是 pointer leave 发生时的时间，保证恢复首帧与暂停快照一致。`setAnimationFrameRate(0)` 只停止持续排帧，不能独自承担冻结 shader 时间的语义。

### 一个串行执行者

所有 shader 切换、截图、播放切换都通过同一个预览 controller，禁止多个 effect 分别操作 Paper。

优先级：

```text
Detail 播放 > 当前 Hover > 待生成静态预览
```

最新目标可以覆盖旧目标；已开始的编译或截图完成后，先检查目标、会话和内容是否仍有效，再决定是否展示。失效 bitmap 立即关闭。

## Phases

### Phase 1：SDK 成功帧、截图和时间控制

Purpose：提供可靠截图与可恢复的 shader 时间，保留现有合成和调度机制。

Changes：

- 修改 `packages/sdk/src/n1paper.ts`、`packages/sdk/src/layer-compositor.ts`、`packages/sdk/src/webgpu-renderer.ts`，补充公开类型与文档。
- compositor 区分无变化、完整合成成功和合成未完成。
- `captureImage()` 登记请求并请求一个成功渲染帧；完成语义留在 SDK 内部，不要求 App 猜 RAF。
- 截图请求帧可以强制合成，普通 `requestRender()` 保持原有 dirty 优化。
- 在对应帧内把最终累计 texture 复制到独立 readback buffer，再异步读取并生成 bitmap。不得等异步恢复后才读取可能已被下一帧覆盖的 texture。
- 处理行对齐、RGBA/BGRA 通道顺序、预乘 alpha 和全透明输出。全部 Layer 禁用时仍返回完整 canvas 尺寸的透明图像，不能直接使用 1×1 base texture。
- 加入时间源及最近成功帧时间，支持固定时间重绘。
- 多个截图请求可以共享一个成功帧，但每次调用返回独立 bitmap；返回 bitmap 由调用方负责 `close()`。
- 调用方先 await shader 提交；截图不代为等待调用方尚未完成的 material 修改，也不承诺冻结调用瞬间的全部 editor 状态。
- destroy、device loss、未初始化、replacement 进行中和合成失败明确 reject；临时资源在所有路径释放。销毁或失效后才完成的 bitmap 立即关闭。

Gate：

- 截图属于请求之后的成功帧，不能返回上一 shader 的图像。
- 后续动画帧不会修改已返回 bitmap。
- 不重新绑定或配置 `GPUCanvasContext`。
- 普通 Paper 的时间与 scheduler 行为保持兼容。
- 截图不改变文档、view、history，也不触发 contentchange。

Notes：

本期采用最终 texture readback 作为确定的实现路线，它只用于低频快照。直接从 canvas 创建 bitmap 的优化可后续测量验证，不把未经验证的快速路径作为正确性前提。不要求 SDK 公开独立的 `requestRenderAndWait()`。

### Phase 2：App 预览会话与静态缓存

Purpose：建立单 Paper 的预览资源所有权和模板级静态缓存。

Changes：

- 在 `packages/app/src/template-library/` 增加预览 controller、固定 strokes fixture 和展示组件。
- 打开时创建固定尺寸 Preview Paper，使用一个 Layer，初始化统一 strokes、颜色和 view；显式设置 backing size，不依赖隐藏 canvas 的 `clientWidth`。
- 不复用带网格背景的 `newPaperOptions()`，避免额外 shader 影响模板结果。
- 每个模板缓存 UUID、内容签名、bitmap、`pausedTimeUs`、状态/diagnostics。
- 内容签名使用 shader source/API version；名称不参与。
- 静态生成时冻结模板时间，await shader 提交，然后 capture。
- 编译失败读取 fallback/diagnostics，展示真实 fallback 图及提示；单个失败不阻断队列。
- 新增模板补生成；内容更新关闭旧 bitmap、重置播放位置并重新生成；rename 保留快照和位置。
- 删除模板释放对应资源。
- 明确以 `open` 结束会话，不依赖 Dialog 过渡卸载。

Gate：

- 不操作主 Paper，不进入 workspace/autosave。
- 每个 bitmap 只有一个资源所有者；Tile 使用 `drawImage()` 展示，不转移缓存 bitmap 所有权。
- 初始化途中关闭、迟到编译和迟到截图均能安全收尾。
- 初始化尚未完成就关闭时，后续创建成功的 Paper 立即销毁。

### Phase 3：Hover 播放与暂停点续播

Purpose：让同一个 live canvas 服务当前交互目标，并按模板保存暂停位置。

Changes：

进入 Hover：

1. 更新期望播放 UUID，暂停静态生成队列。
2. 如正在播放其他模板，先完成其暂停流程。
3. await 目标 shader 提交，设置该模板的冻结时间。
4. 在隐藏状态下完成首帧，确认目标仍有效。
5. 把同一个 Preview canvas 移入目标 Tile，显示 live 输出。
6. 启用推进的时间源，调用 `setAnimationFrameRate(30)`；SDK 根据 shader 动画声明决定是否持续排帧。

离开 Hover：

1. 设置动画帧率为 0。
2. 读取最近成功输出帧时间，保存为模板的暂停位置。
3. 冻结到该时间，调用 `captureImage()`。
4. 用新 bitmap 替换该 Tile 的静态图，关闭旧 bitmap。
5. 隐藏并停放 live canvas，处理最新目标或继续静态生成。

快速 A → B → C：

- 所有操作串行，不并发修改 material。
- A 的暂停快照必须在切换 shader 前取得。
- B 尚未展示就失去 Hover 时，不启动 B 的动画，直接处理最新 C。
- 临时保留原静态快照，不展示其他模板的 live 画面。

UI 接入：

- 修改 `template-library.tsx`、`template-library.module.css`、必要的 types 和 `app.tsx` 配置接入。
- Tile 使用 pointer enter/leave；touch pointer 不触发持续 Hover。
- live canvas 设置 `pointer-events: none`，保留 button 点击和 Hover 行为。
- 点击进入 Detail 时，同一个播放目标继续，不先暂停再从头播放。
- Detail 复用同一个 canvas 和模板播放位置，返回 Grid 时暂停。
- 页面隐藏或窗口失焦时暂停，回到前台不补算离开期间的动画时间。
- 预览错误和应用到主 Paper 目标 Layer 的错误分别展示；保持现有应用、重命名和删除行为。
- DOM host 由 React 管理，外部创建的 Preview canvas 由 controller 管理；容器卸载前后均须安全移出/停放，避免 React 与 controller 争夺节点生命周期。

Gate：

- 同时最多一个 live 模板。
- Hover 播放期间没有逐帧截图或 bitmap 替换。
- 恢复首帧与暂停快照使用同一个 shader 时间。
- Detail、Grid 生成和 Hover 不争用 Preview Paper。
- fallback 模板展示明确状态，不被当作正常动画预览。

### Phase 4：验证和性能测量

Purpose：验证截图、时间、资源生命周期和交互竞争，并测量低频取图的实际影响。

Changes：

SDK 验证：

- A/B 切换截图、多 Layer 最终合成、disabled Layer、透明度及尺寸。
- 连续动画中截图不被后续帧覆盖。
- 时间冻结、恢复、时间源切换及默认实际时间兼容。
- 未完成帧不能成功 resolve；destroy/device loss 收尾无泄漏。
- 并发 capture 返回独立 bitmap，resize 后截图尺寸正确。

App 验证：

- Hover 离开再进入，从保存时间继续。
- A → B → A 各自位置独立。
- 快速 Hover、生成期间 Hover、Hover 转 Detail。
- rename 保留位置，shader 更新重置，删除当前目标安全释放。
- 每次切换前后，canvas 与 context 对象身份不变，没有额外 configure。
- 播放期间 capture 调用次数不随帧数增长。
- Dialog 关闭、初始化迟到、隐藏/失焦和容器卸载时资源安全释放。
- 保留窄屏布局及既有模板操作测试。
- 测量首次预览时间、暂停截图延迟和主 Paper 交互延迟，再决定分辨率调整。

Gate：

执行阶段构建 SDK 后，从根目录运行 `npm test`，再执行现有 build/typecheck 检查；不得同时启动冲突的 browser 测试进程。本计划阶段不执行测试。

## Cross-cutting Changes

- 新 SDK 能力仅涉及截图、render time source 和成功帧时间，不改变 shader ABI 或 Paper 文件格式。
- App 模板目录继续作为模板数据的单一来源，selection 继续由 UUID 派生；预览缓存只保存资源及必要播放状态。
- 不引入模板持久化迁移；播放位置和 bitmap 不写入用户模板 store。
- 文档同步说明 bitmap 所有权、截图帧语义、时间单位及默认兼容行为。

## Deferred / Out of Scope

- 多 Tile 同时播放、Grid 动画轮询。
- context 重绑定、独立 Gallery Renderer、通用 RenderTarget。
- PNG/JPEG 编码、跨关闭缓存和播放位置持久化。
- Shader 源码自动迁移。
- 前帧反馈动画或每模板独立 GPU 历史状态。

当前 previous image 是前一个 Layer 的累计图像，不是前一动画帧的反馈。因此本期续播保存时间即可，不需要保存每模板的历史 GPU 帧状态。

## Execution Notes

- 所有新建或编辑的规定源文件补齐项目要求的 SPDX 头。
- 不创建每模板 Paper，不复用主 Paper 的 material 或 view。
- 不通过重设 canvas 宽高、重新获取 context 或 configure 来实现 live canvas 移动。
- 局部 helper 名称、controller/hook 划分和 API 名称可以在执行时调整；固定 context、帧内截图、时间与 scheduler 分离及单执行者串行所有权不可被局部实现替换破坏。
