[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# SDK 页面可见性的归属与宿主接口方向

## 状态与当前问题

已确认的现状，暂不修改。2026-12-22 讨论后确认：SDK 自己在画布所在 document 上监听 `visibilitychange` 并读取隐藏状态，当前不算设计错误，不改成宿主调用接口；是否切换留给后续需要时评估。

记录本条的起因是复查 SDK 对 DOM 的依赖时，隐藏状态被直接读在多处判断里，看起来像宿主该提供的策略。核对后它更接近浏览器环境事实，且已被写成 Shader 可观察语义，因此先保留现状，仅记录接口化的约束与风险。

## 当前实现

- SDK 运行时注册的 DOM 事件监听只有一处：构造函数取 `canvas.ownerDocument`（为空时退回全局 `document`），挂 `visibilitychange`，销毁时移除；`packages/sdk/src/n1paper.ts` 中不监听指针、滚轮、键盘、尺寸变化，这些都由宿主处理后调用 SDK 方法。
- 隐藏状态直接读取在五处判断中：动画可播放性、连续渲染源停止原因、动画日志字段、渲染失败重试分类、待提交稳定帧的请求条件。全部走 `document.hidden`，不缓存成 SDK 字段。
- 隐藏时实际生效的行为：停掉持续渲染源、冻结动画时间、不主动请求待提交的稳定帧；普通 `requestRender()`、Pointer 触发重绘仍会提交，真实时间与切层过渡不冻结，显式 `animation.pause()` 是独立状态，隐藏/可见往返不会撤销它。
- 对外文档（`packages/sdk/docs/shader-api.md` 及中文版）已声明：动画暂停、帧率为 0、页面不可见或文稿无法渲染时动画时间停止推进，恢复后从冻结位置继续，不补算。这条是对 Shader 作者的保证，当前由 SDK 自己兜底。
- 其余浏览器依赖不是 `document`，但同属宿主环境假设：`window.isSecureContext`、`navigator.gpu`、canvas 的 `getContext` / 尺寸属性、`requestAnimationFrame`、`performance.now()`、`createImageBitmap` 与 `console`。
- App 侧创建点两处：`packages/app/src/app-runtime.ts` 的主文稿一次创建；`packages/app/src/template-library/preview-controller.ts` 在悬停切换时反复创建与销毁，且自己已挂可见性监听并合并失焦判断（`suspended = hidden || !hasFocus`），用显式暂停实现。App 目前没有为可见性向 SDK 转发任何调用。

## 判断依据

- 保留现状的理由：SDK 已经要求宿主传入 canvas，读取它所在 document 属于同一层依赖；可见性是浏览器事实而非 App 策略；SDK 是唯一同时掌握持续渲染源与动画时钟锚点的一方，自动观察不会出现宿主漏报或通知时机交错；改成接口会把一条已有的对外语义变成宿主责任，第三方嵌入方漏接时不报错，只在切回后表现为动画时间跳掉隐藏时长。
- 宿主已有的额外策略出口：失焦、面板收起、节能等需求可直接调用显式暂停或设置帧率，不需要 SDK 知道这些概念；模板预览控制器就是这么做的。
- 当前遗留的口径问题：`N1Paper` 类注释写“DOM-independent”已不准确；边界 ADR（`docs/adr/sdk-app-boundary.md`）只写 SDK 接收 canvas 与样本，未提及观察页面可见性；`ownerDocument` 为空时退回全局 `document` 的分支对真实 canvas 不会走到，属多余写法；隐藏条件在五处重复读取，语义分散但单线程下不会不一致，不建议为此增加缓存字段（会多一份可能过期的状态，也违背单一数据来源）。

## 若改为宿主接口需满足的约束（均未选择，仅为备选方向）

接口形状：

- 做成报告当前状态的 setter（传入“当前是否隐藏”的布尔值），不做“变隐藏/变可见”两个边缘事件。页面可能在文稿创建时就已隐藏（模板预览在隐藏页面里创建画布，启动也可能在后台标签），只靠边缘事件会漏初始态；重复或乱序调用应无副作用。
- 初始状态随创建参数传入或保证创建后立刻调用，避免“SDK 默认可见、宿主尚未报告”的窗口里持续源短暂启动并锚定动画时钟。
- 命名要对应它真正控制的范围（连续渲染源、动画时钟、待提交稳定帧），不要叫成暂停或挂起渲染；也不能与显式 `animation.pause()` 混为同一入口。若语义放宽成宿主挂起并包含失焦，会顺带改变主画布当前只在隐藏时冻结的行为，需单独决定。
- 方法不得带常规修改类的前置断言（活动笔画中、异步替换进行中、销毁之后都可能被调用），销毁后应安全无操作或由宿主保证同步解绑；替换进行中仍要能完成冻结与恢复。
- 调用必须走与现在监听回调相同的内部路径：冻结动画时间、释放或重建持续渲染源、恢复可见时请求待提交稳定帧，不能只改一个标志位；显式暂停必须在隐藏/可见往返后保持。

宿主接线与风险：

- 漏报是唯一失效模式且无报错：SDK 认为可见时，切回后动画时钟按新的帧时间戳重锚，跳过隐藏时长。多文档时 `ownerDocument` 现在自动跟随画布所在文档，改接口后宿主须绑定正确 document，画布被移到其他文档还需重新绑定。
- App 的转发要集中或逐点覆盖两个创建点，并与销毁成对；不能假设与自动保存页面生命周期（按文稿会话装配）同一套生命周期。App 已有 `visibilitychange` 监听，但语义与装配时机不同，可共用接线思路。
- 这是公开 SDK 行为变更：Shader 文档里“页面不可见时动画时间停止推进”的措辞要改为宿主报告口径，SDK README 补充宿主需转发可见性，边界 ADR 与版本说明同步更新。若只服务 App 而移除自动行为，第三方嵌入方成为默认漏报方。
- 日志与诊断里的隐藏原因字符串与字段（连续源停止原因、动画日志字段、渲染失败重试分类）是否随接口改名要一并确定，避免诊断口径不一致。

## 验证方向

- 若实施接口化：替换 `packages/sdk/src/n1paper-full-rebuild.test.mjs` 与 `packages/sdk/src/layer-switch-animation.test.mjs` 中对 `document.hidden` 打桩和派发事件的用例，改为直接调用；补断言覆盖销毁后调用安全、替换进行中调用安全、显式暂停不被隐藏/可见往返撤销；移除“销毁时移除监听”的断言。
- App 侧新增转发测试：可见性事件能到达当前主文稿；模板预览反复创建/销毁的文稿能收到且销毁后不再调用。
- 保持现有两个测试对冻结与续播语义的断言：隐藏期间动画时间不推进、恢复后不补算、普通渲染仍可用。
- 无论是否接口化，改动时都要核对 `docs/hardening/app-ios-unload-unsaved-loss.md` 里 App 自己的 `visibilitychange` 离开保存保护未被削弱。

相关实现：`packages/sdk/src/n1paper.ts` 构造函数、`_canPlayAnimation()`、`_visibilityChanged`、`_syncContinuousRenderSource()`、`_requestPendingStableFrame()`、`destroy()`；`packages/sdk/docs/shader-api.md` 与中文版的动画时间一节；`packages/app/src/template-library/preview-controller.ts`、`packages/app/src/autosave-page-lifecycle.ts`。
