[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan: App 默认 HUD 图层与 Hover Pointer

## Goal

在 App 中提供内置 HUD Shader 模板；新建 Paper 使用「网格纸背景、默认笔刷、HUD」三层，HUD 初始位于最上层，默认仍选中第 2 层。HUD 各功能使用独立开关，本轮只实现 Pointer：Hover 时显示统一颜色的发光空心圆环，绘制和离开画布时隐藏。

本文件用于实施与结果登记。用户已授权执行；业务实现与自动验证已完成，实际视觉及硬件体验待用户验收。

## Progress

- Current: Phase 1–3 done；HUD 默认半径 20、颜色 alpha 约 0.7 已实现并验证，最新完整根测试 82 文件 / 1506 项通过；Phase 4 awaiting-human。
- Next: 用户确认圆环大小、颜色/透明度、发光亮度及隐藏时机的实际观感，再登记人工验收结果。
- Validation: `npm test -- --reporter=verbose` 最新完整根测试 82 文件 / 1506 项全部通过，覆盖默认半径 20、alpha 约 0.7、颜色/透明度 GPU 渲染与参数保存恢复；先前 App 类型检查通过。
- Environment: Windows Headless Chrome 155，Intel xe-2lpg 非 fallback adapter；本轮 App / SDK browser session 的强制能力探查通过，真实像素读回符合预期且 validationError 为 null。本轮启动的 browser server（PID 5956）及子进程已清理。

## Relevant Intent / Gate / Constraints

### 已确认的产品要求

- Shader 属于 App，作为内置默认模板提供，名称和职责为 HUD，不是 Pointer 专用模板。
- HUD 的功能各自有独立开关，包括 Pointer 指示；本轮没有其他已定义的 HUD 功能。
- 新建 Paper 共 3 层：原有背景层和笔刷层保留，追加 HUD 为最上层。
- 默认选中第 2 层，即零基索引 `1`，不因追加 HUD 改变。
- Pointer 仅表现 Hover：跟随位置的空心圆环与发光。绘制时隐藏，离开画布消失，恢复 Hover 后重新显示。
- 复用 `tmp/pointer-acceptance.wgsl` 的圆环和柔光视觉，不保留中心十字、实心点、按键附加圆环或诊断面板。
- 所有设备使用统一颜色，不按设备类型配色；HUD 提供 Pointer 颜色参数，同时控制圆环与柔光，默认青色并支持透明度。

### 实施约束

- 沿用现有 Hover 语义。笔侧键可与 Hover 共存，不额外要求所有按钮为零；Touch 不产生 Hover。
- Pointer 是实时输入，不将其位置、设备或 Hover 状态写入文稿、撤销历史或 App 设置。
- HUD 开关属于图层材质参数，复用现有参数面板和文稿保存机制，不增加第二套状态。
- 本次不修改 SDK 公共接口、Shader API 版本、文件格式、数据库 schema 或输入跟踪规则。
- 按项目规则为所有新增或修改的源文件添加或保留 SPDX 与 Copyright 头；代码改动只留在 Git Working Tree，不暂存、不提交。

## Current State

以下为实施前的仓库调查基线；实施结果见 Progress 与各 Phase 的 Result。

- App Shader 位于 `packages/app/src/shaders/`，现有 `grid-paper.wgsl` 通过 `?raw` 导入。
- `packages/app/src/paper-background.ts` 同时导出背景源码与 `newPaperOptions()`；当前描述两层 `[网格纸, 默认笔刷]`，`activeLayerIndex: 1`。
- 空工作区首次启动由 `packages/app/src/app-runtime.ts` 使用上述描述创建 Paper；已保存 Paper 的启动路径直接导入其内容。
- App 新建命令在 `packages/app/src/app.tsx` 中调用 `paper.newPaper(newPaperOptions())`。Workspace 层负责异步创建后的保存和绑定，无需承担图层外观配置。
- `packages/app/src/templates/system-shader-templates.ts` 维护只读内置模板，目前依次为默认笔刷、网格纸；管理器和模板库通过目录自动取得模板。
- `packages/app/src/templates/shader-template.ts` 使用稳定 UUID 标识模板；尾号 `001`、`002` 已用于现有模板，`003` 被草稿校验占位使用，注释明确其不应与系统模板重复。
- Shader 已支持 `bool` 参数及 `control=switch`。现有参数面板根据声明自动生成开关；材质参数变化走已有重绘和文稿变更链路。
- SDK 新建描述接受任意非空图层数组，异步编译后统一采用，并设置指定活动层；无需为第三层扩展 SDK。
- Shader API v14 已提供渲染像素坐标的 `n1_pointer()`、Hover 标志，以及 `n1_animation_pointer bool true` 的重绘依赖声明。
- 当前 Pointer 更新只使依赖图层及其后缀失效；暂停动画或播放帧率为零仍能更新，不建立持续动画源。
- Paper 保存各层源码、材质参数、顺序和活动层；导入按文件恢复，不会自动追加 App 默认图层。Pointer 快照本身不持久化。
- `captureImage()` 复制最后成功提交的完整画面，因此普通 HUD 图层上的可见效果也属于截图内容。
- 已有相关测试包括 `paper-background.test.ts`、`paper-background-render.test.mjs`、系统模板测试，以及 `input/pointer-integration.test.mjs`。后者可参考其 CanvasInput → SDK → GPU 链路，但新测试应使用当前异步 `captureImage()` 接口。

## Impact / Change Map

| 范围 | 直接变化 | 传播与边界 |
| --- | --- | --- |
| App Shader 资源 | 新增 HUD WGSL 和共享源码导出 | 新建图层与模板目录引用同一个源码来源 |
| 内置模板目录 | 新增稳定 UUID 与 HUD 条目 | 模板库和只读保护沿现有目录机制生效 |
| 新 Paper 描述 | 第三层设置 HUD，活动索引保留为 1 | 同时覆盖首次空工作区启动和显式新建 |
| 参数与持久化 | HUD 声明功能开关 | 复用材质参数控件、重绘、保存和导入；不新增格式字段 |
| Pointer 渲染 | 使用已有 Hover 和 Pointer 依赖 | CPU/GPU 输入和后缀缓存机制复用，SDK 无需改动 |
| 截图与模板预览 | 普通图层沿现有路径工作 | 截图可能含 HUD；无 Pointer 输入的预览保留前图层内容 |
| 测试 | 更新两层假设，新增 HUD 行为验证 | App browser session 需按项目规则执行能力探查 |

影响等级：Cross-module。变化沿现有 App 资源、默认图层、模板和材质参数链路传递，不改变状态 ownership、输入生命周期或 SDK contract。

## Technical Direction

### 1. App 内统一 HUD 资源

- 新增 `packages/app/src/shaders/hud.wgsl`，作为正式产品源码，不在运行时导入 `tmp/` 中的 DEBUG 文件。
- 新增轻量模块 `packages/app/src/paper-hud.ts`，使用 `?raw` 导入并导出 HUD 源码；默认 Paper 描述和内置模板目录都引用该导出，避免两份 Shader 字符串。
- 在内置目录第三项追加名称为 `HUD` 的只读模板，并沿用当前 `SHADER_API_VERSION`。
- 新增稳定的 HUD 模板 UUID，选用 `00000000-0000-4000-8000-000000000004`，避开现有两个模板和 `003` 校验占位；原默认笔刷 UUID、默认模板别名及目录前两项顺序不变。

### 2. HUD 功能开关与 Pointer 视觉

本轮采用以下参数声明：

```text
n1_animation_pointer bool true
n1_param_pointer bool true control=switch
n1_param_pointer_radius f32 20 min=8 max=100
n1_param_pointer_color color #1AC7FFB3 control=color_picker
```

- `n1_param_pointer` 是本项 HUD 功能的独立开关，默认开启，让新 Paper 可直接获得 Hover 提示。
- 半径默认值按用户反馈调整为 20，保留 DEBUG Shader 的 8–100 可调范围；名称加 Pointer 前缀，给未来其他 HUD 功能保留清楚的参数归属。
- 暂不新增全局 HUD 设置、功能注册表、虚构的其他功能开关，或隐藏/锁定特殊图层类型。
- 显示条件为 Pointer 开关开启且已有 Hover 标志成立；不使用 `buttons != 0` 或缓存坐标判定可见性，也不以当前活动图层为条件。
- 颜色通过 `n1_param_pointer_color` 统一读取，默认 `#1AC7FFB3`：青色、alpha 约 0.7（8 位 alpha 为 179/255）；圆环与柔光共用颜色及 alpha，不读取设备类型决定颜色。
- 保留 DEBUG 的圆环覆盖公式、环透明度 `0.95`，以及高斯柔光形状与强度 `0.30`；半径按实际渲染像素计算，中心与 Pointer 坐标直接对齐。
- 空心表示不绘制实心圆盘、中心点或十字；柔光沿用 DEBUG 的晕染方式，可以覆盖圆环内侧，不将圆心强制裁成完全无光的区域。
- 基于 `n1_previous_color()` 做预乘 alpha 的 src-over 合成；关闭开关或不在 Hover 时，当前 Pointer 功能原样保留前图层。
- Shader 结构按功能分别计算和合成。本轮只有 Pointer 分支，未来功能拥有各自开关，关闭 Pointer 的分支不能成为阻断后续 HUD 功能的整体提前返回。
- 不声明持续动画，不加入呼吸、拖尾或跨帧状态。

### 3. 新建三层与已有 Paper

- 直接扩展 `paper-background.ts` 的 `newPaperOptions()`，将 HUD 描述追加为第三项，保留原有两项和 `activeLayerIndex: 1`。
- 更新该文件关于新 Paper 结构的注释；不因当前模块名称扩大重构。
- 复用 App 启动和新建入口已有的统一描述，通常无需修改入口代码；执行时核对两个调用点均仍使用它。
- HUD 仅在新建时位于最上层，是可按现有机制操作的普通图层，不新增永久置顶、禁止绘制、禁止移动或删除等规则。
- 已保存、导入、复制的 Paper 继续按文件内容恢复，不补层、不迁移，也不追随内置模板源码自动更新。
- HUD 源码和开关、半径、颜色随图层持久化；模板用于创建或应用源码，不变成文稿对目录项的动态引用。

### 4. 已知行为边界

- `n1_animation_pointer` 是源码级依赖。关闭功能开关后，HUD 输出不含 Pointer，但启用的 HUD 图层仍可能因 Pointer 变化重绘。此次不为此增加 SDK 动态依赖优化。
- HUD 参与普通画面合成，截图沿当前接口复制最终画面；本轮不新增导出排除 HUD 的语义。
- 保留现有系统鼠标光标，不引入 CSS 光标切换。
- 尺寸沿用实际渲染像素，可能随渲染分辨率设置改变其 CSS 视觉尺寸；本轮不新增 CSS 像素/DPR 接口。

## Phases

### Phase 1: 提供 HUD Shader 与内置模板

Status: done

Result:
- 已新增产品 HUD WGSL、共享源码导出及只读模板，参数扫描、目录和只读保护测试通过；默认半径按反馈设为 20，默认颜色为 `#1AC7FFB3`（alpha 约 0.7）。
- 产品 Shader 在真实 GPU 编译无诊断、无 fallback；统一颜色的圆环、柔光、独立开关及颜色/透明度参数的像素验证通过。

Purpose:
- 提供可在模板库使用的正式 HUD Shader，并明确各功能独立开关的组织方式。

Changes:
- 新增 `shaders/hud.wgsl` 与 `paper-hud.ts`，实现统一青色、Hover 专属的圆环与柔光。
- 更新 `templates/shader-template.ts` 和 `templates/system-shader-templates.ts`，登记稳定 UUID 和第三个内置模板。
- 新增 HUD 参数扫描用例，检查默认开启的 Pointer 开关、半径范围、默认青色颜色选择器、Pointer 重绘依赖与无持续动画声明。
- 更新 `templates/system-shader-templates.test.ts` 的目录断言，并在模板管理器现有测试中覆盖 HUD 的可读取与只读保护；不扩写通用模板 UI 机制。

Gate:
- WGSL 参数扫描无诊断，真实 GPU 编译无 fallback。
- 模板与新建描述可以共享同一个 App 源码导出；模板身份稳定、不占用校验占位 UUID。
- 无 DEBUG 面板、中心几何、设备配色或按钮附加效果。

### Phase 2: 接入新 Paper 的三层默认结构

Status: done

Result:
- 新建时追加顶层 HUD 并保持活动索引 1；启动和显式新建复用同一 App 描述。
- 真实 Paper 测试验证三层源码与顺序、HUD 开关/半径/颜色参数保存恢复，以及旧两层文件导入不补层。
- App 启动测试验证首次新建使用三层描述、HUD 源码和默认活动索引 1。

Purpose:
- 在 App 所有使用默认描述的新建路径中安装 HUD，保持原有默认绘制目标。

Changes:
- 更新 `paper-background.ts` 的图层数组和相关注释，追加 HUD，活动索引保持 1。
- 更新 `paper-background.test.ts` 的层数、各层源码和独立描述断言。
- 扩展现有真实 Paper 测试，验证 `N1Paper.create({...newPaperOptions()})` 和 `paper.newPaper(newPaperOptions())` 都产生三层并选中第二层。
- 在同一真实 Paper 测试中修改 HUD 开关、半径和颜色并保存、导入，确认三层顺序、源码、参数及活动层恢复；另外验证导入旧两层 Paper 不补 HUD。
- 核对 `app-runtime.ts` 的空工作区启动和 `app.tsx` 的显式新建均沿用上述描述，不改 Workspace 保存事务。

Gate:
- 新 Paper 从下到上为网格背景、默认笔刷、HUD，默认活动层仍是第二层。
- 保存/导入保留 HUD 参数，旧文件按原样恢复，无格式迁移。
- 无 Pointer 活动时 HUD 不改变下层画面。

### Phase 3: 验证真实 Hover 渲染与输入链路

Status: done

Result:
- 新增 7 项真实 GPU 用例，验证形状与合成、统一设备颜色、颜色/透明度参数、笔侧键 Hover、接触/离开隐藏、开关、半径和 Touch 不显示。
- Hover 生命周期用例直接使用 App 默认三层描述，并保持第 2 层选中；真实 CanvasInput 链路在动画暂停和零帧率下刷新正常。
- 最新完整根测试 82 文件 / 1506 项全部通过，包含颜色参数增量和两端强制 WebGPU 能力探查。
- `npm run typecheck --workspace=n1paper-app` 与 `npm run build --workspace=n1paper-app` 通过；`git diff --check` 通过。构建保留现有 chunk 大小提示，未修改构建配置。
- 最新根测试日志保留于 `tmp/test-runs/app-hud-defaults-root.log`；先前类型检查及 App 构建日志为 `tmp/hud-color-typecheck.log` 与 `tmp/hud-app-build.log`。
- 独立只读检查未发现阻塞性问题；根据检查补充默认三层的真实输入像素覆盖，已通过复验。

Purpose:
- 确认实际产品 Shader 在输入变化时正确显示、隐藏和合成，避免只验证源码文本。

Changes:
- 新增 `packages/app/src/paper-hud-render.test.mjs`，参考现有真实 Paper / CanvasInput 测试方式使用产品 HUD 源码；复用已有测试工具，避免另建输入模拟框架。
- 使用尺寸足够容纳圆环的画布、明确的下层底色和可定位的像素取样，验证圆环、柔光、无中心点/十字，以及前图层被正确保留与合成。
- 在同一坐标分别输入鼠标 Hover 和笔 Hover，验证颜色与几何一致；验证笔侧键与 Hover 共存时仍显示。
- 验证 Hover → 笔尖/鼠标主键按下 → 抬起 Hover → 离开/清理的完整变化，尤其检查旧位置不残留光晕。
- 验证 Touch/无 Hover 不显示；关闭 Pointer 开关后即使 Hover 仍不显示，再开启可恢复。
- 验证颜色参数同时改变圆环与柔光，半透明颜色保留下层、全透明颜色使 Pointer 效果完全消失。
- 至少通过一条真实 CanvasInput → SDK → 产品 Shader → GPU 像素读回路径验证离开消失；在动画暂停或零帧率下验证输入变化仍会刷新。
- 当前 `captureImage()` 返回 Promise，需 await 后读图，并关闭独立 bitmap，清理 Paper、CanvasInput 和测试画布。

Gate:
- 渲染无 validation error、无 fallback；状态变化有真实帧和像素结果证据。
- 绘制和离开后恢复下层画面，不依靠连续动画清除旧效果。
- 根测试按项目规定执行且结果如实记录；环境能力未确认时按规则停止，不能标记本阶段完成。

Validation:
- 执行前完整阅读 `.agents/rules/testing.md`，并检查 `tmp/testing-local.md`；遵守该机器已有 provider 和浏览器连接方式。
- 常规验证运行仓库根目录 `npm test`，App 与 SDK 的每个 browser session 各自必须运行其强制 WebGPU 能力探查，失败或超时即按规则停止并记录。
- 仅在定位本轮具体失败时使用定向测试，不与根测试或同项目其他 runner 并行；不通过安装依赖、改 provider/配置或跳过能力测试追求通过。

### Phase 4: 人工确认产品观感

Status: awaiting-human

Remaining:
- 自动实现与验证已交付；尚未取得用户对圆环大小、发光亮度及真实书写体验的反馈。
- 鼠标/手写笔事件自动模拟已覆盖，真实设备的视觉和接触体验未人工验收。

Purpose:
- 确认默认视觉和新建后的操作体验满足本轮意图。

Checks:
- 新建 Paper 后看到三层且第二层仍被选中，可以直接绘制。
- Hover 时为统一青色的发光空心圆环；在浅色纸面、已有笔迹附近检查清晰度与遮挡程度。
- 按下隐藏、抬起恢复、移出消失；HUD Pointer 开关可独立关闭/恢复显示。
- 验证 Pointer 颜色选择器同时改变圆环和柔光，支持透明度，并在保存/重新打开后恢复。
- 如有支持 Hover 的手写笔，确认与鼠标颜色一致，并检查笔尖接触隐藏；没有相应硬件时明确记录未验收范围。

Gate:
- 用户确认视觉；如需调整圆环半径、颜色或发光强度，限于本轮效果修整并补做必要验证。
- 人工体验未完成不得登记已完成；自动事件模拟不能替代硬件观感验收。

## Deferred / Out of Scope

- 未定义的其他 HUD 功能、通用 HUD 插件/注册架构或预留空控件。
- HUD 永久置顶、特殊图层角色、锁定或绘制拦截。
- 旧 Paper 自动补层或内置模板更新迁移。
- 系统鼠标光标隐藏、笔宽/工具预览、压力或轨迹效果。
- 截图排除 HUD、模板预览注入虚拟 Pointer、关闭功能后的动态重绘依赖优化。
- SDK、WASM、Shader API 文档或版本、数据库与构建/测试基础设施改动。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/app-hud-shader.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

- 后续执行者应先检查 Working Tree，保留其他任务已有修改；本轮改动未暂存或提交。
- `tmp/pointer-acceptance.wgsl` 只是此次设计参考，可能不在版本控制中；核心参数和视觉路线已在本 Plan 记录，正式产品不依赖该文件存在。
- 通用 Shader 参数面板已支持本方案声明，不为 HUD 增加 App React state、全局设置或独立保存字段。
- 测试用于确认本轮语义；若遇到无关旧问题，单独报告，不顺带扩展修改范围。
