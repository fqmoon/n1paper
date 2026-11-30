[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# -1paper App 术语

收录宿主侧的文稿管理、输入处理、模板与界面术语；文稿、图层、材质和 Shader 的含义沿用共同术语与 SDK 术语。

## 术语索引

| 分类 | 术语 | 备注 |
|------|------|------|
| 文稿管理 | 工作区（Workspace）, 工作区布局区域（Workspace Layout Area）, 文稿管理区域（Paper Management Area）, 文稿身份（Paper ID）, 文稿元数据（Paper Metadata）, 文稿正文（Paper Data）, 当前文稿（Current Paper） | 工作区与文稿持久化身份 |
| 文稿创建 | 空白文稿（Blank Paper）, Logo 文稿（Logo Paper）, 新文稿层描述（Fresh Paper Layer Description）, 空工作区（Empty Workspace） | 新文稿的种类、层组成与建纸判据 |
| 输入处理 | 绘制交互（Drawing）, 原始输入样本（Raw Input Sample）, 派生几何（Derived Geometry）, 视口相对速度（Viewport Speed）, 位置平滑（Position Smoothing）, 粗细平滑（Thickness Smoothing）, 半径后验回填（Radius Hindsight Backfill）, 平滑强度（Smoothing Strength）, 橡皮宽度（Eraser Width）, 指针捕获（Pointer Capture） | 宿主输入、平滑与手势状态 |
| Shader 编辑与模板 | Shader 编辑会话（Shader Editor Session）, 源码草稿（Source Draft）, Shader 模板（Shader Template）, 模板名称（Template Name）, 系统模板（System Template）, 实验模板（Experimental Template）, 用户模板（User Template）, 模板库（Template Library）, 模板预览会话（Template Preview Session）, 模板库界面偏好（Template Library View Preference） | 源码编辑、模板记录与预览 |
| 界面区域与状态 | 文稿侧栏（Paper Sidebar）, 图层侧栏（Layer Sidebar）, 图层激活条（Layer Activation Rail）, 图层快速选择条（Layer Rail）, 侧栏打开意图（Sidebar Open Intent）, 停靠侧栏（Dock）, 覆盖侧栏（Overlay）, 图层分区折叠状态（Layer Section Collapse State） | 侧栏职责、呈现方式与局部状态 |
| 用户反馈 | 局部反馈（InlineFeedback）, 区域通知（Notice）, 操作状态（Status）, 阻断反馈（BlockingFeedback）, 画布 Toast（Canvas Toast） | 消息作用范围与生命周期 |

## Language

### 文稿管理

**工作区（Workspace）**:
App 本地管理多份文稿及当前文稿选择的持久化范围。工作区信息不属于单份文稿文件，用户 Shader 模板也不属于其文稿数据范围。

**工作区布局区域（Workspace Layout Area）**:
容纳文稿侧栏、画布和图层侧栏，并为侧栏分配可用空间的界面区域。布局讨论中的 Workspace 指此区域，与持久化工作区区分。

**文稿管理区域（Paper Management Area）**:
承担文稿列表、创建、重命名和删除等操作的业务界面区域。组件文档中的 Workspace 区域在此语境下指文稿管理区域，不是整个工作区布局。

**文稿身份（Paper ID）**:
App 中关联同一份文稿元数据与正文的稳定标识，当前使用 UUID。名称变化不改变身份，它与文稿内的图层 ID 分属不同范围。

**文稿元数据（Paper Metadata）**:
App 用于枚举和展示文稿的身份、名称、创建时间、更新时间等信息。这里指工作区记录，不是文稿文件内部的描述信息。

**文稿正文（Paper Data）**:
App 为一份文稿保存的完整文稿文件字节。它与用于列表展示的文稿元数据分别管理。

**当前文稿（Current Paper）**:
工作区当前选中、由编辑区域打开的文稿。它与该文稿内部的激活图层是两个不同层级的选择。

### 文稿创建

**空白文稿（Blank Paper）**:
自下而上由网格纸、水性笔所在的空白图层和指针光圈组成的三层新文稿，不含 Logo 笔画。它是新文稿两种固定形态之一，也是唯一带指针光圈层的形态。
_Avoid_: 用「三层文稿」泛指任何三层的东西——三层只对应空白文稿

**Logo 文稿（Logo Paper）**:
由网格纸、重影笔、彩虹、水性笔所在的空白图层和落叶特效组成的五层新文稿。Logo 笔画在建纸时作为普通笔画分别落到重影笔层与彩虹层，激活层是中间那层空白水性笔，整份文稿不含指针光圈层。层数不随创建入口变化。
_Avoid_: 三层 Logo 文稿；把「幽灵笔」当作重影笔的别名；把 Logo 笔画当成不可编辑的特殊内容

**新文稿层描述（Fresh Paper Layer Description）**:
创建新文稿时使用的一份层配方，决定建纸那一刻的层集合、各层 Shader 源码和激活层。它不同于文稿文件里持久化的图层：建纸之后用户增删图层、替换 Shader 都不会回头改变这份描述，描述本身也不随文稿保存。
_Avoid_: 把层描述当成文稿现有的图层；把它当成可持久化的文稿设置

**空工作区（Empty Workspace）**:
工作区中不含任何文稿的状态，也是建纸判据：工作区为空时创建的文稿恒为 Logo 文稿，覆盖首次启动、清空工作区和删除最后一张文稿三种情形。它不指界面上的工作区布局区域为空。
_Avoid_: 用它指界面区域为空或当前没有选中文稿

### 输入处理

**绘制交互（Drawing）**:
App 对已接纳输入执行绘制、擦除及视图手势的交互链路。它与 Shader Pointer 跟踪共享浏览器事件，但不共用选择与交互状态。

**原始输入样本（Raw Input Sample）**:
App 从输入事件保留的位置、压力和采样时间等原始输入。平滑不改写其数量、顺序或原始值，它也不等同于传给 SDK 的笔画样本。

**派生几何（Derived Geometry）**:
App 根据原始样本及输入处理结果形成的绘制位置与最终半径。进行中允许修正，笔画提交后保存最终结果，不对既有笔画重新滤波。

**视口相对速度（Viewport Speed）**:
以采样时的视口宽度为尺度计算的运笔速度，单位是 viewport-width / second。它衡量累计路径长度，不是物理速度或首尾直线位移速度。

**位置平滑（Position Smoothing）**:
利用已到达的邻近原始样本修正进行中笔画位置、减少位置抖动的输入处理。它不改变原始样本，也不将平滑后的位置作为粗细链路的速度输入。

**粗细平滑（Thickness Smoothing）**:
通过速度估计与半径后验回填，缓和输入时间抖动对笔触粗细影响的处理。它与位置平滑独立，不是直接对半径数值做滤波。

**半径后验回填（Radius Hindsight Backfill）**:
利用后续已到达样本提供的运动信息，修正进行中笔画较早点的半径。它不等待未来样本才显示笔迹，也不修改已经提交的笔画。

**平滑强度（Smoothing Strength）**:
用户分别控制位置平滑和粗细平滑程度的无单位设置，零表示关闭对应处理。它不是毫秒数，也不随文稿文件保存。

**橡皮宽度（Eraser Width）**:
App 独立持有的擦除尺寸设置，用于生成擦除输入的最终半径。它不属于图层画笔设置，也不参与绘制笔画的压力、速度和平滑链路。

**指针捕获（Pointer Capture）**:
使特定 Pointer 的后续事件继续交给画布、从而支持移出画布后继续交互的浏览器机制。它与 DOM 事件传播的捕获阶段不同，也不自动表示该输入已被绘制交互接纳。

### Shader 编辑与模板

**Shader 编辑会话（Shader Editor Session）**:
绑定打开时的具体图层与材质、保留源码草稿和编辑状态的一次编辑过程。切换激活图层不会重定向会话，源码草稿与目标材质已应用的参数值分别存在。

**源码草稿（Source Draft）**:
Shader 编辑会话中尚未应用的源码文本。它不会立即改变画布，参数控件对应的仍是目标材质已应用的版本。

**Shader 模板（Shader Template）**:
模板库中可用于应用 Shader 源码的一条记录，以独立 UUID 标识，按来源区分系统模板、实验模板与用户模板；只有用户模板可改名和删除。它不是图层材质，也不保存当前图层的参数调整状态。

**模板名称（Template Name）**:
模板记录中的非空展示名称，用于模板库中的识别与管理；另存为模板时的初始名称来自占位命名，之后由用户按需重命名，并随模板记录持久化。它不是身份，与源码声明的 Shader 名称没有派生、回填或匹配关系；系统预置模板的名称是随 App 提供的常量，即使与对应源码声明同名，也只是人工保持一致。

**系统模板（System Template）**:
随 App 提供、不再处于评估阶段的 Shader 模板。它只读，在模板库中单独成组并默认展开；它不是用户模板，也不表示应用会把它装到新文稿上——新文稿的图层由 App 另行描述。

**实验模板（Experimental Template）**:
随 App 提供、仍处于评估阶段的 Shader 模板。它与系统模板一样只读，在模板库中单独成组并默认收起；它不是用户模板，也不表示可被改写的草稿。

**用户模板（User Template）**:
用户保存到 App 本地的 Shader 模板。它是三种模板来源中唯一可以改名和删除的一种，身份同样由 UUID 给出，不属于文稿数据。

**模板库（Template Library）**:
浏览、预览、应用和管理 Shader 模板的界面。模板集合及模板预览不属于当前文稿的笔画或编辑历史。

**模板预览会话（Template Preview Session）**:
一次打开模板库期间，用于展示模板效果的独立预览资源与播放状态。它与当前文稿的渲染及动画位置分离。渲染尺寸来自预览档位的声明值，不来自卡片布局测量。

**模板库界面偏好（Template Library View Preference）**:
模板库自身记住的界面状态，包括各分组是否收起、上次观看位置与预览档位。它属于 App 界面偏好，不属于模板记录、文稿数据或 Shader 编辑会话。

### 界面区域与状态

**文稿侧栏（Paper Sidebar）**:
展示文稿管理功能的侧栏面板。它与图层侧栏有独立的打开意图，由工作区布局统一分配呈现方式。

**图层侧栏（Layer Sidebar）**:
提供完整图层管理、各层 Shader 参数和编辑入口的侧栏面板。每个图层分区绑定自己的图层，不随激活图层切换而改换参数目标。

**图层激活条（Layer Activation Rail）**:
图层侧栏中位于各图层分区左侧、表示激活状态并可点击激活对应图层的竖条。它与侧栏外的图层快速选择条不同。

**图层快速选择条（Layer Rail）**:
用于快速切换激活图层、切换视图联动和添加图层的紧凑界面。它与提供完整管理功能的图层侧栏不同。

**侧栏打开意图（Sidebar Open Intent）**:
用户希望某个侧栏打开或关闭的状态。它与侧栏当前是否因空间不足而隐藏、是否占据布局空间分别表达不同含义。

**停靠侧栏（Dock）**:
占据布局宽度、与画布并排呈现的侧栏形态。它不是另一个独立侧栏，也不等同于组件名中的 LayerDock。

**覆盖侧栏（Overlay）**:
覆盖在画布之上、不占据布局宽度的侧栏形态。此处 Overlay 专指侧栏呈现方式，不泛指菜单、Dialog 或其他浮层。

**图层分区折叠状态（Layer Section Collapse State）**:
图层侧栏中单个图层分区是否展开的界面状态。它与整个侧栏的打开意图、图层启用状态及激活状态独立。

### 用户反馈

**局部反馈（InlineFeedback）**:
在具体控件或操作附近解释局部错误的反馈，不承担整个画布或应用的故障提示。

**区域通知（Notice）**:
在某个业务区域展示警告、错误或回落情况的消息。其存续期与恢复方式由业务决定，不等同于自动消失的短时状态。

**操作状态（Status）**:
反馈保存、加载、应用等操作进展或结果的状态信息。它可以以卡片或嵌入文本呈现，不由外观决定消息的业务生命周期。

**阻断反馈（BlockingFeedback）**:
覆盖应用、阻止继续常规操作的故障或不可用状态反馈。它不属于普通锚定浮层。

**画布 Toast（Canvas Toast）**:
画布中的短时操作提示，按业务类型区分消息槽位。同类新消息覆盖旧消息，不同槽位的消息可并存且生命周期独立。
