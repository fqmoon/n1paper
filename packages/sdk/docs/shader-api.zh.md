[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader 编写指南（API v21）

本文是英文规范的中文译文，可能滞后于英文原文；语义冲突以 `shader-api.md` 为准。

Shader 使用 WGSL 编写，决定当前图层如何绘制笔画、背景或图像效果。在 Shader Editor 中编辑源码后，点击“应用”查看结果；编译错误会显示行号和原因。本文描述 API 的语义与约束，只给出说明用的短片段，不提供可整段粘贴的完整 Shader。

## 从最小 Shader 开始

必须提供名为 `n1_fragment_main` 的 fragment 入口，并返回 `@location(0) vec4f` 颜色。系统提供顶点阶段、数据类型和 `n1_*` 函数，不需要自行声明它们。

```wgsl
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    return n1_previous_color(position.xy);
}
```

这个示例原样保留前面图层的图像。Shader 对整个画面逐像素执行；它负责生成“前面图层 + 当前效果”的完整颜色。第一个图层读取到的是透明图像。

仅返回当前笔画颜色，会覆盖前面图层。需要保留前面内容的位置应返回 previous color；返回 `vec4f(0.0)` 会将该位置变为透明。背景 Shader 也是普通图层的 Shader，图层顺序会影响叠加结果。

## 像素、UV 与文稿坐标

Shader 会遇到三种尺寸空间：

- **渲染像素**：渲染目标的实际像素尺寸，由 `n1_resolution()` 返回。入口参数 `position.xy` 与 `n1_pointer().position` 都使用这个空间，原点在左上角，X 向右、Y 向下。
- **CSS 像素**：画布在页面中显示的尺寸，由 `n1_css_resolution()` 返回，同样按 X/Y 排列。两者的比例由渲染倍率决定；画布没有可用布局尺寸时（例如尚未挂载到页面），CSS 尺寸与渲染尺寸相同，按 1:1 处理。
- **文稿坐标（world space）**：笔画位置与半径使用这个空间，由 `n1_viewer()` 描述。

UV 可用 `position.xy / n1_resolution()` 得到。

笔画位置与半径使用 world-space 坐标。`n1_viewer()` 的 `x`、`y` 是视图原点，`zoom` 是缩放倍率。像素坐标换算为文稿坐标：

```wgsl
let resolution = n1_resolution();
let viewer = n1_viewer();
let world_position = position.xy / vec2f(resolution.x, -resolution.x)
    / viewer.zoom + vec2f(viewer.x, viewer.y);
let pixel_size = 1.0 / (resolution.x * viewer.zoom);
```

X 和 Y 都按画面宽度归一化；world Y 向上。`pixel_size` 是一个渲染像素对应的 world-space 长度。使用 world-space 尺寸的图形随文稿缩放；使用 `pixel_size` 设置宽度，可以维持固定的渲染像素宽度，但会随渲染倍率变化。

### 使用 CSS 像素保持显示尺寸

希望图形在页面上的显示大小稳定时，改用 CSS 像素。渲染像素与 CSS 像素的比例可能在两轴上不同，因此先把偏移按轴分别换算，再求长度：

```wgsl
let delta_css = (position.xy - n1_pointer().position)
    * n1_css_resolution() / n1_resolution();
let distance_css = length(delta_css);
```

反向换算（CSS 像素换算为渲染像素）使用 `n1_resolution() / n1_css_resolution()`。半径、线条厚度、柔化范围都应在同一个空间内计算，否则图形会随渲染倍率变形。画布布局变化并完成尺寸更新后，新尺寸才对 Shader 可见。

## 颜色与叠加

在元数据块中声明 `n1_param_color color #000000FF`，即可通过生成的 `n1_param_color()` 读取非预乘 RGBA，范围为 `[0, 1]`。它不是固定 API；Shader 可使用其他参数名称，也可完全不声明颜色。previous color 和入口返回值使用**预乘 alpha**：RGB 已乘以 alpha。例如半透明红色应返回 `vec4f(0.5, 0.0, 0.0, 0.5)`。

将一个颜色覆盖到 previous color 上时，先按 coverage 计算 alpha，再进行 src-over 合成：

```wgsl
let color = n1_param_color();
let source_alpha = color.a * coverage;
let source = vec4f(color.rgb * source_alpha, source_alpha);
return source + previous * (1.0 - source_alpha);
```

`coverage` 表示当前效果的覆盖程度，取值为 `[0, 1]`。coverage 为 0 时，结果保留 previous color。系统不会在返回值上再次自动叠加前面图层。

要在文稿原点画一个半径 0.05 world unit 的圆盘，先用 `n1_viewer()` 把像素坐标换算到 world 坐标、用 `1.0 / (resolution.x * viewer.zoom)` 得到像素尺寸，再以 `length(world_position) - 0.05` 求距离，把距离除以像素尺寸得到约 1px 的 AA。

## 读取并绘制笔画

笔画数据属于当前图层。`n1_stroke_count()` 返回可访问的笔画数；索引有效范围是 `0` 到数量减一。通过 `n1_stroke(index)` 取得笔画句柄，再读取其连续的 Point 区间。

每个 Point 只有 `position: vec2f` 与 `radius: f32`。半径是已经计算好的 world-space 半径；Shader 无法读取原始压力、倾角、方向、采样时间、速度或逐点颜色。

遍历时必须按生命周期过滤可见笔画：

```wgsl
let timeline = n1_timeline_position();
let visible = n1_stroke_created_at(stroke) <= timeline
    && timeline < n1_stroke_erased_at(stroke);
```

`n1_stroke_erased_at()` 已包含擦除预览的有效状态。使用上述条件即可让撤销、重做和擦除预览正确影响绘制；不能假定所有可访问笔画都可见。

遍历所有可访问笔画、逐段求到 Point 线段的距离并取最小值即可绘制变宽笔画；一个 Point 的笔画只画圆盘。距离场用 `fwidth()` 定 AA 宽度，笔画很多时每个像素都要遍历全部线段，开销随之上升。

上述写法直接使用保存的 Point 半径。如需让笔画的最小几何宽度为 1px，可对读取到的 Point 构造局部副本 `N1Point(point.position, max(point.radius, 0.5 * pixel_size))`，再传入距离函数。

`fwidth` 使用相邻 fragment 的导数，调用前不要根据像素位置提前 return 或 discard。AA 会让几何边界外的像素也获得部分 coverage；裁剪时需要留出边缘空间。

`n1_stroke_bounds()` 返回单笔画的参考 AABB，`n1_draw_bounds()` 返回当前绘制数据的整体参考 AABB；`min`、`max` 使用 world unit，已包含保存半径。它们可用于跳过远处的几何查询，但不限制 Shader 输出位置；如果加宽、发光或偏移，需要自行扩张查询范围。查询范围只需覆盖效果自己的范围：更远的位置不必求出真实距离，只要让这些位置读作「没有贡献」即可，于是远处的几何可以成段跳掉。空笔画集合时优先用 `n1_stroke_count()` 判断，边界不能代替可见性过滤。

橡皮擦按保存的 Point 位置与半径判断命中，命中后擦除整条笔画。Shader 加宽、发光或变形只改变视觉效果，不改变命中范围。

## 处理前面图层的图像

`n1_previous_color(position.xy)` 读取当前像素的 previous color，越界坐标会被限制到图像边缘。`n1_sample_previous(uv)` 使用线性过滤采样，UV 原点也在左上角，越界时保持边缘颜色。

例如将前面图层的图像水平镜像：

```wgsl
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let uv = position.xy / n1_resolution();
    return n1_sample_previous(vec2f(1.0 - uv.x, uv.y));
}
```

previous image 只含前面图层的本次累计结果，不是当前图层上一帧的图像；不能用它保存跨帧状态。调整图层顺序会改变输入图像，也会改变 `n1_layer_index()` 返回的零基序号。这个序号不是永久图层标识。

## 持久缓冲（跨帧状态）

需要跨帧保存累积值或数据表时，在元数据块中声明层持久缓冲。像素缓冲和内存缓冲是两个名字，各写一行。只写一个名字就是那一份。同一个名字不能写两行。

```text
n1_persist_pixel <type> canvas
n1_persist_memory <type> <count>
```

- `n1_persist_pixel` 声明层持久像素缓冲。值只能是 `canvas`：一格是一个像素，长度永远是渲染宽 × 高，按像素寻址，只能原地读写。它是缓冲，不是图层纹理，也不能当纹理采样。
- `n1_persist_memory` 声明层持久内存缓冲。值是元素个数，不跟画布走，按自己的索引寻址，和纹理没有空间关系。这里的内存不是 CPU 内存，也不是把文稿写入文件。内存缓冲始终分成前后两半：本帧读上一半，写下一半，整帧成功后才交换。因此可以读其他格子，读到的都是上一帧的值。
- 这些声明不生成参数控件，也不占自定义参数名额。未声明的图层不分配持久缓冲。
- 声明持久缓冲不改变动画调度：本层是否每帧持续重绘仍由持续动画声明决定，详见后面的“暂停与重置”。

### 元素类型与布局

| 类型 | 每个元素字节 | 说明 |
| --- | --- | --- |
| `f32` / `u32` / `i32` | 4 | 标量 |
| `vec2f` / `vec2u` | 8 | 二分量 |
| `vec4f` / `vec4u` | 16 | 四分量 |

元素步长由类型决定，缓冲大小是元素个数 × 步长。分量都是 32 位，没有 16 位限制，`f32` 的 24 位尾数足以支撑长时间累积。像素缓冲按行主序排列，索引为 `y * width + x`；它不能过采样器，需要插值时必须自行计算。内存缓冲没有这个空间关系，索引用自己的编号。

像素缓冲的长度等于渲染目标的宽 × 高。画布尺寸变化时重新分配并从零开始，旧像素不会按左上角拷进新缓冲。内存缓冲的元素个数与画布无关，画布缩放不重建它。

### 读取与写入

声明了哪一份，就只有那一份的函数。一个帧号不能同时代表两份缓冲。

| 函数 | 返回值与用途 |
| --- | --- |
| `n1_persist_pixel_read` / `n1_persist_pixel_write` | 读写像素缓冲，元素类型是 `n1_persist_pixel` 那一行 |
| `n1_persist_pixel_frame()` | `u32`，像素缓冲自己的帧计数；0 表示这一份刚被清空或刚分配 |
| `n1_persist_pixel_index(pixel_position: vec2f)` | `u32`，像素缓冲的行主序索引；把像素坐标限制到画布内后返回 `y * width + x` |
| `n1_persist_memory_read` / `n1_persist_memory_write` | 读写内存缓冲，元素类型是 `n1_persist_memory` 那一行 |
| `n1_persist_memory_frame()` | `u32`，内存缓冲自己的帧计数；0 表示这一份刚被清空或刚分配 |

越界访问遵循 robust buffer access：越界读返回该元素类型的零值（`f32` 为 `0.0`，`vec4f` 为 `vec4f(0.0)`），越界写被静默丢弃。索引是 `u32`，不要用负数或浮点数索引。

### 原地读写

像素缓冲始终原地读写。本调用只能可靠地读写自己负责的像素。读取其他像素的结果是未定义的（存在竞态），不要依赖。逐像素独立的累积由 `n1_persist_pixel_index` 取得本像素的单元，读出旧值、加上本帧增量后写回同一个单元。样本该不该继续累积由 Shader 自己判断，不要拿帧号当权重。

### 读取其他格子

只适用于内存缓冲。本帧从上一帧的结果读取，写入本帧的结果；只有整帧成功提交后才交换。因此可以安全地读取其他单元：读任意单元都取上一帧的值，写只写本调用负责的单元。邻域类计算因此成立——例如每帧把自己的单元设为上一帧若干邻居的平均值。

内存缓冲不提供像素索引函数，需要自行把单元编号换算成索引。像 `n1_persist_memory f32 256` 这样长度固定的数据表就用它。它始终占两倍元素个数的存储。

### 写入与 `discard`

`discard` 不会终止当前调用：它把调用降级为 helper invocation，之后的持久缓冲写入可能被抑制，但某些平台在采样率下仍可能发生。需要在 `discard` 之后跳过写入时，必须在写入前显式 `return`，不要依赖 `discard` 阻止写入：

```wgsl
// discard 之后代码仍会继续执行；要跳过写入，先 return。
if (coverage <= 0.0) {
    discard;
    return vec4f(0.0);
}
n1_persist_pixel_write(index, accumulated);
```

### 暂停与重置

推进跟着本层的重绘走：每次本层被重绘时读上一份、写这一份，被声明的每一份帧号各自加一。输入完全不变时本层不会再被重绘，缓冲就停在原地，内容不会丢失；想让它每帧自己走下去（逐像素累积、收敛式效果），要另外声明持续动画。改动落在该层之后的图层时，本层不会重绘，缓冲同样不前进一步。全局暂停或帧率为 0 时不推进，恢复后从冻结处继续。像素缓冲看 `n1_persist_pixel_frame()`，内存缓冲看 `n1_persist_memory_frame()`。

视图、前序图像、参数、指针、启用、层序，以及源码变了但声明没变，都不清空任何一份，帧号也不因此归零。旧数据留还是丢，由 Shader 自己判断，例如把上一份采样条件记在内存缓冲里，把样本计数记在像素自己的分量里。

存储本身失效时，宿主把失效的那一份写成确定的零：第一次分配；某一份的元素类型或元素个数变了；像素缓冲因为画布尺寸变化而重新分配；像素缓冲原地写入的那一帧失败。画布尺寸变化不重新分配内存缓冲，也不把旧像素按左上角拷进新的像素缓冲。新分配写成零是分配，不是把旧内容判失效。像素缓冲被重新分配成零之后，不要把零值当成已经累积了很多样本。

内存缓冲渲染失败不交换、不推进帧号，下一帧从同一份结果重跑。像素缓冲原地写入无法回滚，失败帧清空像素缓冲并归零它的帧号。

## 读取 Pointer 输入

`n1_pointer()` 返回当前 Pointer 快照。Pointer 是与 Drawing 独立的实时输入，不是笔画、历史或文稿内容：它不进入撤销/重做、不随文稿保存，也不会改变画笔工具状态。

```wgsl
struct N1Pointer { position: vec2f, device: u32, action: u32, tool_type: u32, tool_size: f32 }
```

`tool_type` 与 `tool_size` 是这个指针此刻的意图工具与它的粗细，与位置、动作一起提供：有指针才有工具。

**快照只描述一个指针，而且是由宿主选中的那一个。** 多指如何归并成这一份快照属于宿主：SDK 不接收指针列表，不提供数量、第二指针位置、双指中心或间距。同一帧内所有图层读到同一份快照。

`position` 是渲染目标的像素坐标，原点在左上角，X 向右、Y 向下，可直接与 fragment 的 `position.xy` 比较。指针捕获或移出画布时坐标仍会更新，可能落在画布之外；不要假设它始终位于 `[0, n1_resolution()]` 之内。

`device` 是设备类别：

| 常量 | 值 | 设备 |
| --- | --- | --- |
| `N1_DEVICE_UNKNOWN` | `0u` | 未提供或无法识别的设备 |
| `N1_DEVICE_MOUSE` | `1u` | 鼠标 |
| `N1_DEVICE_PEN` | `2u` | 手写笔 |
| `N1_DEVICE_TOUCH` | `3u` | 触摸 |

`action` 由宿主报告，表示这个指针此刻在做什么。同一个时刻只有一档：

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `N1_ACTION_NONE` | `0u` | 没有可跟踪的指针，或宿主未报告 |
| `N1_ACTION_HOVER` | `1u` | 在画布上、可跟踪、未接触 |
| `N1_ACTION_CONTACT` | `2u` | 正在接触画布，落笔或被按下 |
| `N1_ACTION_VIEW` | `3u` | 正在平移或缩放视图 |

读动作就是一次比较，不需要再结合设备或按键判断：

```wgsl
let pointer = n1_pointer();
let hovering = pointer.action == N1_ACTION_HOVER;
let touching = pointer.action == N1_ACTION_CONTACT;
```

`CONTACT` 只说明正在接触，不区分这次接触是在书写还是在擦除：那属于工具，读 `tool_type`。接触的结果取决于当前工具——书写会新增笔画，擦除不会，它改的是已有笔画的有效区间，效果等同于这些笔画被写成 `n1_stroke_erased_at()` 已命中。因此擦除不需要、也不会产生属于它自己的笔画数据，遍历本层笔画时能直接看到正在擦除的那一段。

动作的边界：

- `NONE` 同时表示“没有指针”和“宿主未报告”。不要把它当成“指针存在但静止”。
- 宿主没有真正接受这次手势时不会进入 `CONTACT`：例如当前图层被禁用、或该图层不接受笔画，按下既不会产生笔画也不会擦除，动作停在 `NONE`。
- 停顿转橡皮之后动作仍是 `CONTACT`，变化的是 `tool_type`：从 `N1_TOOL_BRUSH` 变成 `N1_TOOL_ERASER`，这次变化由宿主主动发布，不需要等指针移动。
- `VIEW` 表示指针正在操作视图（平移、缩放），此时它不在书写也不在擦除。
- 这些取值是宿主对输入的描述，不是设备的物理状态。SDK 只承诺字段存在，不承诺不同宿主之间的判定完全一致；按它们做效果时，不要假设其它宿主有相同的悬停或接触规则。

默认快照为 `(0, 0, UNKNOWN, NONE, NONE, 0)`。输入被清除时 `action` 归零、工具归 `NONE`，而最后一次的 `position` 与 `device` 会被保留；因此不能把“坐标看起来有效”当作“指针仍然存在”，应依据 `action` 判断当前状态。画布渲染尺寸变化后，静止指针的坐标会按新尺寸重新换算，无需新的输入事件即可保持对齐。

Pointer 只在声明依赖后驱动重绘。在元数据块中声明内建依赖：

```text
/* @n1paper meta
n1_animation_pointer bool true
*/
```

`n1_animation_pointer` 缺省为 false，只接受 `true` / `false`；只有声明并提交为 `true` 的图层才会在 Pointer 快照变化时参与重绘。调用 `n1_pointer()` 本身不会触发刷新。它不生成画笔面板控件，也不占用自定义参数名额。

Pointer 更新合并到普通渲染帧：一帧使用最新快照，同一帧内所有图层读到同一个快照。暂停动画或帧率为 0 不会阻止 Pointer 触发重绘；Pointer 不是持续动画源，不增加持续刷新，也不会推进动画时间。输入停止后画面不再持续刷新。

## 读取工具意图

工具是指针的属性，不是与位置并列的第二个输入。`n1_pointer().tool_type` 与 `.tool_size` 给出指针此刻意图使用的工具及其粗细，随同一份快照提供——换工具时指针没动，位置与动作都不变；没有可跟踪指针时快照已被清除，也就没有工具可读。

`tool_type` 是工具类别：

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `N1_TOOL_NONE` | `0u` | 此刻没有工具 |
| `N1_TOOL_BRUSH` | `1u` | 书写工具 |
| `N1_TOOL_ERASER` | `2u` | 擦除工具 |

`tool_type` 描述工具的类别，不描述它此刻在做什么——“是否接触”属于 Pointer 的 `action`，不在这里重复。它报告的是**此刻的意图**，不是工具栏里的选中状态：鼠标右键按住、停顿转橡皮之后都是 `N1_TOOL_ERASER`。

`N1_TOOL_NONE` 表示宿主此刻没有工具概念，不是“宿主没有上报”。判断“有没有工具”只看 `tool_type`。

`tool_size` 是世界空间半径，与笔画本身使用同一个量纲。它是这次手势实际使用的值，在手势开始时锁定，中途改粗细不影响它。`tool_size` 只在 `tool_type` 不是 `NONE` 时有意义；不要拿它当“有没有工具”的判据——按 0 半径画圈或做除法会得到退化的结果。

读取工具只需要一次比较：

```wgsl
let eraser_intent = n1_pointer().tool_type == N1_TOOL_ERASER;
let color = select(draw_color, erase_color, eraser_intent);
```

工具随指针快照一起重绘，不需要第二个依赖开关：声明 `n1_animation_pointer` 的图层在快照变化时参与重绘。工具变化（切工具、改粗细、停顿转橡皮、按下与松开）发生在指针事件之外，由宿主重发一次当前快照，因此换工具同样会触发这一层重绘。

## 编写动画

持续变化的效果需要在 Shader 源码中声明持续动画；仅调用时间函数不会自动刷新画面。元数据块可以放在源码任意位置，例如放在入口函数之前：

```text
/* @n1paper meta
n1_animation_continuous bool true
*/
```

每份源码最多一个元数据块，首行去除两端空白后必须精确为 `/* @n1paper meta`，由 `*/` 结束。元数据块统一承载效果名称与说明、内建声明和自定义参数。旧的 `/* @n1paper params` 标记会报错，其中的声明不会生效。块内允许缩进、多空格、Tab、空行及 `//` 独立或行尾注释，不支持嵌套块注释。每个参数必须在同一行完整声明：

```text
<name> <type> <default> [key=value ...] [// inline comment]
```

| 参数 / API | 用法 |
|---|---|
| `n1_animation_continuous` / `n1_animation_continuous()` | 声明 `bool true` 或 `bool false`，缺省为 false；true 让效果在播放期间持续刷新 |
| `n1_animation_layer_switch_time` / `n1_animation_layer_switch_time()` | 声明 `f32` 非负秒数，缺省为 0；0 禁用切层过渡刷新 |
| `n1_animation_pointer` | 声明 `bool true` 或 `bool false`，缺省为 false；true 让图层在 Pointer 快照变化时参与重绘；没有同名读取函数 |

内建参数不接受 `control/min/max`。时长支持十进制及科学记数法，数值规范化为有限 f32；拒绝溢出及非零下溢到 0。

### 自定义参数

在元数据块中声明 `n1_param_*` 参数，可让用户在画笔面板中调整数值、开关或颜色。每行指定参数名称、类型和默认值。数值参数必须指定 `min` 和 `max`，`control` 可选：

```wgsl
/* @n1paper meta
    n1_param_ink color #000000FF control=color_picker
    n1_param_opacity f32 0.8 min=0 max=1 control=number
    n1_param_count i32 8 min=1 max=64
    n1_param_enabled bool true control=switch
*/
```

| 类型 | 默认值 | 可选 control | 缺省 control |
|---|---|---|---|
| `f32` | 有限 f32，允许负数和科学记数法 | `number` | `number` |
| `i32` | 十进制有符号 32-bit 整数 | `number` | `number` |
| `bool` | `true` / `false` | `switch` | `switch` |
| `color` | 严格 `#RRGGBBAA`，规范化为大写字符串 | `color_picker` | `color_picker` |

数值参数必须同时声明 `min` 和 `max`，并满足 `min <= default <= max`；`i32` 范围也必须是有效 i32。`control` 只决定生成式参数面板的控件选择，数值参数仅支持 `number` 且可省略，不改变值类型。名称遵循 WGSL 的 Unicode 标识符规则，保留原始码点，不做 Unicode normalization。属性顺序不限；未知或重复属性、多余字段、重复名称、非法名称和 API 名称冲突均报错。不支持跨行声明、表达式、group 或 step。参数行除 `label` 和 `description` 的双引号字符串外，不支持其他字符串；参数行不接受 `name=`（会报未知参数属性），`name` 只在效果元数据行上有效，见“声明效果名称与说明”。

`label` 可选，只改变参数面板上的显示名。加上 `label[zh-Hans]="…"` 可以声明简体中文变体，规则见“声明默认文本与简体中文变体”。内部标识符、生成的 WGSL 读取函数、存储键和导入导出都不变。写法是紧挨等号的双引号：`label="不透明度"`。引号内只允许字母（含汉字）、空格、连字符 `-` 和下划线 `_`。首尾空白会去掉；空字符串视为没有 `label`，显示名仍是去掉 `n1_param_` 前缀后的标识符。不支持单引号、数字、其他标点或转义。内建参数仍然不接受任何属性，包括 `label` 和 `description`。

`description` 可选，为参数提供一行帮助文本，用于参数面板的问号提示和控件说明。写法同样是紧挨等号的双引号：`description="控制笔画的不透明程度，数值越小越透明。"`。引号内允许数字、标点等普通文本，按原样保留，只去掉首尾空白；空字符串视为没有 `description`，不显示问号。它可以独立于 `label` 使用，不影响参数读取、默认值、取值范围和渲染语义。与 `label` 一样，`description` 也接受 `description[zh-Hans]="…"` 声明简体中文变体，标签规则相同。文本不能换行，不支持转义，因此不能包含双引号；`/*` 和 `*/` 会被当成注释标记，也不能出现在文本里。

```wgsl
n1_param_opacity f32 0.8 min=0 max=1 label="不透明-度_A" description="控制笔画的不透明程度，数值越小越透明。"
n1_param_ink color #000000FF label="墨水颜色" description="叠加到笔迹上的颜色, 非预乘 RGBA"
```

声明后，通过同名的 WGSL 无参函数读取当前值。例如上面的参数可用 `n1_param_ink()`、`n1_param_opacity()`、`n1_param_count()` 和 `n1_param_enabled()` 读取；返回类型分别为 `vec4f`、`f32`、`i32` 和 `bool`。颜色返回非预乘 RGBA，各分量在 `[0, 1]` 内。

颜色与其他参数一样，默认值由 Shader 自身声明。可以声明多个不同名称的颜色参数，也可以完全不声明颜色。每个图层的参数值独立；切换不同 Shader 源码后采用新声明的默认值，重复应用相同源码不会重置用户当前值。

每份 Shader 最多声明 256 个自定义参数。非法声明或编译错误会在 Editor 中显示行号和原因；修正前使用默认 Shader，画笔面板不显示失败 Shader 的参数控件。

`n1_animation_continuous()` 读取持续动画声明；判断是否暂停应使用 `n1_animation_rate()`。持续动画与切层过渡可以同时声明。若效果只在切层时变化，只需声明过渡时长，详见后面的“激活状态与过渡效果”。

`n1_animation_time()` 返回从 0 开始的动画时间，以微秒计，`x` 为低 32 位，`y` 为高 32 位。转换为秒可使用 `f32(time.y) * 4294.967296 + f32(time.x) * 0.000001`；由于 `f32` 精度有限，长时间运行后细微时间变化的精度会下降。

让覆盖率随动画时间做小幅正弦变化，就会得到覆盖在 previous color 上的呼吸效果。

动画暂停、帧率为 0、页面不可见或文稿无法渲染时，动画时间停止推进。恢复后从冻结位置继续，不补算停止期间；新建或成功加载文稿后从 0 开始。动画时间不随文稿文件保存。Pointer 变化仍会在暂停或帧率为 0 时触发普通重绘，详见前面的“读取 Pointer 输入”。

`n1_real_time()` 以相同的低/高位格式返回 Unix epoch 微秒时间，实际精度为毫秒，并随系统时钟调整。需要周期效果时应先对整数时间取模，避免把巨大的 epoch 值直接转换为 `f32` 而丢失短周期变化。真实时间独立于动画暂停，但 Shader 仍只在渲染时执行，不能靠真实时间函数触发刷新。

## 声明效果名称与说明

Shader 可以用一行元数据声明自己的显示名称和一行说明。界面在图层侧栏显示名称，并通过问号帮助呈现说明；这行只描述效果本身，不参与渲染、笔画判定、参数校验或模板识别。

写法是在元数据块内新增一行 `title`。旧的 `meta name="..." description="..."` 行会收到参数声明格式错误或未知参数名的诊断并整块回落，不做兼容。

```wgsl
/* @n1paper meta
title name="墨水晕染" description="让笔迹边缘柔化，并保留纸面纹理。"
n1_param_ink color #000000FF
*/
```

- `name` 与 `description` 都是可选属性，顺序不限；可以只写其中一个，也可以两者都写。只有 `description`、没有 `name` 是合法的：界面不显示名称，效果区那一行保持固定的「渲染效果」，与两者都未声明时一致。
- 裸 `title` 行（两个属性都不写）是合法的空操作，不改变任何显示，但它仍然占用下面的一行限额。
- 同一元数据块内至多一行 `title` 行；出现第二行 `title` 行会报错（duplicate title line），无论其中是否带属性、取值是否为空。
- `name` 只在 `title` 行上有效。参数行上的 `name=` 不是合法属性，会报未知参数属性，不会被忽略；参数行上的 `description` 保持原义，只描述单个控件。
- 取值是单行文本：去掉首尾空白，不支持转义和多行，不能包含双引号、`/*` 或 `*/`。去掉首尾空白后为空视为未声明。
- 声明属于展示元数据，不生成 WGSL 读取函数，不占参数名额，不进入参数值，也不改变渲染结果或动画调度。简体中文变体标签属于 Shader API v21；不带标签的声明行为与之前相同。
- `title` 行上的错误按元数据行报告，带行号并指明是 `title` 行，例如未闭合引号、闭引号后有多余文本、属性重复或未知属性；`title` 后紧跟 `=`（如 `title=1`、`title = 1`）同样按 `title` 行错误报告。
- 元数据块内出现任何诊断时，整份声明回落到默认值，名称和说明一起消失，界面回到固定文案「渲染效果」且不再显示问号；可恢复的 WGSL 编译失败保留已声明的名称和说明。

效果区说明该层参数的那一行显示名称：有名称时显示名称，没有名称时显示固定文案「渲染效果」；同时声明了说明时，名称之后带一个问号帮助，只有说明、没有名称时不出现问号。

## 声明默认文本与简体中文变体

四个展示文本——`title` 行上的效果 `name` 与 `description`，以及每个参数的 `label` 与 `description`——有各自的默认文本，并可另外声明简体中文变体。无标签的取值不带语言身份；Shader API 本身不持有语言状态，也不读取浏览器设置。宿主决定请求什么；SDK 只返回默认文本与 `zh-Hans` 变体。

唯一接受的标签是 `zh-Hans`，写在属性名后的方括号里：

```wgsl
/* @n1paper meta
title name="Ink Pen" name[zh-Hans]="水性笔" description="Draws this layer's strokes." description[zh-Hans]="绘制本层笔画。"
n1_param_ink color #000000FF label="Color" label[zh-Hans]="颜色" description="Stroke color and opacity." description[zh-Hans]="笔画的颜色与不透明度。"
*/
```

- `zh-Hans` 比较时不区分大小写（`[zh-hans]` 与 `[ZH-HANS]` 是同一个标签），产物字段固定为后缀 `_zh_hans`。不接受其他语言标签：`[zh]`、`[zh-CN]`、`[zh-Hans-CN]`、`[en]` 等一律报诊断，说明只支持 `zh-Hans`；方括号内为空的畸形属性名仍按普通语法或未知属性错误处理。
- 只有 `name`、`label` 和 `description` 接受标签；挂到 `control`、`min`、`max` 或内建声明上按未知或非法属性报错。
- 无标签的值是默认文本，但不必存在：一个字段可以只声明简体中文变体（`name[zh-Hans]="水性笔"`）。值为空视为未声明。
- 选择只有两级，且只读取精确字段：宿主请求 `zh-Hans`（忽略大小写）且该字段有非空简体中文变体时取该变体；否则取默认文本；默认文本不存在时该变体对所有读者生效。`zh-CN`、`zh-TW`、`zh` 以及字段后缀 `zh_hans` 都不是对 `zh-Hans` 的请求。
- 同一属性写两次 `zh-Hans` 是重复属性错误；大小写不同也算重复。
- 取值仍遵守该字段的规则：`label` 只允许字母（含汉字）、空格、连字符与下划线；`description` 是单行文本，不能包含双引号、`/*` 或 `*/`。带标签的值不例外。
- 这个标签仍属展示元数据。简体中文变体在 Shader API v21 加入：不生成 WGSL 读取函数，不占参数名额，不改变渲染、存储键或管线，无标签源码的行为与之前完全相同。
- 错误处理与元数据块其余部分一致：出现任何诊断都会让整份声明回落到默认值，因此一个写错或不支持的标签会连同效果名、说明与全部参数声明一起失效。

## 声明是否使用本层笔画

Shader 可以在元数据块中声明当前效果是否使用本层笔画，让书写界面知道该图层是否适合作为书写目标：

```wgsl
/* @n1paper meta
n1_layer_accept_strokes bool false
*/
```

声明缺省为 `true`，绘制笔画的 Shader 可以完全省略。`false` 表示当前效果不使用本层笔画，例如纸张、背景、标尺或 HUD 这类图像效果。使用这项标识的书写界面可据此隐藏该层的书写入口，并在用户尝试书写时提示并阻止笔画输入。

这条声明只是描述当前效果的元数据，不改变 Shader 的绘制结果：同一份源码加不加声明，渲染完全相同。它也不会删除或修改该图层已有的笔画，图层的顺序、启用状态、参数和 Shader 编辑都不受影响。

声明只接受 `bool true` 或 `bool false`，不接受 `control`、`min`、`max` 等属性。它不生成同名读取函数，也不占用自定义参数名额。元数据块仍然只有一份，需要和其他声明写在同一个块里；重复声明、缺失默认值、非法类型或属性按普通参数诊断规则报告行号和原因。

纸张、背景这类图像效果不读取笔画，应在元数据块中声明 `n1_layer_accept_strokes bool false`，再直接按像素位置返回底色。

如果效果需要读取本层笔画（`n1_stroke_count()`、`n1_stroke()` 等），保持缺省的 `true`。即使声明为 `false`，这些函数仍然可以读取该层的笔画；这项声明不限制笔画访问。Shader 作者应让声明与效果一致，以便书写界面正确选择书写目标。

## API 速查

以下类型和函数由系统提供。类型定义仅用于说明字段，不要重复粘贴声明到源码中。

```wgsl
struct N1Point { position: vec2f, radius: f32 }
struct N1Bounds { min: vec2f, max: vec2f }
struct N1Stroke { index: u32 }
struct N1Viewer { x: f32, y: f32, zoom: f32 }
struct N1Pointer { position: vec2f, device: u32, action: u32, tool_type: u32, tool_size: f32 }
```

| 函数 | 返回值与用途 |
| --- | --- |
| `n1_resolution()` | `vec2f`，渲染目标像素宽高 |
| `n1_css_resolution()` | `vec2f`，画布 CSS 像素宽高；无布局尺寸时与 `n1_resolution()` 相同 |
| `n1_viewer()` | `N1Viewer`，文稿视图原点与缩放 |
| `n1_pointer()` | `N1Pointer`，当前 Pointer 快照（像素坐标、设备类别、宿主报告的动作，以及意图工具） |
| `n1_layer_is_active()` | `bool`，当前图层是否为激活图层 |
| `n1_layer_state_changed_at()` | `vec2u`，当前层最近一次激活/失活时间，Unix epoch 微秒低/高位 |
| `n1_animation_continuous()` | `bool`，当前 Shader 声明的持续动画配置 |
| `n1_animation_layer_switch_time()` | `f32`，当前 Shader 声明的切层时长，单位秒 |
| `n1_animation_rate()` | `f32`，配置 FPS；不限帧率为 `-1.0`，暂停或 FPS 为 0 时为 `0.0` |
| `n1_layer_index()` | `u32`，当前图层在绘制顺序中的零基序号 |
| `n1_previous_color(pixel_position: vec2f)` | `vec4f`，按像素坐标读取预乘 previous color |
| `n1_sample_previous(uv: vec2f)` | `vec4f`，按 UV 线性采样预乘 previous color |
| `n1_persist_pixel_read` / `n1_persist_pixel_write` | 声明像素缓冲时读写它的一个元素 |
| `n1_persist_pixel_frame()` | `u32`，像素缓冲的帧计数；0 表示刚被清空或刚分配 |
| `n1_persist_pixel_index(pixel_position: vec2f)` | `u32`，像素缓冲的行主序索引 |
| `n1_persist_memory_read` / `n1_persist_memory_write` | 声明内存缓冲时读写它的一个元素 |
| `n1_persist_memory_frame()` | `u32`，内存缓冲的帧计数；0 表示刚被清空或刚分配 |
| `n1_stroke_count()` | `u32`，当前图层可访问的笔画数量 |
| `n1_stroke(index: u32)` | `N1Stroke`，取得笔画句柄 |
| `n1_stroke_point_begin(stroke: N1Stroke)` | `u32`，笔画首个 Point 的索引 |
| `n1_stroke_point_count(stroke: N1Stroke)` | `u32`，笔画 Point 数量 |
| `n1_point(index: u32)` | `N1Point`，读取位置与半径 |
| `n1_stroke_bounds(stroke: N1Stroke)` | `N1Bounds`，包含保存半径的笔画参考边界 |
| `n1_draw_bounds()` | `N1Bounds`，当前绘制数据的整体参考边界 |
| `n1_stroke_created_at(stroke: N1Stroke)` | `u32`，笔画创建的历史位置 |
| `n1_stroke_erased_at(stroke: N1Stroke)` | `u32`，笔画有效擦除的历史位置，含擦除预览 |
| `n1_timeline_position()` | `u32`，当前历史位置；与微秒时间不同 |
| `n1_real_time()` | `vec2<u32>`，真实时间的微秒低/高位 |
| `n1_animation_time()` | `vec2<u32>`，动画时间的微秒低/高位 |

自定义类型、函数和变量请使用自己的名字。`N1*` 与 `n1_*` 是系统保留命名空间，入口 `n1_fragment_main` 除外；不要依赖 `n1_internal_*`，也不要自行声明 `@group` / `@binding` GPU 资源。使用 `n1_internal_*` 命名空间中的名称或自行声明 `@group` / `@binding` 资源时，Shader 编辑器会显示警告，但不会阻止编译。

## 激活状态与过渡效果

用 `n1_layer_is_active()` 判断当前图层是否激活，`n1_layer_state_changed_at()` 读取它最近一次激活或失活的时间。重复激活当前图层不会重新计时；快速切层时，以最近一次变化为准。重排后图层序号会改变，状态变化时间仍属于原图层。新建或导入的图层时间为 0，应直接显示稳定外观。

切层过渡使用 `n1_real_time()` 计算经过的时间。声明 `n1_animation_layer_switch_time` 后，SDK 会在切层后的指定时长内刷新画面；Shader 仍需自行计算并绘制过渡效果。默认笔画 Shader 使用 0.3 秒的过渡。

`n1_animation_rate()` 返回配置的 FPS，不是实测帧率；不限帧率时为 `-1.0`，暂停或 FPS 为 0 时为 `0.0`。为 0 时应直接绘制稳定外观。过渡按真实时间计时，暂停或页面隐藏不会冻结它；恢复后可能已经结束，调整动画时间也不会改变过渡进度。

切层过渡用 `n1_real_time()` 减去 `n1_layer_state_changed_at()` 得到已过时间；按 `n1_animation_layer_switch_time()` 做 `smoothstep`，把结果乘进颜色的 alpha，就能在切层后的一段时间内改变透明度；用于笔画时把 opacity 乘入笔画 coverage 对应的 alpha。

