[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App UI Foundation

`components/` 是 App 内部公共 UI，不是独立发布的 package。公共入口按控件族组织；业务使用组合组件提供内容、状态和动作。

## 依赖与状态

- 公共 UI 只依赖 React、Base UI、DOM 及展示工具，不导入 SDK、Toolbar、Workspace、Shader Editor、存储或应用 runtime。
- Shader 参数定义到控件的映射位于 `shared/shader-parameters/`。它理解参数定义，不选择活动 Layer，不读取 Workspace 或存储。
- 业务继续拥有打开状态、互斥、目标有效性、写入保护、确认、异常存续期与持久化；公共 UI 只拥有必要的局部交互状态。
- NumericControl 保留专有数值输入语义；MenuItem 保留菜单导航语义；源码编辑和隐藏文件输入维持各自用途。
- 公共 UI 不承担 SDK、渲染流水线、CanvasInput 或 Paper 数据模型的职责。控件复用不要求重排产品布局、统一所有断点，或引入全局业务状态、Dialog Manager、通知中心。
- 跨功能能力类型归属独立 contracts 或会话模型，不由具体业务视图输出公共类型；业务继续通过最小能力接口协作。
- 特殊业务场景可直接使用底层原语，但应说明公共组件无法满足的具体需求；不为封装所有 DOM 或消除所有重复而新增抽象。

## 业务接入与生命周期

- App 负责区域装配、共享资源接线和必要的跨区域协调；应用 runtime 负责 SDK、工作区会话、保存、设备丢失及启动完成等生命周期。局部面板状态和编辑草稿保留在所属区域或会话，不为复用 UI 提升到 App。
- Workspace 区域负责文稿操作，当前文稿编辑区域负责 Shader、模板及绘图区协调，公共 UI 提取不合并两者的职责。
- WorkspaceLayout 统一持有 Paper / Layer Sidebar 的打开意图、Dock 空间分配及 Overlay 互斥；LayerDock 保留图层折叠状态和 Sidebar / Rail 共用的 useLayerActions。Rail 只负责快速选择、Link / Unlink 与 Add Layer；完整图层管理和每层 Material 参数入口位于 Sidebar。Toolbar 的 Brush / Eraser 通过公共 SelectionGroup 切换，不管理业务 Popover。
- Rail / Sidebar 的添加入口固定在图层滚动区域外，共享按完整集合的当前激活层位置插入并激活新层的 App 语义；隐藏层与手动滚动不改变插入参照。设计理由及 SDK 边界见[图层新增与滚动边界](../../../../docs/adr/app-responsive-layout.md#图层新增与滚动边界)。
- DrawingSurface 跨 Paper 切换保持挂载，使工具选择和橡皮宽度继续保留；不能因目录调整、条件渲染或按 Paper 设置 key 而重置。
- React 负责 Canvas 宿主、输入绑定及销毁，高频 PointerEvent 处理留在 CanvasInput。Shader 草稿与目标由编辑会话提供，模板集合由模板服务提供；视图不复制长期数据来源。模板预览资源、播放和异步帧由预览控制器管理，并随该次模板库会话释放。

## 公共入口

| 路径 | 职责 |
| --- | --- |
| `button/Button`、`input/Input` | 普通按钮、图标动作、文本输入及交互视觉 |
| `list-item-row/ListItemRow` | 列表标题行、主操作与标题、整行 Hover、菜单显隐和独立附加操作；内容及业务状态由调用方提供 |
| `numeric-control/NumericControl` | 拖动、滚轮、键盘、文本草稿与同步读回 |
| `menu/DropdownMenu` | 菜单原语、定位、Portal、导航和层级 |
| `popover/Popover` | 锚定浮层的 Portal、定位、公共壳体、标题及关闭组合 |
| `external-link/ExternalLinkMark` | 尾随箭头，表示这一行会离开应用；只跟在有文案的外链后面，纯图标入口不加 |
| `field-label/FieldLabel` | 控件文案与可选帮助按钮的组合：点击文案不激活控件，有帮助时转发到帮助入口，无帮助时不响应 |
| `help/HelpPopover` | 帮助入口与说明浮层；复用 Button 与 Popover，业务提供 `label`、文字与 `container` |
| `dialog/Dialog` | 普通 Dialog 的壳体、结构及原语关闭机制 |
| `dialog/AlertDialog` | 确认操作，保持独立的 AlertDialog 语义 |
| `selection-group/SelectionGroup`、`SelectionGroupItem` | 受控互斥选择组，统一 radio 语义、单一 Tab 入口、方向键导航与选中滑块；选项复用 Button |
| `collapse/Collapse` | 分区折叠：`CollapseRoot`、`CollapseToggle`、`CollapsePanel`。原语负责展开语义与面板生命周期，公共层统一折叠标题外观；标题内容、箭头方向与面板是否保留挂载由调用方决定 |
| `switch/Switch` | 受控布尔输入，保持原生 checkbox change 接口 |
| `slider/Slider` | 基于 Base UI 的受控滑块、当前值与离散刻度；公共层统一轨道、滑块及刻度几何 |
| `feedback/Feedback` | 局部反馈、区域提示、状态及阻断反馈；不创建通知队列 |
| `overlay/OverlayStack` | 分配浮层层级，不接管焦点、关闭或业务互斥 |
| `styles/tokens.css` | 应用交互视觉变量；不影响 Paper 或用户 Shader 输出 |

## 浮层与关闭基线

Popover 直接透传 Root、Trigger、Popup 的原语能力，保留受控打开、关闭原因、取消事件、triggerId、actionsRef 和焦点扩展。Content 负责组合 Portal、Positioner 和 Popup。

| 类别 | 当前使用方式 | 层级规则 |
| --- | --- | --- |
| 工具浮层预设 | 共享 Popover 仍支持 `layer="tool"`，当前无旧 Layer / Eraser / Layer Params 业务消费者 | 该预设层级为 400；不表示仍有工具面板入口 |
| 动态浮层 | Dialog、菜单、Shader 颜色子面板 | 使用 OverlayStack；子浮层在父 Dialog 之后注册 |
| 帮助浮层 | Settings、Shader 参数帮助 | 传入 `container` 时 Portal 进入所属容器并使用局部层级 1；省略 `container` 时加入 OverlayStack 层级。`disabled` 时不能打开，并关闭已显示的帮助 |
| 全应用阻断 | 加载、设备故障、渲染故障 | 作用域和恢复策略由业务决定，不注册成普通 Popover |

模态 Dialog（包括嵌套的 Dialog 和 AlertDialog）各自渲染配套 backdrop，层级高于父弹窗、低于自身 popup。公共 DialogContent 显式设置 Base UI Backdrop 的 `forceRender`，覆盖原语默认省略嵌套 backdrop 的行为；透明 backdrop 也必须阻挡底层点击。模板库打开重命名或删除确认时，底层卡片、菜单及关闭按钮均不能被点击；关闭子弹窗后恢复父弹窗交互和焦点。外部点击是否关闭子弹窗仍遵循对应原语和业务的关闭策略。

确认类和模板命名类弹窗共用 `DialogActions` 操作区，按钮文案由业务以必填 `label` 传入（公共层不带语言），公共层不自带任何默认文字。同组按钮始终等宽，按较宽按钮所需空间计算，并保留统一最小宽度；操作区靠右排列。具体操作由标题和正文说明，危险操作的确认按钮使用危险色。异步处理中保留文案，以加载指示和禁用状态反馈；关闭、校验、提交与错误生命周期仍由原语和业务控制。Shader Editor 的多操作底部继续使用普通 `DialogFooter`。

AlertDialog 点击遮罩时保持打开，并使用与 Shader Editor 相同的红色边框和外圈反馈（180ms，重复两次）；重复点击会重新播放。反馈不改变取消按钮、Escape 或业务对关闭请求的处理。

普通锚定浮层外部点击的关闭及事件传播沿用 Base UI。点击背后普通控件仍可能同时关闭浮层并触发控件；不增加“第一次点击只关闭最上层”的全局策略。菜单打开时，关闭菜单的那一下由菜单自己的层接住：它不到画布，所以既不出笔、也不收起侧栏（见[菜单关闭 ADR](../../../../docs/adr/menu-dismiss.md)）；侧栏内部的控件仍照常响应，同时菜单关闭。没有菜单接住这一下时，Canvas 首次点击关闭 Overlay 模式的 Layer 或 Paper Sidebar，pointerdown 仍由业务输入边界拦截，防止意外笔画；Dock 不参与该关闭行为。嵌套颜色面板的父子关闭关系保留原语行为。

业务共享参数 UI 只复用参数定义到控件的映射。Layer Sidebar 的每个 Section 绑定自己的 Layer，与激活状态无关；Shader Editor 参数面板绑定打开会话时的固定 Layer / Material。两者各自保留 revision、同步有效性检查及受保护写入，不通过公共 UI 合并目标选择策略。

Layer 删除后所属 Section 及颜色浮层随目标卸载；参数控件仍检查原始目标；退出动画期间不得因公共封装而提前释放需要保留的浮层层级。Shader Editor 的透明 backdrop、固定目标、草稿确认和拒绝关闭策略继续由 Editor 提供。Editor 不透明度作用于完整编辑表面，包括文字、参数、按钮、背景与阴影。独立的 `shader-editor/shader-editor-opacity-control.tsx` 组合左侧只比滑块大一圈的公共 Button 和右侧 50%–100% Slider。滑块使用与设置页相同的公共尺寸。眼睛图标放在左侧槽位内，其透明度实时跟随当前不透明度；槽位使用与轨道相同的灰色作为底色；滑块上不放图标，也不使用内阴影。隐藏时滑块移入槽中心，四周留出槽边，松手后回到恢复值，减少动态效果偏好下直接对齐。轨道右侧不显示数值，当前值与临时查看状态只由滑块的辅助文本说明。组件处理按住查看、拖入按钮及恢复手势；正常不透明度是应用级偏好，打开编辑器时恢复，不随文稿保存；临时查看不写入。Editor 仅提供这次会话中的正常值和临时隐藏状态。直接按住按钮时保留原不透明度，拖入按钮时正常值设为阈值 50%；松手、取消、失焦或页面隐藏后解除临时隐藏。按钮的 Hover、按压和焦点反馈由公共 Button 提供，拖入时也显示按压反馈；退出按钮区域保留少量位置容差。隐藏表面不参与命中和键盘导航，草稿、选区和滚动位置保留，透明 backdrop 始终阻挡画布输入。

## 样式与反馈

公共外观由控件自己的 CSS 和 `styles/tokens.css` 负责；业务 CSS 保留尺寸、布局、断点及专有视觉。新增共享值应优先复用现有语义变量，避免平行的 token 命名体系。

独立窗口的安全区统一由 `tokens.css` 的 `--safe-area-*` 变量提供（包装 `env(safe-area-inset-*)`）。贴物理边缘的表面（侧栏、图层竖轨、移动端全屏 Shader 编辑器）把背景铺到物理边缘，用内边距与尺寸补偿让内容避让安全区，内容列宽与拉片/停靠锚点不变；不贴边的悬浮表面（弹窗、工具栏、Toast、Popover、菜单）整体留在安全区内，用位置、最大宽高或碰撞避让收缩；贴边表面与全屏覆盖层才用内容 padding 避让。停靠侧栏已经占用该侧安全区后，画布内的顶栏、工具栏与提示区不再重复扣减该侧安全区。新增贴边表面复用这组变量与规则，不单独写一套；静态启动页在 bundle 样式加载前直接使用 `env(...)` 是唯一例外。详见 [ADR 0028](../../../../docs/adr/0028-safe-area-insets.md)。

外链（`target="_blank"` 的入口）只有一种标记方式，判定只看一个问题：**它有没有可见文字。**

- **有可见文字**：文字后面跟 `external-link/ExternalLinkMark`，箭头在文字之后，不换成图标。现有的三处都属这一类：应用菜单的「项目地址」、版本说明底栏的「查看全部更新记录」、启动失败页的「看 README」与「报告问题」。
- **没有可见文字**，只有图标、名字来自 `aria-label` 或 `title`：不加箭头。footer 的仓库图标、Shader 编辑器的帮助按钮属这一类。

箭头只说一件事——按下去会离开应用——不用来代替文字说明目的地。所以有文字时，加箭头不等于可以省掉文字。反过来，纯图标入口的图标本身就是目的地，再补箭头是把同一件事说两遍，这是唯一一种「不加」而不是「漏加」的情况。

两个边界按同一个判定走：图标与文字同时出现仍算「有可见文字」（图标说哪个站，文字说去哪，箭头说会离开）；文字链接有了箭头就不再叠下划线，两个记号说同一件事只留一个。

几何上箭头跟随标签字号（`0.875em`）与 `0.25em` 间距，四处因此一致；菜单的图标网格 `--menu-icon-size` 只约束行首图标，行尾箭头保留自己的尺寸。启动失败页早于 bundle 与样式表出现，几何在那里就地重复一份。

判定不靠读文字，靠测试固定：静态页在 `scripts/external-links.test.mjs`（`app-node`，CI 会跑，正反两向都断言，几何也钉在组件声明的 `0.875em` 上），应用菜单项在 `sidebar/sidebar.test.tsx`，版本说明底栏在 `release-notes/release-notes-panel.test.tsx`。新增第四处外链入口时，按同一条判定补一条断言，不要把规则再抄一遍。

矩形圆角使用 `--radius-small`（4px）、`--radius-control`（10px）与 `--radius-panel`（16px）三个基础档位。紧贴并共享轮廓的内外元素，按真实 border / padding 内缩推导对应角，最小为 0；布局与派生圆角共用组件局部变量。独立控件不因位于面板内而强制同心，圆形、胶囊和贴边直角保留形状语义。完整规则及取舍见[圆角 ADR](../../../../docs/adr/0006-app-corner-radius.md)。

Button 的 `variant` 与 `size` 使用独立样式类：尺寸不附带其他变体的背景、文字或交互样式。禁用按钮不响应 hover 背景变化或按下位移。公共焦点轮廓使用独立的 `--control-focus`，当前值为 `#6f7fc7`，与当前主要浅色背景的对比度不低于 3:1；修改主题时需重新检查与实际相邻背景的对比度。

Button 的 `neutral` 变体用于 Rail、历史等中性底色动作；`card` 变体用于带预览内容的菜单卡片，Hover 只突出边框和外圈，不给内容染色。两者共用 Button 的禁用、按下和键盘焦点行为；业务通过 Trigger 的 `render` 组合，保留菜单或 Popover 的语义。普通 Button 的底色及业务选中态通过 `--button-bg` 交给公共组件绘制，列表透明底色也通过这个变量接入，不能直接覆盖背景而掩盖按下反馈。SelectionGroup 的选中背景由公共滑块绘制，业务通过下述滑块变量指定外观；选项按钮继续负责 Hover、按下和焦点反馈。

`Collapse` 是分区折叠的唯一公共入口，图层侧栏分区与模板库分组共用它。`CollapseToggle` 默认渲染使用 Button 的 `disclosure` 变体的标题按钮：展开与收起都不带底色，只在精确悬停输入下由按钮自身画出整行静默底色，状态由 `aria-expanded` 与箭头方向表达；展开态若再叠一层选中底色，会被读成「被选中」而不是「已打开」。调用方可以把标题换成自己的控件（图层侧栏把折叠箭头作为独立的图标按钮并沿用 disclosure 变体，行主体由 ListItemRow 的激活按钮承载，连续底色由行提供），此时公共层不附加默认标题样式。`CollapsePanel` 沿用原语默认的不挂载策略，收起即卸载内容，适合需要随内容释放资源的场景；需要保留内容以做高度过渡时由调用方显式要求保留挂载并标记 `inert`、`aria-hidden`。面板被卸载时 `aria-controls` 不出现，因为它没有可指向的目标。

SelectionGroup 的托盘底色、选中指示器的填充/边框/阴影与内边距默认值由公共层提供，业务只声明尺寸、布局和真正属于该场景的差异（例如图层快速选择条的纵向排列与当前层标记竖条）；组内未选中项在精确悬停输入下使用与托盘同色系的强调底色，选中项由指示器绘制、不再响应悬停。新增消费者不应各自重写这套外观。

SelectionGroup 使用外部 `value` 作为唯一选中来源，`SelectionGroupItem` 通过字符串 `value` 标识选项。点击已选项不重复提交；点击和 Enter / Space 沿用 Button 的提交与按压反馈。整组只有选中且可交互的选项进入 Tab 顺序；选中值不在可交互选项中时，首个可交互选项作为入口，不自动改变选中值。方向键循环选择，Home / End 选择首尾，跳过禁用选项；`onValueChange` 返回 `false` 时保留键盘焦点及选中状态。外部选中或选项位置变化时揭示当前入口，只在焦点已位于组内时跟随移动焦点。横纵方向通过 `orientation` 声明，布局、尺寸及选中外观由业务提供。Layer Rail 与 Toolbar 共用该契约，图层有效性、激活失败和工具交互锁仍由业务处理。Rail 的图层禁用是业务状态，不等于选项控件禁用；已禁用的可绘制图层仍可选择。

SelectionGroup 以组的直接子元素 `data-slot="selection-indicator"` 在按钮后方绘制唯一滑块，选中项背景不再逐项绘制。横纵切换共用 200ms、`cubic-bezier(0.22, 1, 0.36, 1)` 的位移动画，快速切换从当前绘制位置继续；首次显示、选中值不可见后的重新出现和尺寸变化直接对齐，减少动态效果偏好下不播放位移动画。指示器跟随滚动内容，不拦截命中与焦点。业务通过 `--selection-indicator-bg`、`--selection-indicator-border`、`--selection-indicator-shadow`、`--selection-indicator-padding`、`--selection-indicator-radius` 和 `--selection-indicator-clip` 指定既有外观；选中按钮保持透明并继续由 Button 绘制按压反馈。Layer Rail 的左侧标记随该滑块一起移动。

Button 默认用单一内部临时状态表示指针或键盘按下，通过 `data-pressing` 绘制反馈；复合控件自行接管连续手势时，可用受控 `pressing` 提供相同的临时反馈，未传入时维持内部行为。松手、取消、移出、失焦或禁用时清除。在所有输入环境中将当前底色与 `--control-press-shade` 混合，且适用于菜单和 Popover 入口。按住立即反馈，松开或取消后按既有快速时长恢复；位移设为 0 时仍保留底色反馈。`aria-pressed`、`aria-checked`、`aria-selected` 和 `aria-expanded` 继续表示业务状态，不能复用为临时按下状态。普通按钮只观察输入事件，不为反馈新增 Pointer 捕获、取消默认事件或提前提交动作；消费者事件处理继续透传，原生滚动与点击取消语义保持不变。

NumericControl 的 `appearance="field"` 提供参数表单使用的边框、文字和 Hover 外观，同时适用于拖动按钮与文本编辑输入。业务只设置宽高与布局，不覆盖公共 Hover。

公共表单文案统一通过 `FieldLabel` 与控件关联：文案本身不绑定 `<label htmlFor>` 激活关系，控件使用 `aria-labelledby` 或自身的 `aria-label` 保留名称；有帮助按钮时点击文案等同点击该按钮，没有帮助时点击无动作。

Slider 使用 Base UI 的中心端点对齐，轨道与刻度共用水平范围，刻度按取值比例定位，标签宽度不参与刻度间距计算。滑块默认 `1.25rem`，可用 `--slider-thumb-size` 调整；紧凑外观两侧留白跟随滑块半径。滑块可放入不参与命中的装饰内容。两侧留出滑块及端点文字的空间，不依赖平台原生 range 外观或 datalist 刻度。默认外观显示离散刻度；`appearance="compact"` 供工具栏横向排列标签、当前值和轨道，不显示刻度，`compact-end` 将标签与当前值放在轨道右侧。两种紧凑外观沿用相同的拖动、键盘和焦点语义；标签通过 `aria-labelledby` 命名滑块，点击文案不会聚焦滑块，只按是否配置帮助决定是否转发帮助按钮。`hideLabel` 在视觉上隐藏标签及其帮助区域，保留可访问名称，供已由图标和整体上下文说明用途的复合控件使用；`hideValue` 同样隐藏当前值读数，读数仍保留在滑块的辅助文本中。`trackRef` 供复合控件测量真实轨道位置；前置连接段与轨道同粗，起点标记、滑块位移及层级可分别通过 `--slider-track-leading-length`、`--slider-track-stop-height`、`--slider-thumb-transform` 和 `--slider-thumb-layer` 配置。当前值宽度可用 `--slider-value-width` 和 `--slider-value-min-width` 固定，缺省时紧凑外观仍为 `4ch`。`--slider-thumb-motion-duration` 与 `--slider-thumb-docking-duration` 分别控制静止时的位置过渡与拖动时的入槽位移；默认均为零，减少动态效果偏好下关闭动画。业务可在临时接管命中时通过 `--slider-thumb-pointer-events` 将命中交给配套操作区。业务继续拥有取值、步长、格式化及帮助内容。

Button 的 `indicator` 变体供细条式操作使用：按钮命中区域保持透明，内部带 `data-slot="button-indicator"` 的直接子元素承接 Hover 与按下颜色，使用 `--button-bg` 作为基础色。Hover 仅在精确悬停输入下生效，缺省在基础色上混入焦点色，由 `--button-indicator-hover-bg` 承载（默认 `color-mix(in srgb, var(--button-bg) 70%, var(--control-focus))`）。细条上这点焦点色是可辨认的高亮；整片的不透明插槽叠上同一色调会变成另一块带色表面，这种场景改为整体替换这个变量，用基础色的中性变暗与相邻中性控件对齐，而不是换用别的变体或自行覆盖背景。按下沿用公共变暗与释放过渡；禁用和键盘焦点仍由 Button 维护。调用方只负责几何、圆角与受控选中时的基础色，不逐条覆盖静置、按下颜色或槽位过渡。槽位不参与命中，按钮根节点保持稳定的命中区域与焦点轮廓；需要装饰性位移时，调用方只为槽位给出 transform 目标，时长与曲线由公共层的 `--button-indicator-motion-duration`（默认 `0ms`）和 `--button-indicator-motion-easing`（默认 `ease-out`）决定。按下时底色仍然立即变化，位移继续按配置时长运行；未设置这两个变量的 indicator 不新增位移动画。背挂式 Layer Sidebar Toggle 拉片复用同一插槽承接相对位移：业务提供拉片几何与 transform 目标，公共层继续负责 Hover、按压颜色和过渡配置。拉片尺寸远大于细条，因此把 `--button-indicator-hover-bg` 换为基础色混入 10% 按压阴影的中性变暗，悬停观感与 Layer Rail 的 `--control-neutral-bg-hover` 一致，不引入焦点色相。

Button 的 `size="stretch"` 不固定高度并清除默认内边距，供侧栏开关拉片等随容器伸展的布局使用；宽度、实际内边距和专有轮廓仍由业务容器决定。`--button-focus-offset`（默认 2px）和 `--button-press-offset`（默认 1px）允许这类布局调整焦点轮廓位置与按下位移，反馈的实现仍由 Button 维护。`ghost` 和 `action` 支持 `data-tone="danger"`，危险文字及 Hover 颜色由公共组件管理。

公共控件的 Hover 视觉只在 `(hover: hover) and (pointer: fine)` 下应用，避免触摸浏览器保留 `:hover` 后残留底色。键盘 Focus、checked、pressed、expanded 和菜单 highlighted 等语义状态独立保留。MenuItem 使用独立的临时按下状态提供鼠标和触摸按住时的即时底色反馈，普通与危险项分别沿用对应主题色，禁用项不响应；松手、取消、移出、失焦或禁用时清除，并按公共快速时长恢复。反馈只观察指针事件，菜单激活、键盘导航与滚动仍由原语及浏览器维护。ListItemRow 在触摸等不具备精确悬停能力的环境中默认显示菜单；桌面继续通过 Hover、键盘焦点或浮层打开状态显示。修改公共反馈时需检查同类控件及业务消费者，不能只在业务 CSS 中重复修补。Agent 的接入和验证要求见 [UI 组件接入规则](../../../../.agents/rules/ui-components.md)。

InlineFeedback 用于局部错误，Notice 用于区域提示，Status 用于操作状态。Status 默认显示独立卡片，嵌入 Editor 等已有表面时使用 `appearance="inline"` 显示纯文本；Notice 默认以浮层阴影悬浮在画布上，嵌入 Editor 等已有表面时使用 `appearance="inline"` 去掉阴影；颜色统一由 `tone` 决定。NoticeRegion 让并存消息按实际高度排列。显示条件、清除时间、重试和错误提升由发起方决定；有局部反馈的模板操作不重复显示为区域错误。Shader 编译诊断详情仍由 Editor 解释。

### 画布 Toast 消息

画布中的短时操作提示复用 Status 展示和 NoticeRegion 的纵向布局。消息按业务类型划分槽位，让保存状态与用户操作反馈能够同时被看到。

- 保存与加载共用一个槽位；图层视图的 Link / Unlink 共用另一个槽位。
- 同一槽位的新消息覆盖旧消息，并重置该槽位的显示与淡出计时；不同槽位的消息、计时及消失过程互不覆盖或清除。
- 多条可见消息从上到下按实际高度排列，长文案在可用宽度内换行，不能相互重叠或影响 Canvas 的布局尺寸。
- 隐藏槽位不占空间；淡出期间保留高度，淡出结束后收起空位。消息订阅与各槽位计时器随 presenter 销毁清理。

当前采用固定的类型顺序：保存/加载在上，联动状态在下，与消息触发先后无关。只有联动提示时，它位于提示区顶部；随后出现保存提示时，联动提示下移。该顺序是当前展示选择，核心行为约束是同类覆盖、异类并存和纵向排列。

[操作状态测试](../paper-status-panel.test.mjs)保护同类覆盖、独立计时、异类并存与销毁清理；[App 界面测试](../app-ui.test.tsx)保护两个槽位的纵向顺序、换行及隐藏后的空间收起。

静态启动失败出口独立保留在 HTML/boot 路径，运行期 React 渲染失败使用仍可渲染的后备页面。保存状态继续消费原有状态事件，订阅及计时器随 presenter 销毁清理。

自动化主题验证使用临时 CSS 变量覆盖，检查实际控件及 Portal 视觉；正式主题设计、真机触屏和视觉验收需分别确认。

帮助说明为普通文本，长串按固定帮助宽度换行，不撑宽浮层。

已知的公共契约与维护风险见 [Hardening](../../../../docs/hardening/app-ui-foundation-maintenance.md)；该记录不改变本文的长期职责与交互约定。
