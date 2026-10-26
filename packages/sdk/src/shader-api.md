[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader 编写指南（API v17）

Shader 使用 WGSL 编写，决定当前图层如何绘制笔画、背景或图像效果。在 Shader Editor 中编辑源码后，点击“应用”查看结果；编译错误会显示行号和原因。下面的完整示例可以直接粘贴到编辑器中应用，分别替换当前图层的 Shader。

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

下面的示例自行声明 `n1_param_color color #000000FF`，通过生成的 `n1_param_color()` 读取非预乘 RGBA，范围为 `[0, 1]`。它不是固定 API；Shader 可使用其他参数名称，也可完全不声明颜色。previous color 和入口返回值使用**预乘 alpha**：RGB 已乘以 alpha。例如半透明红色应返回 `vec4f(0.5, 0.0, 0.0, 0.5)`。

将一个颜色覆盖到 previous color 上时，先按 coverage 计算 alpha，再进行 src-over 合成：

```wgsl
let color = n1_param_color();
let source_alpha = color.a * coverage;
let source = vec4f(color.rgb * source_alpha, source_alpha);
return source + previous * (1.0 - source_alpha);
```

`coverage` 表示当前效果的覆盖程度，取值为 `[0, 1]`。coverage 为 0 时，结果保留 previous color。系统不会在返回值上再次自动叠加前面图层。

下面是一个完整示例：在文稿原点绘制半径为 0.05 world unit 的圆盘，使用自定义颜色参数，并对边缘做约 1px 的 AA。

```wgsl
/* @n1paper meta
n1_param_color color #000000FF
*/

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let world_position = position.xy / vec2f(resolution.x, -resolution.x)
        / viewer.zoom + vec2f(viewer.x, viewer.y);
    let pixel_size = 1.0 / (resolution.x * viewer.zoom);
    let distance = length(world_position) - 0.05;
    let coverage = clamp(0.5 - distance / pixel_size, 0.0, 1.0);
    let color = n1_param_color();
    let alpha = color.a * coverage;
    let previous = n1_previous_color(position.xy);
    return vec4f(color.rgb * alpha, alpha) + previous * (1.0 - alpha);
}
```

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

下面的完整示例绘制单点圆盘及连接相邻 Point 的变宽圆头线段。可修改半径或 coverage 公式来改变笔画外观。它仅使用公开 API，逐段遍历，适合学习与少量笔画；大量笔画时每个像素都遍历全部线段会比较慢。

```wgsl
/* @n1paper meta
n1_param_color color #000000FF
*/

fn disk_distance(p: vec2f, point: N1Point) -> f32 {
    return length(p - point.position) - point.radius;
}

fn segment_distance(p: vec2f, first: N1Point, second: N1Point) -> f32 {
    let segment = second.position - first.position;
    let h = length(segment);
    let r0 = first.radius;
    let r1 = second.radius;
    if (h <= 1e-6 || abs(r0 - r1) >= h) {
        if (r1 > r0) { return disk_distance(p, second); }
        return disk_distance(p, first);
    }
    let tangent = segment / h;
    let normal = vec2f(-tangent.y, tangent.x);
    let offset = p - first.position;
    let local = vec2f(dot(offset, tangent), abs(dot(offset, normal)));
    let b = (r0 - r1) / h;
    let a = sqrt(1.0 - b * b);
    let k = a * local.x - b * local.y;
    if (k < 0.0) { return length(local) - r0; }
    if (k > a * h) { return length(local - vec2f(h, 0.0)) - r1; }
    return b * local.x + a * local.y - r0;
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let resolution = n1_resolution();
    let viewer = n1_viewer();
    let world_position = position.xy / vec2f(resolution.x, -resolution.x)
        / viewer.zoom + vec2f(viewer.x, viewer.y);
    let pixel_size = 1.0 / (resolution.x * viewer.zoom);
    let timeline = n1_timeline_position();
    var distance = 1e10;
    for (var i = 0u; i < n1_stroke_count(); i++) {
        let stroke = n1_stroke(i);
        if (n1_stroke_created_at(stroke) > timeline
            || n1_stroke_erased_at(stroke) <= timeline) { continue; }
        let begin = n1_stroke_point_begin(stroke);
        let count = n1_stroke_point_count(stroke);
        if (count == 1u) {
            distance = min(distance, disk_distance(world_position, n1_point(begin)));
        }
        for (var j = 0u; j + 1u < count; j++) {
            distance = min(distance, segment_distance(
                world_position, n1_point(begin + j), n1_point(begin + j + 1u)));
        }
    }
    let aa_width = clamp(0.5 * fwidth(distance), 0.5 * pixel_size, pixel_size);
    let coverage = clamp(0.5 - distance / (2.0 * aa_width), 0.0, 1.0);
    let color = n1_param_color();
    let alpha = color.a * coverage;
    let previous = n1_previous_color(position.xy);
    return vec4f(color.rgb * alpha, alpha) + previous * (1.0 - alpha);
}
```

这个教学示例保留 Point 原有半径。如需让笔画的最小几何宽度为 1px，可对读取到的 Point 构造局部副本 `N1Point(point.position, max(point.radius, 0.5 * pixel_size))`，再传入距离函数。

`fwidth` 使用相邻 fragment 的导数，调用前不要根据像素位置提前 return 或 discard。AA 会让几何边界外的像素也获得部分 coverage；裁剪时需要留出边缘空间。

`n1_stroke_bounds()` 返回单笔画的参考 AABB，`n1_draw_bounds()` 返回当前绘制数据的整体参考 AABB；`min`、`max` 使用 world unit，已包含保存半径。它们可用于跳过远处的几何查询，但不限制 Shader 输出位置；如果加宽、发光或偏移，需要自行扩张查询范围。空笔画集合时优先用 `n1_stroke_count()` 判断，边界不能代替可见性过滤。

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

需要跨帧保存累积值或数据表时，在元数据块中声明一个层持久缓冲：

```text
n1_persist_elements <type> <count|canvas>
n1_persist_random_access bool false
```

- `n1_persist_elements` 出现即声明持久缓冲。`type` 是元素类型，`count` 是元素个数，或写 `canvas` 表示渲染宽 × 高。
- `n1_persist_random_access` 缺省为 `false`（原地模式）；写 `true` 进入 ping-pong 模式，允许读取其他单元。
- 两项都不生成参数控件，也不占自定义参数名额。未声明的图层不分配持久缓冲，行为与改造前完全一致。

### 元素类型与布局

| 类型 | 每个元素字节 | 说明 |
| --- | --- | --- |
| `f32` / `u32` / `i32` | 4 | 标量 |
| `vec2f` / `vec2u` | 8 | 二分量 |
| `vec4f` / `vec4u` | 16 | 四分量 |

元素步长由类型决定，缓冲大小是元素个数 × 步长。分量都是 32 位，没有 16 位限制，`f32` 的 24 位尾数足以支撑长时间累积。缓冲是线性的行主序数组，索引为 `y * width + x`；它不能过采样器，需要插值时必须自行计算。

`canvas` 长度等于渲染目标的宽 × 高，随渲染尺寸变化重新分配并从零开始；固定数字与画布无关，画布缩放不会重建它。

### 读取与写入

声明后可以使用：

| 函数 | 返回值与用途 |
| --- | --- |
| `n1_persist_read(index: u32)` | 返回声明的元素类型，读取一个元素 |
| `n1_persist_write(index: u32, value)` | 写入一个元素，参数类型即声明的元素类型 |
| `n1_persist_frame()` | `u32`，持久帧计数；0 表示缓冲刚被清空 |
| `n1_persist_index(pixel_position: vec2f)` | `u32`，仅在 `canvas` 长度时提供；把像素坐标限制到画布内后返回 `y * width + x` |

越界访问遵循 robust buffer access：越界读返回该元素类型的零值（`f32` 为 `0.0`，`vec4f` 为 `vec4f(0.0)`），越界写被静默丢弃。索引是 `u32`，不要用负数或浮点数索引。

### 原地模式（缺省）

原地模式只有一个缓冲，本调用只能可靠地读写自己负责的元素。读取其他元素的结果是未定义的（存在竞态），不要依赖。逐像素独立的累积使用这个模式：

```wgsl
/* @n1paper meta
title name="逐像素累积" description="逐帧把随机颜色累加到持久缓冲，并显示稳定平均值。"
n1_persist_elements vec4f canvas
*/

// 由像素坐标与帧号生成 [0, 1] 伪随机数；确定性来自整数哈希，不用硬件随机。
fn n1_example_random(seed: u32) -> f32 {
    var value = seed * 747796405u + 2891336453u;
    value = ((value >> ((value >> 28u) + 4u)) ^ value) * 277803737u;
    return f32((value >> 22u) ^ value) / 4294967295.0;
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = n1_persist_index(position.xy);
    let frame = n1_persist_frame();
    let seed = u32(position.x) * 1973u + u32(position.y) * 9277u + frame * 26699u;
    let sample = vec4f(
        n1_example_random(seed),
        n1_example_random(seed ^ 0x9e3779b9u),
        n1_example_random(seed ^ 0x85ebca6bu),
        1.0,
    );
    // 原地模式：读自己的元素，累加后再写回。
    let sum = n1_persist_read(index) + sample;
    n1_persist_write(index, sum);
    let average = sum / f32(frame + 1u);
    return vec4f(average.rgb * average.a, average.a);
}
```

### ping-pong 模式

声明 `n1_persist_random_access bool true` 后，本帧从上一帧的结果读取，写入本帧的结果；只有整帧成功提交后才交换。因此可以安全地读取其他单元：

```wgsl
/* @n1paper meta
title name="二维数据表扩散" description="用 ping-pong 持久缓冲维护一张与画布同尺寸的数据表，每帧向四邻域扩散。"
n1_persist_elements f32 canvas
n1_persist_random_access bool true
*/

fn n1_example_cell(position: vec2f) -> f32 {
    return n1_persist_read(n1_persist_index(position));
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let index = n1_persist_index(position.xy);
    let frame = n1_persist_frame();
    // 每帧在左上角注入脉冲；其余单元取上一帧四邻域的平均值。
    var value = 0.25 * (
        n1_example_cell(position.xy + vec2f(-1.0, 0.0))
        + n1_example_cell(position.xy + vec2f(1.0, 0.0))
        + n1_example_cell(position.xy + vec2f(0.0, -1.0))
        + n1_example_cell(position.xy + vec2f(0.0, 1.0))
    );
    if (frame == 0u && all(position.xy < vec2f(2.0, 2.0))) { value = 1.0; }
    // ping-pong：读上一帧，写本帧；提交成功后 SDK 才交换两张表。
    n1_persist_write(index, value);
    let gray = clamp(value, 0.0, 1.0);
    return vec4f(gray, gray, gray, 1.0);
}
```

固定长度（如 `n1_persist_elements f32 256`）与画布解耦，适合长度固定的数据表；此时不提供 `n1_persist_index()`，需要自行把单元编号换算成索引。

### 写入与 `discard`

`discard` 不会终止当前调用：它把调用降级为 helper invocation，之后的持久缓冲写入可能被抑制，但某些平台在采样率下仍可能发生。需要在 `discard` 之后跳过写入时，必须在写入前显式 `return`，不要依赖 `discard` 阻止写入：

```wgsl
// discard 之后代码仍会继续执行；要跳过写入，先 return。
if (coverage <= 0.0) {
    discard;
    return vec4f(0.0);
}
n1_persist_write(index, accumulated);
```

### 暂停与重置

持久缓冲是持续动画源：声明持久缓冲的层本身就是一个动态层，不需要再声明 `n1_animation_continuous`；全局暂停或帧率为 0 时不推进，恢复后从冻结处继续，`n1_persist_frame()` 因此反映实际推进次数。

以下情况会清空持久缓冲并把帧号归零：本层参数、源码、前序层内容变化，导入或切换文稿，启用状态切换，层序调整。重建起点落在该层之前即视为历史作废。**画布尺寸变化只重置 `canvas` 长度的缓冲**：固定长度缓冲与画布尺寸无关，resize 时保留内容与帧计数，既不重分配也不清零。指针变化不会无条件重置：只有声明了指针依赖的层，且本层指针输入变化时才按本层规则处理；上游指针层的变化已经由内容变化覆盖。

ping-pong 模式下渲染失败时不交换、不推进帧号，下一帧从同一份结果重跑；原地模式无法回滚，失败帧会清空缓冲并重置帧号。

## 读取 Pointer 输入

`n1_pointer()` 返回当前 Pointer 快照。Pointer 是与 Drawing 独立的实时输入，不是笔画、历史或文稿内容：它不进入撤销/重做、不随文稿保存，也不会改变画笔工具状态。

```wgsl
struct N1Pointer { position: vec2f, pointer_type: u32, buttons: u32, flags: u32 }
```

`position` 是渲染目标的像素坐标，原点在左上角，X 向右、Y 向下，可直接与 fragment 的 `position.xy` 比较。指针捕获或移出画布时坐标仍会更新，可能落在画布之外；不要假设它始终位于 `[0, n1_resolution()]` 之内。

`pointer_type` 使用设备常量：

| 常量 | 值 | 设备 |
| --- | --- | --- |
| `N1_POINTER_UNKNOWN` | `0u` | 未提供或无法识别的设备 |
| `N1_POINTER_MOUSE` | `1u` | 鼠标 |
| `N1_POINTER_PEN` | `2u` | 手写笔 |
| `N1_POINTER_TOUCH` | `3u` | 触摸 |

`buttons` 原样传递浏览器的 `PointerEvent.buttons` 位域，不压缩、不屏蔽高位，也不等同于 Drawing 工具状态。常见位：

| 位 | 值 | 含义 |
| --- | --- | --- |
| 0 | `1u` | 主按钮；笔尖接触 |
| 1 | `2u` | 次按钮；笔侧键 |
| 2 | `4u` | 辅助按钮（中键） |
| 3 / 4 | `8u` / `16u` | 后退 / 前进 |
| 5 | `32u` | 橡皮擦 |

未出现的位为 0，不同设备支持的位不同。判断接触应检查具体位，不要用 `buttons != 0u` 概括：

```wgsl
let buttons = n1_pointer().buttons;
let tip_down = (buttons & 1u) != 0u;
let side_down = (buttons & 2u) != 0u;
let eraser_down = (buttons & 32u) != 0u;
```

`flags` 是状态位域，目前只定义 HOVER：

| 位 | 常量 | 含义 |
| --- | --- | --- |
| 0 | `N1_POINTER_HOVER` | 仍可跟踪、非接触的悬停 |

HOVER 的精确语义：

- 鼠标：指针仍在画布上、仍可跟踪，且未按下任何按键（`buttons == 0u`）时为 1；按住按键时不产生 HOVER。
- 手写笔：指针仍在画布上、仍可跟踪，且主按钮位 `1u` 与橡皮擦位 `32u` 都未按下时为 1；侧键位 `2u` 不影响 HOVER，可与悬停共存。
- 触摸与 UNKNOWN 设备不产生 HOVER。
- 接触、移出画布、跟踪丢失或捕获意外结束时 HOVER 为 0。

默认快照为 `(0, 0, UNKNOWN, 0, 0)`。输入被清除时，`buttons` 与 `flags` 归零，而最后一次的 `position` 与 `pointer_type` 会被保留；因此不能把“坐标看起来有效”当作“指针仍然存在”，应依据 `flags` / `buttons` 判断当前状态。画布渲染尺寸变化后，静止指针的坐标会按新尺寸重新换算，无需新的输入事件即可保持对齐。

Pointer 只在声明依赖后驱动重绘。在元数据块中声明内建依赖：

```text
/* @n1paper meta
n1_animation_pointer bool true
*/
```

`n1_animation_pointer` 缺省为 false，只接受 `true` / `false`；只有声明并提交为 `true` 的图层才会在 Pointer 快照变化时参与重绘。调用 `n1_pointer()` 本身不会触发刷新。它不生成画笔面板控件，也不占用自定义参数名额。

Pointer 更新合并到普通渲染帧：一帧使用最新快照，同一帧内所有图层读到同一个快照。暂停动画或帧率为 0 不会阻止 Pointer 触发重绘；Pointer 不是持续动画源，不增加持续刷新，也不会推进动画时间。输入停止后画面不再持续刷新。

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

`label` 可选，只改变参数面板上的显示名，是固定文本，不参与语言选择或翻译。内部标识符、生成的 WGSL 读取函数、存储键和导入导出都不变。写法是紧挨等号的双引号：`label="不透明度"`。引号内只允许字母（含汉字）、空格、连字符 `-` 和下划线 `_`。首尾空白会去掉；空字符串视为没有 `label`，显示名仍是去掉 `n1_param_` 前缀后的标识符。不支持单引号、数字、其他标点或转义。内建参数仍然不接受任何属性，包括 `label` 和 `description`。

`description` 可选，为参数提供一行帮助文本，用于参数面板的问号提示和控件说明。写法同样是紧挨等号的双引号：`description="控制笔画的不透明程度，数值越小越透明。"`。引号内允许数字、标点等普通文本，按原样保留，只去掉首尾空白；空字符串视为没有 `description`，不显示问号。它可以独立于 `label` 使用，不影响参数读取、默认值、取值范围和渲染语义。文本不能换行，不支持转义，因此不能包含双引号；`/*` 和 `*/` 会被当成注释标记，也不能出现在文本里。

```wgsl
n1_param_opacity f32 0.8 min=0 max=1 label="不透明-度_A" description="控制笔画的不透明程度，数值越小越透明。"
n1_param_ink color #000000FF label="墨水颜色" description="叠加到笔迹上的颜色, 非预乘 RGBA"
```

声明后，通过同名的 WGSL 无参函数读取当前值。例如上面的参数可用 `n1_param_ink()`、`n1_param_opacity()`、`n1_param_count()` 和 `n1_param_enabled()` 读取；返回类型分别为 `vec4f`、`f32`、`i32` 和 `bool`。颜色返回非预乘 RGBA，各分量在 `[0, 1]` 内。

颜色与其他参数一样，默认值由 Shader 自身声明。可以声明多个不同名称的颜色参数，也可以完全不声明颜色。每个图层的参数值独立；切换不同 Shader 源码后采用新声明的默认值，重复应用相同源码不会重置用户当前值。

每份 Shader 最多声明 256 个自定义参数。非法声明或编译错误会在 Editor 中显示行号和原因；修正前使用默认 Shader，画笔面板不显示失败 Shader 的参数控件。

`n1_animation_continuous()` 读取持续动画声明；判断是否暂停应使用 `n1_animation_rate()`。持续动画与切层过渡可以同时声明。若效果只在切层时变化，只需声明过渡时长，详见后面的“激活状态与过渡效果”。

`n1_animation_time()` 返回从 0 开始的动画时间，以微秒计，`x` 为低 32 位，`y` 为高 32 位。转换为秒可使用 `f32(time.y) * 4294.967296 + f32(time.x) * 0.000001`；由于 `f32` 精度有限，长时间运行后细微时间变化的精度会下降。

下面的完整示例使用图层颜色覆盖一层轻微的呼吸效果：

```wgsl
/* @n1paper meta
n1_animation_continuous bool true
n1_param_color color #000000FF
*/

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let time = n1_animation_time();
    let seconds = f32(time.y) * 4294.967296 + f32(time.x) * 0.000001;
    let coverage = 0.15 + 0.1 * sin(seconds * 2.0);
    let color = n1_param_color();
    let alpha = color.a * coverage;
    let previous = n1_previous_color(position.xy);
    return vec4f(color.rgb * alpha, alpha) + previous * (1.0 - alpha);
}
```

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
- 声明属于展示元数据，不生成 WGSL 读取函数，不占参数名额，不进入参数值，也不改变渲染结果、动画调度或 Shader API 版本。
- `title` 行上的错误按元数据行报告，带行号并指明是 `title` 行，例如未闭合引号、闭引号后有多余文本、属性重复或未知属性；`title` 后紧跟 `=`（如 `title=1`、`title = 1`）同样按 `title` 行错误报告。
- 元数据块内出现任何诊断时，整份声明回落到默认值，名称和说明一起消失，界面回到固定文案「渲染效果」且不再显示问号；可恢复的 WGSL 编译失败保留已声明的名称和说明。

效果区说明该层参数的那一行显示名称：有名称时显示名称，没有名称时显示固定文案「渲染效果」；同时声明了说明时，名称之后带一个问号帮助，只有说明、没有名称时不出现问号。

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

下面的完整示例绘制一层固定纸张底色，不读取任何笔画数据，因此声明 `false`：

```wgsl
/* @n1paper meta
n1_layer_accept_strokes bool false
*/

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let uv = position.xy / n1_resolution();
    let paper = mix(vec3f(0.97, 0.96, 0.92), vec3f(0.90, 0.88, 0.82), uv.y);
    return vec4f(paper, 1.0);
}
```

如果效果需要读取本层笔画（`n1_stroke_count()`、`n1_stroke()` 等），保持缺省的 `true`。即使声明为 `false`，这些函数仍然可以读取该层的笔画；这项声明不限制笔画访问。Shader 作者应让声明与效果一致，以便书写界面正确选择书写目标。

## API 速查

以下类型和函数由系统提供。类型定义仅用于说明字段，不要重复粘贴声明到源码中。

```wgsl
struct N1Point { position: vec2f, radius: f32 }
struct N1Bounds { min: vec2f, max: vec2f }
struct N1Stroke { index: u32 }
struct N1Viewer { x: f32, y: f32, zoom: f32 }
struct N1Pointer { position: vec2f, pointer_type: u32, buttons: u32, flags: u32 }
```

| 函数 | 返回值与用途 |
| --- | --- |
| `n1_resolution()` | `vec2f`，渲染目标像素宽高 |
| `n1_css_resolution()` | `vec2f`，画布 CSS 像素宽高；无布局尺寸时与 `n1_resolution()` 相同 |
| `n1_viewer()` | `N1Viewer`，文稿视图原点与缩放 |
| `n1_pointer()` | `N1Pointer`，当前 Pointer 快照（像素坐标、设备、按钮、flags） |
| `n1_layer_is_active()` | `bool`，当前图层是否为激活图层 |
| `n1_layer_state_changed_at()` | `vec2u`，当前层最近一次激活/失活时间，Unix epoch 微秒低/高位 |
| `n1_animation_continuous()` | `bool`，当前 Shader 声明的持续动画配置 |
| `n1_animation_layer_switch_time()` | `f32`，当前 Shader 声明的切层时长，单位秒 |
| `n1_animation_rate()` | `f32`，配置 FPS；不限帧率为 `-1.0`，暂停或 FPS 为 0 时为 `0.0` |
| `n1_layer_index()` | `u32`，当前图层在绘制顺序中的零基序号 |
| `n1_previous_color(pixel_position: vec2f)` | `vec4f`，按像素坐标读取预乘 previous color |
| `n1_sample_previous(uv: vec2f)` | `vec4f`，按 UV 线性采样预乘 previous color |
| `n1_persist_read(index: u32)` | 声明的元素类型；读取持久缓冲的一个元素（需先声明 `n1_persist_elements`） |
| `n1_persist_write(index: u32, value)` | 写入持久缓冲的一个元素（需先声明） |
| `n1_persist_frame()` | `u32`，持久帧计数；0 表示缓冲刚被清空（需先声明） |
| `n1_persist_index(pixel_position: vec2f)` | `u32`，`canvas` 长度的行主序索引（需先声明） |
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

自定义类型、函数和变量请使用自己的名字。`N1*` 与 `n1_*` 是系统保留命名空间，入口 `n1_fragment_main` 除外；不要依赖 `n1_internal_*`，也不要自行声明 `@group` / `@binding` GPU 资源。


## 激活状态与过渡效果

用 `n1_layer_is_active()` 判断当前图层是否激活，`n1_layer_state_changed_at()` 读取它最近一次激活或失活的时间。重复激活当前图层不会重新计时；快速切层时，以最近一次变化为准。重排后图层序号会改变，状态变化时间仍属于原图层。新建或导入的图层时间为 0，应直接显示稳定外观。

切层过渡使用 `n1_real_time()` 计算经过的时间。声明 `n1_animation_layer_switch_time` 后，SDK 会在切层后的指定时长内刷新画面；Shader 仍需自行计算并绘制过渡效果。默认笔画 Shader 使用 0.3 秒的过渡。

`n1_animation_rate()` 返回配置的 FPS，不是实测帧率；不限帧率时为 `-1.0`，暂停或 FPS 为 0 时为 `0.0`。为 0 时应直接绘制稳定外观。过渡按真实时间计时，暂停或页面隐藏不会冻结它；恢复后可能已经结束，调整动画时间也不会改变过渡进度。

以下完整示例在切层后用 0.3 秒改变全屏颜色的透明度，同时保留 previous color。修改元数据块中的时长即可调整过渡速度；用于笔画时，将 `opacity` 乘入笔画 coverage 对应的 alpha。

```wgsl
/* @n1paper meta
n1_animation_layer_switch_time f32 0.3
n1_param_color color #000000FF
*/

fn elapsed_seconds(now: vec2u, since: vec2u) -> f32 {
    // 系统时钟回拨时夹到零；先进行完整整数减法，再转换为浮点秒。
    if (now.y < since.y || (now.y == since.y && now.x < since.x)) {
        return 0.0;
    }
    let borrow = select(0u, 1u, now.x < since.x);
    let low = now.x - since.x;
    let high = now.y - since.y - borrow;
    return f32(high) * 4294.967296 + f32(low) * 0.000001;
}

@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let is_active = n1_layer_is_active();
    var opacity = select(0.4, 1.0, is_active);
    let changed_at = n1_layer_state_changed_at();
    let duration = n1_animation_layer_switch_time();
    if (n1_animation_rate() != 0.0 && duration > 0.0 && any(changed_at != vec2u(0u))) {
        let elapsed = elapsed_seconds(n1_real_time(), changed_at);
        let t = smoothstep(0.0, duration, elapsed);
        opacity = select(mix(1.0, 0.4, t), mix(0.4, 1.0, t), is_active);
    }
    let previous = n1_previous_color(position.xy);
    let color = n1_param_color();
    let alpha = color.a * opacity;
    return vec4f(color.rgb * alpha, alpha) + previous * (1.0 - alpha);
}
```
