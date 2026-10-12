[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader 编写指南（API v12）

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

入口参数 `position.xy` 是渲染目标的像素坐标，原点在左上角，X 向右、Y 向下。`n1_resolution()` 返回像素宽高，UV 可用 `position.xy / n1_resolution()` 得到。

笔画位置与半径使用 world-space 坐标。`n1_viewer()` 的 `x`、`y` 是视图原点，`zoom` 是缩放倍率。像素坐标换算为文稿坐标：

```wgsl
let resolution = n1_resolution();
let viewer = n1_viewer();
let world_position = position.xy / vec2f(resolution.x, -resolution.x)
    / viewer.zoom + vec2f(viewer.x, viewer.y);
let pixel_size = 1.0 / (resolution.x * viewer.zoom);
```

X 和 Y 都按画面宽度归一化；world Y 向上。`pixel_size` 是一个渲染像素对应的 world-space 长度。使用 world-space 尺寸的图形随文稿缩放；使用 `pixel_size` 设置宽度，可以维持固定的屏幕像素宽度。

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
/* @n1paper params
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
/* @n1paper params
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

## 编写动画

持续变化的效果需要在 Shader 源码中声明持续动画；仅调用时间函数不会自动刷新画面。参数块可以放在源码任意位置，例如放在入口函数之前：

```text
/* @n1paper params
n1_animation_continuous bool true
*/
```

每份源码最多一个参数块，首行去除两端空白后必须精确为 `/* @n1paper params`，由 `*/` 结束。块内允许缩进、多空格、Tab、空行及 `//` 独立或行尾注释，不支持嵌套块注释。每个参数必须在同一行完整声明：

```text
<name> <type> <default> [key=value ...] [// inline comment]
```

| 参数 / API | 用法 |
|---|---|
| `n1_animation_continuous` / `n1_animation_continuous()` | 声明 `bool true` 或 `bool false`，缺省为 false；true 让效果在播放期间持续刷新 |
| `n1_animation_layer_switch_time` / `n1_animation_layer_switch_time()` | 声明 `f32` 非负秒数，缺省为 0；0 禁用切层过渡刷新 |

两个内建动画配置不接受 `control/min/max`。时长支持十进制及科学记数法，数值规范化为有限 f32；拒绝溢出及非零下溢到 0。

### 自定义参数声明（Schema）

API v12 支持解析 `n1_param_*` 自定义声明，通过 SDK 的 `scanShaderParameters(source)` 获得只读 `definitions`、内建动画 `parameters`、带原始源码行号的 `diagnostics` 及预留的 `warnings`。定义包含 `name`、`line`、`type`、`defaultValue`、`control`，数值类型可带 `min/max`。

```wgsl
/* @n1paper params
    n1_param_ink color #000000FF control=picker
    n1_param_opacity f32 0.8 min=0 max=1 control=slider
    n1_param_count i32 8 min=1 max=64
    n1_param_enabled bool true control=switch
*/
```

| 类型 | 默认值 | 可选 control | 缺省 control |
|---|---|---|---|
| `f32` | 有限 f32，允许负数和科学记数法 | `number`、`slider` | `number` |
| `i32` | 十进制有符号 32-bit 整数 | `number`、`slider` | `number` |
| `bool` | `true` / `false` | `checkbox`、`switch` | `checkbox` |
| `color` | 严格 `#RRGGBBAA`，规范化为大写字符串 | `picker`、`hex` | `picker` |

`control` 决定生成式参数面板的控件选择，不改变值类型。`min/max` 仅适用于数值，必须成对出现且满足 `min <= default <= max`；`slider` 必须带范围，`i32` 范围也必须是有效 i32。名称遵循 WGSL 的 Unicode 标识符规则，保留原始码点，不做 Unicode normalization。属性顺序不限；未知或重复属性、多余字段、重复名称、非法名称和 API 名称冲突均报错。不支持跨行声明、字符串、表达式、label、group 或 step。

自定义参数由 BrushMaterial 持有：`getParameterDefinitions()` 返回声明，`getParameterValues()` 返回当前值，`setParameter(name, value)` 只更新该 Layer 的 Uniform，不触发 Shader 编译。每个 Layer 独立保存参数；切换 Shader 会重置为新 Schema 的默认值。`f32`、`i32`、`bool`、`color` 分别生成同名的 WGSL 无参访问函数。`color` 是普通可选参数；默认 stroke shader 声明 `n1_param_color color #000000FF`。参数 Uniform 每项占 16 字节，运行时最多支持 256 项；超过上限会给出 Shader 诊断。

参数值随 Layer 文件中的 `brushMaterial.parameterValues` 保存，Material 数据格式为 v4；参数定义仍由 Shader 源码提供。加载时恢复已保存值，缺失项使用声明默认值。旧顶层 `color` 字段完全忽略，新文件不再写入。Shader API 版本不匹配时保留源码并使用默认渲染，不兼容解释或迁移旧 Shader。

参数结构、类型或值错误都会保留源码并提供诊断，在修正前使用默认 Shader。编译失败时面板不暴露参数控件；默认渲染的参数是内部状态，不属于失败 Shader 的正式参数实例。未知参数也作为错误处理，不静默忽略。旧 `// @n1paper param begin/end` 块和省略类型的声明不兼容，不自动迁移；无参数块时采用内建默认配置。Editor 在应用后沿现有 Material 诊断路径显示错误。

`n1_animation_continuous()` 读取持续动画声明；判断是否暂停应使用 `n1_animation_rate()`。持续动画与切层过渡可以同时声明。若效果只在切层时变化，只需声明过渡时长，详见后面的“激活状态与过渡效果”。

`n1_animation_time()` 返回从 0 开始的动画时间，以微秒计，`x` 为低 32 位，`y` 为高 32 位。转换为秒可使用 `f32(time.y) * 4294.967296 + f32(time.x) * 0.000001`；由于 `f32` 精度有限，长时间运行后细微时间变化的精度会下降。

下面的完整示例使用图层颜色覆盖一层轻微的呼吸效果：

```wgsl
/* @n1paper params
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

动画暂停、帧率为 0、页面不可见或文稿无法渲染时，动画时间停止推进。恢复后从冻结位置继续，不补算停止期间；新建或成功加载文稿后从 0 开始。动画时间不随文稿文件保存。

`n1_real_time()` 以相同的低/高位格式返回 Unix epoch 微秒时间，实际精度为毫秒，并随系统时钟调整。需要周期效果时应先对整数时间取模，避免把巨大的 epoch 值直接转换为 `f32` 而丢失短周期变化。真实时间独立于动画暂停，但 Shader 仍只在渲染时执行，不能靠真实时间函数触发刷新。

## API 速查

以下类型和函数由系统提供。类型定义仅用于说明字段，不要重复粘贴声明到源码中。

```wgsl
struct N1Point { position: vec2f, radius: f32 }
struct N1Bounds { min: vec2f, max: vec2f }
struct N1Stroke { index: u32 }
struct N1Viewer { x: f32, y: f32, zoom: f32 }
```

| 函数 | 返回值与用途 |
| --- | --- |
| `n1_resolution()` | `vec2f`，渲染目标像素宽高 |
| `n1_viewer()` | `N1Viewer`，文稿视图原点与缩放 |
| `n1_layer_is_active()` | `bool`，当前图层是否为激活图层 |
| `n1_layer_state_changed_at()` | `vec2u`，当前层最近一次激活/失活时间，Unix epoch 微秒低/高位 |
| `n1_animation_continuous()` | `bool`，当前 Shader 声明的持续动画配置 |
| `n1_animation_layer_switch_time()` | `f32`，当前 Shader 声明的切层时长，单位秒 |
| `n1_animation_rate()` | `f32`，配置 FPS；不限帧率为 `-1.0`，暂停或 FPS 为 0 时为 `0.0` |
| `n1_layer_index()` | `u32`，当前图层在绘制顺序中的零基序号 |
| `n1_previous_color(pixel_position: vec2f)` | `vec4f`，按像素坐标读取预乘 previous color |
| `n1_sample_previous(uv: vec2f)` | `vec4f`，按 UV 线性采样预乘 previous color |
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

以下完整示例在切层后用 0.3 秒改变全屏颜色的透明度，同时保留 previous color。修改参数块中的时长即可调整过渡速度；用于笔画时，将 `opacity` 乘入笔画 coverage 对应的 alpha。

```wgsl
/* @n1paper params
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
