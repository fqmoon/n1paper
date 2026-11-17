[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan

## Goal

把层持久缓冲收成两种可选缓冲，每种只有一种访问模式。像素缓冲永远原地，内存缓冲永远 ping-pong。内容是否过期只由 Shader 判断。不再为旧的单份声明保留无前缀函数，也不再为只有像素缓冲的旧写法保留宿主清除。

## Progress

- Current: Phase 1
- Next: 无
- Blocker: 无

## Relevant Intent / Gate / Constraints

- 尚未发布，没有外部旧文稿要迁。Shader API 保持 18。兼容下限也改为 18，不再接受 16 和 17。
- 两份缓冲都是可选项。可以都不要、只要一份，或同时要。
- 像素缓冲按像素原地读写，长度永远是画布。内存缓冲按 Shader 自己的索引寻址，元素个数不跟画布走，永远 ping-pong。
- 允许牺牲原地内存缓冲：永远两倍长，读到的是上一帧，失败留下上一半，不再整表重来。
- 宿主不再因历史作废或指针变化清空任何一份，帧号也不因此归零。
- 不否定两份缓冲，也不改「画布尺寸只重分配像素缓冲」。
- 片段阶段已有的 8 个 storage 槽不动。设备请求上限仍是 10。
- 层持久缓冲的 GPU 内容不进文稿文件。本计划不改文稿分块格式。

## Current State

`n1_persist_elements` 写 `canvas` 得到像素缓冲，写数字得到内存缓冲。一份源码可以写两行，每种长度最多一行。`n1_persist_random_access` 只作用于内存缓冲：缺省原地、一倍长度，失败整表清掉；写 `true` 才是 ping-pong、两倍长度，失败不交换。只有像素缓冲却打开它，源码被拒绝。

只声明一份时，生成无前缀的 `n1_persist_read`、`n1_persist_write`、`n1_persist_frame`，像素缓冲另有 `n1_persist_index`。两份同时声明时才生成 `n1_persist_pixel_*` 与 `n1_persist_memory_*`。

历史作废和指针依赖由合成器调用层上的重置。没有内存缓冲时清像素缓冲并归零帧号；有内存缓冲则两份都不清。新分配、声明变化、像素缓冲因画布尺寸重分配、原地写失败，仍把失效的那一份写成零。

`SHADER_API_VERSION` 是 18，兼容下限是 16。区间内的源码用当前扫描器和当前运行时重编，版本号不再分叉。落叶笔是只有内存缓冲的 ping-pong，调用无前缀函数。康奈尔盒子两份都声明，已经用带前缀的函数，并自己判断样本过期。

原地和 ping-pong 的单缓冲绑定布局现在是同一条 storage 绑定，半区下标在 stage uniform 里。两份同时存在时 binding 3 是像素缓冲，binding 4 是内存缓冲。

## Technical Direction

沿现有声明和绑定往下收，不新起一套声明语法。

- 仍用两行 `n1_persist_elements` 区分像素缓冲和内存缓冲。不另起声明名。访问模式不再有作者开关。
- 声明了哪一份，就只生成那一份的带前缀函数。只声明一份时也不再生成无前缀名字。
- 内存缓冲的分配、半区翻转和失败处理固定走现在的 ping-pong。像素缓冲固定走现在的原地路径。
- 合成器不再因历史或指针调用重置。像素缓冲原地写失败、首次分配、声明变化、画布尺寸变化这些清零留下。
- 单缓冲的两套相同布局收成一套。双缓冲的第二条绑定留下。
- `SHADER_API_VERSION` 保持 18。`COMPATIBLE_SHADER_API_VERSION` 改为 18。16 和 17 只是未发布阶段留下的窗口，不再重编。不为已删除的持久缓冲写法另加迁移诊断。

## Phases

### Phase 1

Status: done
Result:
- 像素缓冲固定原地、一倍长度，只生成 `n1_persist_pixel_*`。内存缓冲固定 ping-pong、两倍长度，只生成 `n1_persist_memory_*`。
- `n1_persist_random_access` 按未知参数拒绝，不分配缓冲。历史和指针变化不再清任何一份。
- Shader API 仍是 18，兼容下限改为 18。落叶笔和康奈尔盒子已去掉访问开关。
- 整库 2093 通过、1 个测试失败；该失败是同一份源码没有重新准备管线。改成换一份声明后，SDK 浏览器能力探查与 `layer.test.mjs` 共 98 个测试通过。
- 人工看过落叶笔和康奈尔盒子，验收通过。

Purpose:

- 一次改完作者契约和运行时。扫描器拒绝旧开关之后，仓库里的两支 Shader 必须同时改，否则模板测试过不了。

Changes:

- `packages/sdk/src/shader-abi.ts` 与 `shader-abi-prelude.wgsl`：去掉 `n1_persist_random_access`。像素缓冲只生成原地的 `n1_persist_pixel_*`。内存缓冲只生成 ping-pong 的 `n1_persist_memory_*`。无前缀的 `n1_persist_read`、`n1_persist_write`、`n1_persist_frame`、`n1_persist_index` 不再生成。`SHADER_API_VERSION` 仍是 18，`COMPATIBLE_SHADER_API_VERSION` 改为 18。已经没有引用的 `persistBufferKind` 删掉。
- `packages/sdk/src/layer.ts`：内存缓冲始终按两倍长度分配，成功提交后翻转半区。失败时不清内存缓冲、不翻转、不推进它的帧号。像素缓冲失败仍清零并归零自己的帧号。删掉「仅有像素缓冲才因内容变化重置」的入口。
- `packages/sdk/src/layer-compositor.ts`：历史脏和指针依赖不再触发持久缓冲重置。
- `packages/sdk/src/webgpu-renderer.ts`：单缓冲只留一套 group(3) 布局；双缓冲布局不动。管线选择不再读取访问开关。
- `packages/sdk/src/shader-api.md`：作者说明改成上述语义。去掉访问开关、无前缀函数，以及「只声明像素缓冲时由宿主清除」。
- `docs/adr/0014-layer-persistent-pixel-and-memory.md`：记上内存缓冲不再区分原地和 ping-pong，宿主也不再因历史或指针清除像素缓冲。这是在撤回该文里的过渡句，不是把旧句当成必须遵守的约束。
- `packages/app/src/shaders/falling-leaves.wgsl`：去掉访问开关，改用 `n1_persist_memory_*`。行为仍是现在的 ping-pong。
- `packages/app/src/shaders/persist-cornell-box.wgsl`：去掉访问开关。带前缀的调用和失效判断不改。
- 公开的 `ShaderParameters` 不再包含访问开关字段。跟随改扫描、层状态、模板元数据和相关测试。文稿里的参数值本来就不存这个开关。

Gate:

- 只写 `canvas`：像素缓冲，原地，一倍长度，只有 `n1_persist_pixel_*`。
- 只写数字：内存缓冲，ping-pong，两倍长度，只有 `n1_persist_memory_*`。读其他格子得到的是上一帧。
- 两行可以同时存在。同一种长度仍不能写两行。
- `n1_persist_random_access` 不再是声明。写了它的源码按未知参数拒绝，不分配缓冲。
- 历史作废和指针变化不清任何一份，帧号不归零。
- 首次分配、某一份声明变化、像素缓冲因画布尺寸重分配、像素缓冲原地写失败，仍把失效的那一份写成零。内存缓冲失败不交换、不推进帧号。
- `SHADER_API_VERSION` 仍是 18，兼容下限改为 18。戳记为 16 或 17 的源码不再重编。设备请求上限仍是 10。文稿分块格式不改。
- 落叶笔在视图变化后仍留下叶子。康奈尔盒子在平移、缩放、视角、反弹、灯光或球变化后从噪声重新收敛；只改曝光不重开累积；改变画布大小后整幅按第一次采样重算。

Notes:

- 函数名沿用已经存在的 `n1_persist_pixel_*` 与 `n1_persist_memory_*`，不为单份声明再起一套。
- 半区下标继续放在现有 stage uniform 里，不加大 uniform。
- 自动化测试通过后，本阶段进入人工看落叶笔和康奈尔盒子，确认后再标完成。

## Cross-cutting Changes

- 作者可见的持久缓冲从「长度决定种类，开关决定内存缓冲的访问模式，声明份数决定函数名」收成「长度决定种类和函数名，访问模式固定」。
- 内容失效的责任从「只有像素缓冲时由宿主清，两份同时存在时由 Shader 判断」收成「一律由 Shader 判断」。
- 版本号保持 18，兼容下限收到 18。16 和 17 的窗口没有已发布的文稿要保护。

## Deferred / Out of Scope

- 把 `SHADER_API_VERSION` 增到 19。
- 把 `n1_persist_elements` 改成新的声明名。
- 画布尺寸变化时按左上角拷贝旧像素。
- 合并已有的 8 个 storage 缓冲，或把设备请求上限抬到 11。
- 把像素缓冲和内存缓冲写入 `docs/terminology/sdk.md`。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/persist-fixed-access.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

运行测试前遵守 `.agents/rules/testing.md`。
