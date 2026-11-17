[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Implementation Plan

## Goal

把一份层持久缓冲拆成层持久像素缓冲（Layer Persistent Pixel Buffer）和层持久内存缓冲（Layer Persistent Memory Buffer）。ping-pong 收成一个 storage 绑定槽，使两份同时存在时不超过设备请求上限 10。内容是否失效最终由 Shader 判断；在像素缓冲具备这个能力之前，只有内存缓冲先改由 Shader 负责。

按 [ADR 0014](../adr/0014-layer-persistent-pixel-and-memory.md) 实施。不实施该文已否决的「仍是一份缓冲、只按长度区分清除」。

## Progress

- Current: Phase 3 done
- Next: 无

## Relevant Intent / Gate / Constraints

- 最终形态是 [ADR 0014](../adr/0014-layer-persistent-pixel-and-memory.md)。
- 层持久像素缓冲按像素寻址，原地访问，长度永远是画布。它是 storage buffer，不是图层纹理。
- 层持久内存缓冲按 Shader 自己的索引寻址，元素个数不跟画布走。这里的内存不是 CPU 内存，也不是文稿持久化。
- 读和写可以共用一个 storage 绑定。ping-pong 收成一个槽：同一块缓冲的前后两半，只读上一半，只写下一半，帧成功后交换半区，失败不交换。
- 片段阶段已有 8 个 storage 槽不动。设备请求上限维持 `PERSIST_STORAGE_BUFFER_LIMIT = 10`。像素缓冲与内存缓冲各最多再占 1 个槽。
- 新分配的存储必须由宿主写成确定的零。这是分配，不是内容政策。
- 像素缓冲在每个调用能读到上一份累积条件、并且样本计数由 Shader 自己保存之前，历史作废仍由宿主清。不要提前停掉这次清除。
- 现有康奈尔盒子（`canvas`、原地）和落叶笔（固定个数、读其他格子）在 Phase 3 之前不改源码。
- 层持久缓冲的 GPU 内容不进文稿文件。本计划不改文稿格式。

## Current State

Phase 1 已落地：随机访问已是一条绑定、一块两倍长度的缓冲。以下是实施前的快照。

一份层持久缓冲由 `n1_persist_elements` 声明。`canvas` 是画布长度，数字是固定长度。`n1_persist_random_access` 为真时，片段阶段增加两个绑定：当前可写、上一帧只读。为假时只有一个可读写绑定。

已有槽位是 group(0) 的 3 个笔画缓冲和 group(2) 的 5 个空间索引缓冲，常量 `EXISTING_FRAGMENT_STORAGE_BUFFERS = 8`。随机访问层的需求是 10，原地层是 9。重置、失败和推进都在 `Layer` 上对这一份缓冲进行：`_resetPersist` 同时清缓冲并把 `_persistFrame` 归零，`_advancePersist` 在 ping-pong 时翻转 `_persistReadIndex` 并加帧号，`_handlePersistFailure` 只清空原地模式。合成器在历史脏或指针依赖时调用这一次重置。

帧号放在 32 字节的 stage uniform 里，`n1_persist_frame()` 读这一个字段。uniform 末尾有一个尚未使用的字。

仓库里只有两个声明了持久缓冲的 Shader：康奈尔盒子是画布长度原地，落叶笔是 25 个 `vec4f` 且随机访问。落叶笔仍是未提交的实验模板。0014 已改为两份缓冲的决定，尚未实施；代码和 `shader-api.md` 仍按 0010，两种长度在历史作废时一起清掉。

## Technical Direction

分三段，按依赖而不是按发布便利：

1. 先把现有 ping-pong 的两个绑定收成一个。作者可见的读写和清除语义都不变。这一步只腾槽位。
2. 再按现有声明把这一份缓冲分成两种资源，并拆开帧号与重置。数字长度变成内存缓冲，内容变化不再由宿主清。`canvas` 变成像素缓冲，历史作废仍由宿主清。一个 Shader 此时仍然最多声明一份。
3. 最后才允许同一层两份都声明，并停止在历史作废时清除像素缓冲。康奈尔盒子在这一阶段改成把上一份条件写进内存缓冲，权重不再使用层帧号。

不合并已有的 8 个缓冲，也不把设备请求上限抬到 11。

## Phases

### Phase 1

Status: done

Result:
- ping-pong 收成一条 group(3) 可读写 storage 绑定。随机访问只分配一块两倍长度的缓冲；读半区下标放在 stage uniform 末尾原空字（word 7，`persist_half`）。帧成功后翻转半区并加帧号，失败不翻转、不加帧号。原地仍是一块，失败仍整块清除并归零帧号。
- 槽位需求改为 8+1。`PERSIST_STORAGE_BUFFER_LIMIT` 仍是 10。未递增 `SHADER_API_VERSION`，历史作废的清除条件未改。
- 人工看过康奈尔盒子与落叶笔，现有画面正常。两支用户 Shader 都没改。

Purpose:

- 现有 ping-pong 从两个片段 storage 槽收成一个，作者可见行为不变。

Changes:

- `packages/sdk/src/webgpu-renderer.ts`：ping-pong 的 group(3) 布局只留一条可读写 storage 绑定。槽位计算从「随机访问 +2」改为「+1」。`PERSIST_STORAGE_BUFFER_LIMIT` 仍是 10。
- `packages/sdk/src/shader-abi.ts` 与 `shader-abi-prelude.wgsl`：随机访问的生成代码只声明一个 `array`。读加上一半的偏移，写加上另一半的偏移。半区选择放进 stage uniform 末尾现有的空字，不加大 uniform。
- `packages/sdk/src/shader-stage-uniform.ts` 与 `layer.ts`：用这个字代替现在的第二份绑定和 `_persistReadIndex` 交换。缓冲长度按元素个数的两倍分配。帧成功后翻转半区并照旧增加帧号；失败不翻转、不增加。原地模式仍是一块、不翻半区，失败仍整块清除。
- 测试改的是绑定个数和半区交换，不是清除条件。重点在 `shader-abi.test.mjs`、`layer.test.mjs`，以及真 GPU 的 ping-pong 往返与失败用例。

Gate:

- `n1_persist_read`、`n1_persist_write`、`n1_persist_frame` 的作者语义不变。
- 读其他格子仍读到上一帧的值，不读到本帧已经写下的值。
- 失败帧不交换半区、不推进帧号；原地失败仍清空并归零帧号。
- 随机访问层的槽位需求是 9，不再是 10。已有 8 个缓冲的布局不变。
- 不递增 `SHADER_API_VERSION`。历史作废仍按 0010 清除两种长度。

Notes:

- 半区下标占用 uniform 的空字。Phase 2 加大 uniform 时保留这个字段，不要挪作帧号。
- 不改 `shader-api.md` 的清除段落，除非某句写死了「两个绑定」。作者文档只描述上一帧可读、这一帧可写。

### Phase 2

Status: done

Result:
- 现有声明按长度映射：`canvas` 是像素缓冲且必须原地，再写随机访问则诊断拒绝、不生成管线；数字长度是内存缓冲，随机访问仍用前后半区。一份源码仍最多一份缓冲。
- 两份各自持有缓冲、帧号与失败处理。stage uniform 扩到 48 字节：word 6 是像素帧号，word 7 仍是半区下标，word 8 是内存帧号。`n1_persist_frame()` 返回本份声明的那一份。
- 历史脏和指针依赖只清像素缓冲及其帧号。画布尺寸变化只重新分配像素缓冲。声明变化替换整份。原地写失败只清失败的那一份。未递增 Shader API 版本，槽位仍是 8+1。康奈尔盒子与落叶笔源码未改。
- `npm run typecheck --workspace=n1paper` 通过。SDK browser：能力测试与 layer、shader-abi、shader-stage-uniform、persist-gpu、n1paper-full-rebuild、webgpu-renderer 通过；其中 layer 与能力测试在修正 uniform 长度断言后再跑为 95 通过。
- 人工验收通过。视图改变、画布大小改变后，落叶笔的状态不被清除重置。

Purpose:

- 把现有那一份声明映射成两种缓冲，并让内存缓冲不再因内容变化被宿主清除。

Changes:

- 声明映射，仍使用现有元数据，不新增作者声明：
  - `n1_persist_elements` 的长度是 `canvas`：层持久像素缓冲，强制原地。同时写了 `n1_persist_random_access true` 则诊断为不支持，不生成管线。
  - 长度是数字：层持久内存缓冲。`n1_persist_random_access` 仍决定能不能读其他格子；两种都只占一个槽。能读其他格子时用 Phase 1 的前后半区。
- `Layer` 持有独立的像素缓冲状态和内存缓冲状态。各自的 GPU 缓冲、帧号、半区下标和失败处理分开。stage uniform 扩大到能放下两个帧号；`n1_persist_frame()` 返回本 Shader 实际声明的那一份的帧号。
- `layer-compositor.ts`：历史脏和指针依赖只重置像素缓冲及其帧号。内存缓冲的内容和帧号保留。画布尺寸变化只重新分配并清零像素缓冲。声明变化只重新分配发生变化的那一份。原地写失败只重置失败的那一份；内存缓冲的半区模式失败不交换、不推进。
- `shader-api.md` 改成上述作者可观察语义，与 0014 一致。
- 康奈尔盒子和落叶笔源码不改。落叶笔因此在视图或指针变化后仍保留叶子。

Gate:

- 一个 Shader 仍然最多一份持久缓冲。现有两支 Shader 的声明继续有效。
- 视图、前序图像、参数、指针、启用、层序和源码变化且声明不变：像素缓冲被清零并归零帧号；内存缓冲的内容和帧号都保留。
- 画布尺寸变化：只有像素缓冲重新分配并清零。内存缓冲不重分配。
- 元素类型、元素个数或访问模式变化：变化的那一份重新分配并清零，另一份不动。本阶段不会两份同时存在，所以是替换整份声明。
- 槽位仍是 8 加最多 1。不递增 Shader API 版本。
- 文稿文件字节不变。

Notes:

- 不要在这一阶段停止像素缓冲的宿主清除。康奈尔盒子仍用 `n1_persist_frame()` 当样本权重，宿主若先停手，旧样本会继续加权。
- 「不再有原地加固定长度」不解释成禁止内存缓冲原地使用。数字长度加 `random_access false` 仍然是原地的内存缓冲，只占一个槽。被去掉的是画布长度再加 ping-pong。

### Phase 3

Status: done

Result:
- 一份源码可以写两行 `n1_persist_elements`：一行 `canvas`、一行数字。只写一行时含义与 Phase 2 相同。两份同时存在时，读写和帧号分成 `n1_persist_pixel_*` 与 `n1_persist_memory_*`，不再生成 `n1_persist_frame()`。
- `SHADER_API_VERSION` 为 18，`COMPATIBLE_SHADER_API_VERSION` 仍是 16。两份同时声明占 10 个槽，设备请求上限仍是 10。
- 只声明像素缓冲时，历史脏和指针依赖仍清像素缓冲。两份都声明时，这两类变化不再清任何一份，帧号也不归零。新分配、画布尺寸变化、声明变化和原地写失败仍由宿主把失效的那一份写成零。
- 康奈尔盒子同时声明 3 个 `vec4f` 的内存缓冲。左上角一个调用在洞口外返回之前写下一份条件，覆盖视口、视角、反弹、灯光和球，不包括曝光。样本计数放在像素的第四个分量里；条件对不上或计数为 0 时按权重 1 重写。
- SDK typecheck 通过。SDK browser：能力测试、shader-abi、layer、webgpu-renderer、shader-stage-uniform、persist-gpu、brush-material 通过。App browser：能力测试、system-shader-templates、cornell-camera-render、cornell-ball-render 通过。落叶笔源码未改。
- 人工看过康奈尔盒子：平移、缩放、视角、反弹、灯光或球变化后从噪声重新收敛；只改曝光不重开累积；改变画布大小后整幅按第一次采样重算。

Purpose:

- 同一层可以同时拥有两份缓冲，并且像素缓冲的内容失效改由 Shader 判断。

Changes:

- 增加第二份作者声明，使一份源码可以同时要像素缓冲和内存缓冲。已有的单份声明保持 Phase 2 的含义。
- `SHADER_API_VERSION` 递增。`COMPATIBLE_SHADER_API_VERSION` 保持 16，已有源码继续能加载。
- 历史脏和指针依赖不再清除像素缓冲，也不再归零它的帧号。宿主仍然清零的只有新分配：首次创建、像素缓冲因画布尺寸变化重新分配、声明变化、原地写失败。
- 两份同时声明时槽位是 10。`n1_persist_frame()` 只在恰好声明一份时保持原义。两份同时存在时，各自的帧号用各自的读取函数；具体函数名由执行阶段确定，但不得让一个帧号同时代表两份缓冲。
- 康奈尔盒子改为同时声明内存缓冲。上一份累积条件写在内存缓冲里，样本计数写在像素自己的分量里，不再用层帧号当权重。条件对不上或计数为 0 时，本像素按权重 1 重写。
- 写共享条件的只能是一个调用，并且要发生在洞口外提前返回之前。曝光不写入失效条件。

Gate:

- 只声明一份的旧 Shader 行为与 Phase 2 相同。
- 两份同时声明时，内容变化不再由宿主清除任何一份；帧号也不因此归零。
- 画布尺寸变化后像素缓冲是确定的零，内存缓冲仍在。康奈尔盒子据此整幅按权重 1 重算，而不是把零值当成已有大量样本。
- 不把旧像素按左上角拷进新缓冲。
- 设备请求上限仍然是 10。已有 8 个缓冲仍然不动。

Notes:

- 康奈尔盒子的条件记录具体装哪些字段，执行阶段按它的采样输入决定，但必须覆盖会改变样本的视口、视角、反弹、灯光和球，且不能包括只影响显示的曝光。
- 这一阶段才改落叶笔以外的实验 Shader。落叶笔源码仍然不必为了「保留叶子」再改。

## Cross-cutting Changes

- 槽位公式从「8 + (随机访问 ? 2 : 1)」改为「8 + (有像素缓冲 ? 1 : 0) + (有内存缓冲 ? 1 : 0)」。
- 帧号的所有者从「层上的一个计数」变成「每一份缓冲各一个计数」。重置入口不得再一次清掉所有持久状态。
- 作者文档只在行为真的变化时改：Phase 1 不改清除语义，Phase 2 改谁被清除，Phase 3 改双声明和像素缓冲不再由宿主因内容变化而清除。

## Deferred / Out of Scope

- 合并 group(0) 或 group(2) 的 8 个已有 storage 缓冲。
- 把 `maxStorageBuffersPerShaderStage` 的请求上限抬到 11。
- 画布尺寸变化时按左上角拷贝旧像素。
- 把这两个名字写入 `docs/terminology/sdk.md`。当前正式术语仍是一份层持久缓冲。
- 文稿文件持久化、App 输入与模板库交互。Phase 3 以外不改实验 Shader 源码。

## Execution Notes

执行 Agent 必须在完成任何阶段性任务后主动调用 `progress`，将实际结果与下一步原地登记到本 Implementation Plan（`docs/progress/layer-persist-buffers.md`）；进入人工验收前登记 `awaiting-human`，人工验收结束后依据用户反馈再次调用 `progress` 更新状态。每次返回用户前，若有尚未登记的阶段性进展，必须先调用 `progress` 同步。用户也可以手动调用 `/progress`。无实质状态变化时不重复写入。不要求为进度登记中断连续执行或另开 Agent。

运行测试前遵守 `.agents/rules/testing.md`。像素缓冲的宿主清除一直保留到 Phase 3 的 Gate 被满足为止。
