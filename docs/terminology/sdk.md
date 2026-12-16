[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# -1paper SDK 术语

收录文稿编辑、Shader 与文稿文件的术语；文稿、SDK 和 App 的共同定义见项目术语入口。

## 术语索引

| 分类 | 术语 | 备注 |
|------|------|------|
| 文稿与编辑 | 图层（Layer）, 激活图层（Active Layer）, 图层启用状态（Layer Enabled State）, 笔画（Stroke）, 点（Point）, 笔画样本（Stroke Sample）, 画笔（Brush）, 基准半径（Base Radius）, 最终半径（Final Radius）, 进行中笔画（Active Stroke）, 已提交历史（Committed History）, 时间线（Timeline）, 笔画生命周期（Stroke Lifecycle）, 擦除预览（Erase Preview） | 图层、笔画输入与编辑历史 |
| 视图与坐标 | 视图状态（View State）, 视图联动（View Linking）, 归一化视图坐标（Normalized View Coordinates）, 文稿坐标（World Space）, 渲染像素（Render Pixels）, CSS 像素（CSS Pixels） | 视图操作与坐标空间 |
| Shader 与渲染 | 画笔材质（BrushMaterial）, Shader, 元数据块（Metadata Block）, Shader 名称（Shader Name）, 简体中文变体（Simplified Chinese Variant）, 接受笔画声明（Accept Strokes Declaration）, 内建声明（Built-in Declarations）, 自定义参数（Custom Parameters）, 参数定义（Parameter Definition）, 参数默认值（Parameter Default）, 参数当前值（Parameter Value）, Pointer 快照（Pointer Snapshot）, 动画时间（Animation Time）, 真实时间（Real Time）, 前序图像（Previous Image）, 累计图像（Accumulated Image）, 层持久缓冲（Layer Persistent Buffer）, 层持久像素缓冲（Layer Persistent Pixel Buffer）, 层持久内存缓冲（Layer Persistent Memory Buffer）, 持久帧计数（Persistent Frame Count）, 参考几何（Reference Geometry）, 参考边界（Reference Bounds）, 渲染几何（Render Geometry） | 材质、声明、参数与图像语义 |
| 文稿文件 | 文稿文件（Paper File）, 图层块（Layer Chunk）, 笔画数据（Stroke Data）, 权威状态（Authoritative State）, 文稿容器（Paper Container）, 图层容器（Layer Container）, 容器描述块（Descriptor Chunk）, 物理数据块（Chunk）, payload, PNTS / STRK, 保留 payload（Reserved Payload）, 文件版本（File Version）, 数据版本（Data Version）, Material 版本（Material Version）, Shader API 版本（Shader API Version） | 持久化数据、容器与版本边界 |

## Language

### 文稿与编辑

**图层（Layer）**:
文稿内的绘制单元，拥有画笔设置、材质和视图状态，并具有稳定 ID 与显示、合成顺序。文稿的图层集合非空，其中一个图层为激活图层。

**激活图层（Active Layer）**:
文稿当前选作笔画输入、撤销和重做目标的图层。激活状态与图层是否启用、Shader 是否声明接受笔画分别表达不同含义。

**图层启用状态（Layer Enabled State）**:
决定图层是否参与图像合成的开关。禁用不删除图层内容，也不等同于取消激活或禁用界面控件。

**笔画（Stroke）**:
由连续的点区间和创建、擦除生命周期组成的编辑对象。创建一笔或一次有效擦除手势分别形成一个可撤销的历史操作，擦除命中后作用于整条笔画。

**点（Point）**:
笔画中保存文稿坐标位置与最终半径的几何样本。它不保存原始压力、速度、倾角、采样时间或逐点颜色。

**笔画样本（Stroke Sample）**:
宿主传入 SDK 的绘制或擦除输入，位置是归一化视图坐标，半径是调用方计算好的最终文稿坐标半径。它与已经转换为文稿坐标并保存的点不同，SDK 不接收 DOM 事件，也不从画笔推导其半径。

**画笔（Brush）**:
图层拥有、由 SDK 管理并随图层保存的基础宽度设置，仅影响随后创建的笔画。`baseWidth` 表示基准半径，不是直径，也不是渲染材质参数。

**基准半径（Base Radius）**:
画笔提供的基础半径，是宿主结合输入计算逐点最终半径的依据。

**最终半径（Final Radius）**:
宿主完成输入处理后传给 SDK、并随点保存的文稿坐标半径。导入、重放和视图缩放不会根据原始压力或速度重新计算它。

**进行中笔画（Active Stroke）**:
尚未提交、允许更新或取消的临时笔画。它可以参与当前画面的预览，但尚未进入已提交历史。

**已提交历史（Committed History）**:
已经形成历史操作的笔画及其生命周期状态，不包括进行中笔画和未提交的擦除标记。已提交的笔画几何不再参与输入平滑修正。

**时间线（Timeline）**:
每个图层独立维护、控制笔画创建和擦除历史可见性的编辑历史状态，包含当前位置与可重做末端位置。它随文稿保存以恢复撤销和重做，不表示动画播放时间。

**笔画生命周期（Stroke Lifecycle）**:
以创建和擦除的历史位置表示笔画可见性的区间。这里的位置是时间线上的操作坐标，不是采样时间或时钟时间。

**擦除预览（Erase Preview）**:
擦除手势尚未提交时，对本次已命中笔画的临时隐藏状态。取消会丢弃预览，有效提交才改变正式历史。

### 视图与坐标

**视图状态（View State）**:
图层的视图原点与缩放倍率，描述文稿坐标如何映射到画面。每层拥有自己的视图状态，并随图层保存。
新建 Layer 没有自己的内容，因此以创建时活动 Layer 的视图状态（含 zoom）初始化，与是否联动无关；导入与复制使用文件中的视图状态。

**视图联动（View Linking）**:
使平移、缩放等视图操作共同作用于各图层的模式。联动保持各层自身的视图关系，不要求各层视图数值相同。

**归一化视图坐标（Normalized View Coordinates）**:
尚未套用图层视图的位置与长度。X 和 Y 都以视口宽度为尺度，Y 轴向上。文稿的平移和缩放不改变它在画面上的位置，也不改变长度占视口宽度的比例。
_Avoid_: 屏幕空间, view space, 画布空间

**文稿坐标（World Space）**:
保存几何的坐标空间，Y 轴向上。视图平移和缩放只改变它如何显示，不改变已保存的数值。
_Avoid_: 画布空间, canvas space, 文稿空间

**渲染像素（Render Pixels）**:
渲染目标的像素单位，原点在左上角，X 向右、Y 向下。Shader 入口位置和 Pointer 快照使用它。文稿平移和缩放不移动这些像素，但渲染倍率会改变同样像素数在页面上的大小。
_Avoid_: 屏幕空间

**CSS 像素（CSS Pixels）**:
画布在页面布局中的像素单位，表示页面上的显示尺寸。它不随文稿缩放或渲染倍率变化；视口变宽时，同样的像素数占画面的比例会变。它不是归一化视图坐标。
_Avoid_: 屏幕空间

### Shader 与渲染

**画笔材质（BrushMaterial）**:
图层拥有的 WGSL 渲染配置，简称“材质”，保存源码和按名称索引的当前参数值，参数定义与默认值来自源码。其作用覆盖本层笔画、背景及图像效果，不局限于画笔外观；源码和当前参数值随图层保存。

**Shader**:
使用 WGSL 编写、决定图层如何生成完整输出图像的程序。它可以读取本层笔画、前序图像、层持久缓冲和实时输入，也可以只绘制背景或其他图像效果。

**元数据块（Metadata Block）**:
Shader 源码中以 `/* @n1paper meta` 标记的一份声明区域，承载效果名称与说明、内建声明和自定义参数。它的内容不全是可由用户修改的参数值。

**Shader 名称（Shader Name）**:
由源码元数据声明、描述当前渲染效果的可选展示名称，只能通过修改源码改变，随源码复制、导入和另存为模板一起出现。它不是图层或模板身份，也不由模板名称推导。名称可以带 `[zh-Hans]` 标签声明简体中文变体。

**简体中文变体（Simplified Chinese Variant）**:
Shader 元数据展示文本中带 `[zh-Hans]` 标签的简体中文取值（如 `label[zh-Hans]="颜色"`）。它与无标签的默认文本一起构成该字段的两层文本；默认文本不带语言身份。选哪个由宿主把界面语言映射成 `zh-Hans` 后调用 SDK 导出的选择函数决定，SDK 不接收也不保存界面语言。简体中文变体仍是展示元数据，不进入渲染、参数值或持久化。

**接受笔画声明（Accept Strokes Declaration）**:
Shader 对当前效果是否使用本层笔画的元数据声明，供宿主判断该层是否适合作为书写目标。它本身不改变渲染结果、不删除已有笔画，也不限制 Shader 读取笔画数据。

**内建声明（Built-in Declarations）**:
由 SDK 识别、描述动画需求、Pointer 依赖或笔画接受语义的源码声明。它们不属于各图层可编辑的自定义参数值集合。

**自定义参数（Custom Parameters）**:
由 Shader 声明、通过同名 WGSL 函数读取当前值的数值、开关或颜色参数。各图层的参数值独立，参数不等同于元数据块中的所有声明。

**参数定义（Parameter Definition）**:
源码对一个参数的名称、类型、默认值、取值范围及可选展示信息的声明。它由源码确定，不是 App 另行维护的一份设置；展示信息（`label` 与 `description`）可以是默认文本与简体中文变体。

**参数默认值（Parameter Default）**:
源码声明的参数初始值。它与用户在某个图层上调整后的当前值不同。

**参数当前值（Parameter Value）**:
具体图层材质当前生效、按参数名称保存的值。修改当前值不改写源码声明或默认值。

**Pointer 快照（Pointer Snapshot）**:
供 Shader 读取的单个实时设备输入状态，包含渲染像素位置、设备类别（鼠标 / 手写笔 / 触摸）、宿主报告的动作（无指针 / 悬停 / 接触 / 操作视图），以及这个指针的意图工具（工具类别与世界空间粗细）。书写与擦除不是动作，它们是「接触 + 工具」；工具是指针的属性而不是独立输入：换工具时指针不变，没有可跟踪指针时也没有工具可读。它独立于绘制交互，不进入笔画、编辑历史或文稿文件，也不是 CSS 光标样式。

**动画时间（Animation Time）**:
从零开始、可暂停和恢复的动画播放位置，不随文稿文件保存。它与系统时钟及编辑时间线独立。

**真实时间（Real Time）**:
按 Unix epoch 表达、随系统时钟变化的时间。它不因动画暂停而冻结，但读取时间本身不会触发渲染。

**前序图像（Previous Image）**:
当前图层之前的图层在本次合成中的累计结果。它不是当前图层上一帧的输出；跨帧持久数据保存在层持久缓冲中，不能借用前序图像。

**累计图像（Accumulated Image）**:
截至某个图层、包含该层处理结果的完整图像。后续图层以此作为前序图像继续处理。它描述合成顺序中的位置，不承诺内容是可视颜色；写入其他内容的数据层，其输出同样作为后续图层的输入。

**层持久缓冲（Layer Persistent Buffer）**:
由图层声明、供同一层跨帧读写的 GPU storage buffer；一层可以没有、只用像素缓冲或内存缓冲，或两份同时有。它不包含前序图层的内容，也不参与合成；这里的“持久”指内容跨帧留在 GPU 中，与文稿持久化不是同一概念。

**层持久像素缓冲（Layer Persistent Pixel Buffer）**:
按像素寻址的层持久缓冲：一格是一个像素，长度永远是当前画布，只能原地读写本像素。它不是图层纹理，也不能当纹理采样；画布尺寸变化时重新分配并从零开始。
_Avoid_: 图层纹理

**层持久内存缓冲（Layer Persistent Memory Buffer）**:
按 Shader 自己的索引寻址的层持久缓冲，元素个数不跟画布走，和画面没有空间关系。它本帧读上一半、写下一半，因此可以读到其他格子的上一帧值；这里的内存不是 CPU 内存，也不是文稿持久化。
_Avoid_: CPU 内存, 文稿持久化

**持久帧计数（Persistent Frame Count）**:
某一份层持久缓冲已经推进的帧数；像素缓冲和内存缓冲各自计数。零表示这一份刚被清空或刚分配，它不是动画时间、真实时间或编辑历史位置。

**参考几何（Reference Geometry）**:
按保存的点位置与半径确定的笔画几何，也是橡皮擦命中判断的依据。Shader 的加宽、发光或变形不会自动改变它。

**参考边界（Reference Bounds）**:
包含保存半径的笔画或绘制数据包围范围，可用于减少几何查询。它不限制 Shader 的输出范围，也不能代替笔画可见性判断。

**渲染几何（Render Geometry）**:
Shader 实际用于距离或覆盖计算的笔画形状，可以在参考几何基础上加宽或变形。它的视觉范围可以大于橡皮擦命中范围。

### 文稿文件

**文稿文件（Paper File）**:
一份文稿的可编辑序列化文件，包含文稿级信息及一个或多个图层的数据。它保存可恢复编辑历史的源数据，不是当前画面的截图，也不包含 App 工作区的文稿列表信息。把文稿写入它的过程称为文稿的持久化，与层持久缓冲的跨帧留存无关。

**图层块（Layer Chunk）**:
自包含的图层数据单元，可嵌入文稿文件或独立保存。文件协议以图层容器承载它，不应与容器内的单个物理数据块混淆。

**笔画数据（Stroke Data）**:
图层内恢复笔画与编辑历史所需的逻辑数据，包括点、笔画生命周期及时间线状态。持久化时由 PNTS、STRK 和描述块中的时间线状态共同表达。

**权威状态（Authoritative State）**:
恢复文稿语义所必需、且不能从其他已保存字段推导的数据。笔画位置、半径、生命周期和时间线位置属于权威状态，包围盒等派生缓存不属于。

**文稿容器（Paper Container）**:
文稿文件的外层容器，包含自己的固定头、容器描述块和多个图层容器。

**图层容器（Layer Container）**:
可独立保存和加载的图层子文件，包含自己的固定头、描述块及 PNTS、STRK 数据块。视图与时间线保存在描述块中，内部引用不依赖父文稿或其他图层。

**容器描述块（Descriptor Chunk）**:
每个容器的首个 payload，固定使用 JSON 编码，描述容器元数据及直接子 payload 的组织与语义。JSON 是它的编码方式，不是物理数据块头中的类型标记。

**物理数据块（Chunk）**:
容器中由长度前缀与后续 payload 组成的存储单元。前缀只表示 payload 长度，其用途由容器描述块确定。

**payload**:
物理数据块中不含长度前缀的有效载荷，可承载描述块、二进制笔画数据、图层容器或保留扩展数据。

**PNTS / STRK**:
分别保存点记录和笔画记录的紧凑二进制数据，由容器描述块映射到物理 payload。其字段布局由笔画编解码协议确定，时间线状态不存入这两类数据块。

**保留 payload（Reserved Payload）**:
由描述块的 `reserve.chunks` 显式声明、以物理索引和命名空间 ID 标识的不透明扩展载荷，读取方不解释其语义，且仅保留已声明的项供再次导出。它不能引用可编辑笔画、时间线或其他核心数据。

**文件版本（File Version）**:
容器固定头中的主、次版本，描述容器文件格式。它不等同于内部数据、材质或 Shader API 的版本。

**数据版本（Data Version）**:
描述块中为 PNTS 与 STRK 分别声明的记录格式版本。两类数据独立于容器文件格式版本。

**Material 版本（Material Version）**:
描述材质序列化字段和读取格式的版本。它与材质源码所声明的 Shader API 版本是独立维度。

**Shader API 版本（Shader API Version）**:
描述 Shader 源码所依赖的类型、函数及声明语义的接口版本。Shader API 不兼容与文稿容器格式无效是不同的问题。
