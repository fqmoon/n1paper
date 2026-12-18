[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Shader authoring guide (API v21)

This file is the normative version of the Shader API. The Chinese translation lives in `shader-api.zh.md`; where the two disagree, this file wins.

Shaders are written in WGSL. A shader decides how its layer draws strokes, a background or an image effect. Edit the source in the Shader Editor and press Apply to see the result; a compile error names the line and the reason. This document describes the semantics and constraints of the API and shows short fragments for illustration only — it never hands you a complete shader to paste in one piece.

## Starting from the smallest shader

Provide a fragment entry named `n1_fragment_main` returning a `@location(0) vec4f` color. The system provides the vertex stage, the data types and the `n1_*` functions; you do not declare them yourself.

```wgsl
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    return n1_previous_color(position.xy);
}
```

This example keeps the image of the layers below unchanged. A shader runs per pixel over the whole canvas and produces the complete color of "layers below + current effect". On the first layer the image it reads is transparent.

Returning only the current stroke color paints over the layers below. Wherever the previous content has to survive, return the previous color; returning `vec4f(0.0)` makes that spot transparent. A background shader is a shader on an ordinary layer too, so the layer order changes what you see.

## Pixels, UV and world space

A shader meets three size spaces:

- **Render pixels**: the actual pixel size of the render target, returned by `n1_resolution()`. The entry parameter `position.xy` and `n1_pointer().position` use this space: origin at the top-left, X to the right, Y downwards.
- **CSS pixels**: the size the canvas occupies on the page, returned by `n1_css_resolution()`, also ordered X/Y. The ratio between the two follows the render scale; when the canvas has no usable layout size (not mounted on the page yet, for example), the CSS size equals the render size and the ratio is treated as 1:1.
- **World space**: stroke positions and radii live here, described by `n1_viewer()`.

You get UV as `position.xy / n1_resolution()`.

Stroke position and radius use world-space coordinates. `x` and `y` of `n1_viewer()` are the view origin, `zoom` is the scale factor. Pixel coordinates convert to world space like this:

```wgsl
let resolution = n1_resolution();
let viewer = n1_viewer();
let world_position = position.xy / vec2f(resolution.x, -resolution.x)
    / viewer.zoom + vec2f(viewer.x, viewer.y);
let pixel_size = 1.0 / (resolution.x * viewer.zoom);
```

Both X and Y are normalized by the canvas width; world Y points up. `pixel_size` is the world-space length of one render pixel. Shapes sized in world space scale with the paper; setting a width with `pixel_size` keeps a fixed width in render pixels but follows the render scale.

### Keeping the display size with CSS pixels

Switch to CSS pixels when a shape should keep a stable size on the page. The ratio between render pixels and CSS pixels can differ per axis, so convert the offset axis by axis first, then take the length:

```wgsl
let delta_css = (position.xy - n1_pointer().position)
    * n1_css_resolution() / n1_resolution();
let distance_css = length(delta_css);
```

The reverse conversion (CSS pixels to render pixels) uses `n1_resolution() / n1_css_resolution()`. Compute radius, line width and softness in the same space, or shapes deform with the render scale. New canvas dimensions become visible to a shader only after the layout change and the size update are done.

## Color and compositing

Declare `n1_param_color color #000000FF` in the metadata block and read non-premultiplied RGBA in `[0, 1]` through the generated `n1_param_color()`. It is not a fixed API; a shader may use other parameter names, or declare no color at all. The previous color and the entry return value use **premultiplied alpha**: RGB is already multiplied by alpha. A half-transparent red, for example, returns `vec4f(0.5, 0.0, 0.0, 0.5)`.

To composite a color over the previous color, compute alpha from coverage first, then do src-over:

```wgsl
let color = n1_param_color();
let source_alpha = color.a * coverage;
let source = vec4f(color.rgb * source_alpha, source_alpha);
return source + previous * (1.0 - source_alpha);
```

`coverage` is how much of the pixel the current effect covers, in `[0, 1]`. At coverage 0 the result keeps the previous color. The system never adds the layers below on top of your return value a second time.

To draw a disc of radius 0.05 world units at the paper origin, convert the pixel coordinates to world space with `n1_viewer()`, take `1.0 / (resolution.x * viewer.zoom)` for the pixel size, then use `length(world_position) - 0.05` as the distance and divide it by the pixel size for about 1px of AA.

## Reading and drawing strokes

Stroke data belongs to the current layer. `n1_stroke_count()` returns the number of accessible strokes; valid indices run from `0` to that count minus one. `n1_stroke(index)` gives you a stroke handle whose contiguous point range you can then read.

Every point carries only `position: vec2f` and `radius: f32`. The radius is already the final world-space radius; a shader cannot read raw pressure, tilt, direction, sampling time, speed or per-point color.

Filter by lifecycle while iterating:

```wgsl
let timeline = n1_timeline_position();
let visible = n1_stroke_created_at(stroke) <= timeline
    && timeline < n1_stroke_erased_at(stroke);
```

`n1_stroke_erased_at()` already reflects a live erase preview. With the condition above, undo, redo and the erase preview affect drawing correctly; do not assume every accessible stroke is visible.

To draw variable-width strokes, iterate every accessible stroke, take the distance to each segment between consecutive points and keep the minimum; a stroke with a single point draws a disc. Use `fwidth()` for the AA width. With many strokes every pixel walks every segment, so cost grows with them.

The above uses the stored point radius. To guarantee a minimum geometric width of 1px, build a local copy of the point you read — `N1Point(point.position, max(point.radius, 0.5 * pixel_size))` — and pass that into your distance function.

`fwidth` takes derivatives from neighbouring fragments, so do not return or discard early based on pixel position before calling it. AA also gives pixels just outside the geometry partial coverage; leave room at the edges when clipping.

`n1_stroke_bounds()` returns the reference AABB of one stroke and `n1_draw_bounds()` the reference AABB of all current draw data; `min` and `max` use world units and already include the stored radius. They let you skip distant geometry queries, but they do not restrict where a shader writes: widen, glow or offset the effect and you have to expand the query range yourself. The query only has to cover the effect's own extent — pixels further away need no true distance, they only have to read as "no contribution", which lets you skip distant geometry in whole blocks. For an empty stroke set ask `n1_stroke_count()` first; bounds are no substitute for the visibility filter.

The eraser matches stored point positions and radii and erases the whole stroke on a hit. Widening, glowing or deforming the shader changes only the visual result, never the hit area.

## Working with the image of the layers below

`n1_previous_color(position.xy)` reads the previous color of the current pixel and clamps coordinates outside the image to its edge. `n1_sample_previous(uv)` samples with linear filtering; the UV origin is top-left too, and coordinates outside keep the edge color.

For example, mirror the image of the layers below horizontally:

```wgsl
@fragment
fn n1_fragment_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
    let uv = position.xy / n1_resolution();
    return n1_sample_previous(vec2f(1.0 - uv.x, uv.y));
}
```

The previous image holds this frame's accumulated result of the layers below only — it is not the previous frame of the current layer, and it cannot store cross-frame state. Changing the layer order changes the input image and also the zero-based index returned by `n1_layer_index()`; that index is not a permanent layer identity.

## Persistent buffers (cross-frame state)

Declare layer persistent buffers in the metadata block when you need accumulated values or data tables across frames. The pixel buffer and the memory buffer are two names, one line each. Writing one name declares that buffer alone. One name cannot appear on two lines.

```text
n1_persist_pixel <type> canvas
n1_persist_memory <type> <count>
```

- `n1_persist_pixel` declares the layer persistent pixel buffer. Its value is only ever `canvas`: one cell per pixel, length always render width × height, addressed by pixel and read/written in place only. It is a buffer, not the layer texture, and cannot be sampled as one.
- `n1_persist_memory` declares the layer persistent memory buffer. Its value is an element count; it does not follow the canvas, it is addressed by its own index and it has no spatial relation to the texture. This memory is not CPU memory and not the paper written to a file. A memory buffer always splits into two halves: this frame reads the previous half and writes the next, swapped only after the whole frame succeeds. Reading other cells is therefore allowed, and what you read is last frame's value.
- These declarations generate no parameter controls and take no custom-parameter slots. A layer without a declaration gets no persistent buffers.
- Declaring persistent buffers does not change animation scheduling: whether the layer redraws every frame still follows the continuous-animation declaration, described under "Pausing and resetting" below.

### Element types and layout

| Type | Bytes per element | Notes |
| --- | --- | --- |
| `f32` / `u32` / `i32` | 4 | scalar |
| `vec2f` / `vec2u` | 8 | two components |
| `vec4f` / `vec4u` | 16 | four components |

Element stride follows the type; buffer size is element count × stride. Every component is 32-bit — there is no 16-bit limit, and the 24-bit mantissa of `f32` carries long accumulations. The pixel buffer is row-major with index `y * width + x`; samplers do not apply to it, so interpolate by hand where you need it. The memory buffer has no such spatial relation and its indices are its own numbering.

Pixel buffer length equals render target width × height. When the canvas size changes it is reallocated from zero; old pixels are not copied in from the top-left corner. The memory buffer's element count is independent of the canvas, so a canvas resize does not rebuild it.

### Reading and writing

Only the functions of the declared buffer exist. One frame count cannot stand for both buffers.

| Function | Return value and use |
| --- | --- |
| `n1_persist_pixel_read` / `n1_persist_pixel_write` | Read and write the pixel buffer, with the element type of the `n1_persist_pixel` line |
| `n1_persist_pixel_frame()` | `u32`, the pixel buffer's own frame count; 0 means this buffer was just cleared or just allocated |
| `n1_persist_pixel_index(pixel_position: vec2f)` | `u32`, the row-major index of the pixel buffer; clamps the pixel coordinate into the canvas and returns `y * width + x` |
| `n1_persist_memory_read` / `n1_persist_memory_write` | Read and write the memory buffer, with the element type of the `n1_persist_memory` line |
| `n1_persist_memory_frame()` | `u32`, the memory buffer's own frame count; 0 means this buffer was just cleared or just allocated |

Out-of-range access follows robust buffer access: an out-of-range read returns the zero value of the element type (`0.0` for `f32`, `vec4f(0.0)` for `vec4f`) and an out-of-range write is silently dropped. Indices are `u32`; do not index with negative numbers or floats.

### In-place reading and writing

The pixel buffer is always read and written in place. A call can reliably read and write only the pixel it owns. Reading other pixels is undefined (a race) and must not be relied on. For per-pixel accumulation, take this pixel's cell through `n1_persist_pixel_index`, read the old value, add this frame's increment and write it back to the same cell. Whether a sample keeps accumulating is the shader's own decision; do not use the frame count as a weight.

### Reading other cells

Only the memory buffer allows this. This frame reads last frame's result and writes this frame's; the swap happens only after the whole frame commits. Reading any cell therefore yields last frame's value, and writes touch only the cell this call owns. Neighbourhood work becomes possible — setting each cell to the mean of a few neighbours from last frame, for instance.

The memory buffer offers no pixel-index function; convert cell numbers to indices yourself. Fixed-length tables such as `n1_persist_memory f32 256` use it. It always occupies storage for twice the element count.

### Writing and `discard`

`discard` does not end the current call: it demotes the call to a helper invocation, after which persistent-buffer writes may be suppressed, though some platforms still let them happen at sample rate. When you must skip a write after `discard`, `return` explicitly before the write instead of relying on `discard` to stop it:

```wgsl
// Code keeps running after discard; return first to skip the write.
if (coverage <= 0.0) {
    discard;
    return vec4f(0.0);
}
n1_persist_pixel_write(index, accumulated);
```

### Pausing and resetting

Progress follows redraws of this layer: each redraw reads the previous copy, writes this one, and every declared buffer's frame count advances by one. With input entirely unchanged the layer is not redrawn again, so the buffer sits where it was and nothing is lost; to make it walk on its own every frame (per-pixel accumulation, converging effects), declare continuous animation as well. Changing a layer that comes after this one does not redraw this layer, and the buffer does not advance either. A global pause or a frame rate of 0 stops progress; after resuming it continues from the frozen point. For the pixel buffer look at `n1_persist_pixel_frame()`, for the memory buffer at `n1_persist_memory_frame()`.

The view, the previous image, parameters, the pointer, the enabled state, the layer order, and a source change that leaves the declarations alone — none of them clear either buffer, and none of them reset the frame count. Whether old data survives or is discarded is the shader's decision, for example by recording the sampling condition in the memory buffer and the sample count in the pixel's own components.

When the storage itself goes invalid, the host writes the invalidated buffer as a definite zero: the first allocation; a change in the element type or element count of one buffer; a reallocation of the pixel buffer after a canvas resize; a failed frame of in-place writes to the pixel buffer. A canvas resize does not reallocate the memory buffer and does not copy old pixels into the new pixel buffer from the top-left. Newly allocated means zero, not old content judged invalid. Once the pixel buffer has been reallocated to zero, do not read the zeros as many accumulated samples.

A failed memory-buffer render swaps nothing and advances no frame count; the next frame reruns from the same result. In-place writes to the pixel buffer cannot roll back: a failed frame clears the pixel buffer and resets its frame count to zero.

## Reading pointer input

`n1_pointer()` returns the current pointer snapshot. A pointer is live input separate from drawing — not a stroke, not history, not paper content: it never enters undo/redo, is never saved with the paper, and does not change the brush tool state.

```wgsl
struct N1Pointer { position: vec2f, device: u32, action: u32, tool_type: u32, tool_size: f32 }
```

`tool_type` and `tool_size` are the tool this pointer intends to use right now and that tool's size, delivered together with position and action: no pointer, no tool.

**A snapshot describes exactly one pointer, and the host picks which one.** How several fingers merge into that single snapshot is the host's business: the SDK takes no pointer list and offers no count, second pointer position, two-finger centre or spacing. Every layer in the same frame reads the same snapshot.

`position` is in render-target pixels, origin at the top-left, X to the right, Y downwards, directly comparable with the fragment's `position.xy`. Coordinates keep updating while the pointer is captured or leaves the canvas and may land outside it; do not assume it stays within `[0, n1_resolution()]`.

`device` is the device class:

| Constant | Value | Device |
| --- | --- | --- |
| `N1_DEVICE_UNKNOWN` | `0u` | unknown, or the host reported nothing |
| `N1_DEVICE_MOUSE` | `1u` | mouse |
| `N1_DEVICE_PEN` | `2u` | stylus |
| `N1_DEVICE_TOUCH` | `3u` | touch |

`action` is reported by the host and says what this pointer is doing right now. Only one applies at a time:

| Constant | Value | Meaning |
| --- | --- | --- |
| `N1_ACTION_NONE` | `0u` | no pointer to track, or the host reported nothing |
| `N1_ACTION_HOVER` | `1u` | on the canvas, trackable, not touching |
| `N1_ACTION_CONTACT` | `2u` | touching the canvas, pen down or button pressed |
| `N1_ACTION_VIEW` | `3u` | panning or zooming the view |

Reading the action is one comparison; it needs no combination with device or buttons:

```wgsl
let pointer = n1_pointer();
let hovering = pointer.action == N1_ACTION_HOVER;
let touching = pointer.action == N1_ACTION_CONTACT;
```

`CONTACT` only says the pointer is touching; it does not tell writing from erasing — that belongs to the tool, read `tool_type`. What the contact does depends on the current tool: writing adds a stroke, erasing does not; erasing changes the valid ranges of strokes that already exist, exactly as if those strokes had been hit by `n1_stroke_erased_at()`. Erasing therefore needs no stroke data of its own and produces none, and iterating this layer's strokes shows the segment being erased right away.

Where the action stops:

- `NONE` means both "no pointer" and "the host did not report". Do not read it as "the pointer is there but still".
- The host does not enter `CONTACT` when it does not really accept the gesture: with the current layer disabled, or a layer that does not accept strokes, a press produces no stroke and erases nothing, and the action stays at `NONE`.
- After a pause turns the brush into an eraser the action is still `CONTACT`; what changes is `tool_type`, from `N1_TOOL_BRUSH` to `N1_TOOL_ERASER`, and the host publishes that change itself without waiting for the pointer to move.
- `VIEW` means the pointer is manipulating the view (pan, zoom); it is neither writing nor erasing.
- These values describe the host's input, not the device's physical state. The SDK promises the fields exist, not that different hosts decide them identically; when building effects on them, do not assume other hosts share the same hover or contact rules.

The default snapshot is `(0, 0, UNKNOWN, NONE, NONE, 0)`. When input is cleared, `action` goes to zero and the tool to `NONE`, while the last `position` and `device` are kept; so "the coordinates look valid" does not mean "the pointer is still there" — judge by `action`. After the canvas render size changes, a still pointer's coordinates are rescaled to the new size and stay aligned without a new input event.

Pointers drive redraws only once you declare the dependency. Declare the built-in dependency in the metadata block:

```text
/* @n1paper meta
n1_animation_pointer bool true
*/
```

`n1_animation_pointer` defaults to false and accepts `true` / `false` only; only a layer that declares it and commits `true` takes part in redraws when the pointer snapshot changes. Calling `n1_pointer()` does not trigger a refresh by itself. It generates no brush-panel control and takes no custom-parameter slot.

Pointer updates ride on ordinary render frames: one frame uses the newest snapshot, and every layer in that frame reads the same one. Pausing animation or setting the frame rate to 0 does not stop pointers from triggering redraws; a pointer is not a continuous animation source, it adds no continuous refresh and does not advance animation time. Once input stops, the canvas stops refreshing.

## Reading tool intent

A tool is a property of the pointer, not a second input alongside position. `n1_pointer().tool_type` and `.tool_size` give the tool the pointer intends to use right now and its size, delivered in that same snapshot — switching tools does not move the pointer, and position and action stay as they were; with no trackable pointer the snapshot has been cleared and there is no tool to read.

`tool_type` is the tool class:

| Constant | Value | Meaning |
| --- | --- | --- |
| `N1_TOOL_NONE` | `0u` | no tool right now |
| `N1_TOOL_BRUSH` | `1u` | writing tool |
| `N1_TOOL_ERASER` | `2u` | erasing tool |

`tool_type` describes the class of the tool, not what it is doing — "in contact" belongs to the pointer's `action` and is not repeated here. It reports the **intent of this moment**, not the selection in a toolbar: holding the right mouse button and pausing into an eraser both give `N1_TOOL_ERASER`.

`N1_TOOL_NONE` means the host has no tool concept right now, not that the host failed to report. Ask whether a tool exists through `tool_type` alone.

`tool_size` is a world-space radius, the same quantity the stroke itself uses. It is the value this gesture actually uses, locked when the gesture starts, so changing the width mid-gesture leaves it alone. `tool_size` only means something while `tool_type` is not `NONE`; do not use it to decide whether a tool exists — drawing a ring at radius 0 or dividing by it gives degenerate results.

Reading the tool takes one comparison:

```wgsl
let eraser_intent = n1_pointer().tool_type == N1_TOOL_ERASER;
let color = select(draw_color, erase_color, eraser_intent);
```

Tools redraw together with the pointer snapshot and need no second dependency switch: a layer that declares `n1_animation_pointer` takes part in redraws when the snapshot changes. Tool changes (switching tools, changing width, pause into eraser, press and release) happen outside pointer events, and the host republishes the current snapshot once, so switching tools triggers a redraw of that layer as well.

## Writing animation

An effect that keeps changing has to declare continuous animation in its source; calling a time function alone does not refresh the canvas. The metadata block may sit anywhere in the source, for example before the entry function:

```text
/* @n1paper meta
n1_animation_continuous bool true
*/
```

A source has at most one metadata block. Its first line, trimmed, must be exactly `/* @n1paper meta`, and it ends with `*/`. The metadata block carries the effect name and description, the built-in declarations and the custom parameters together. The old `/* @n1paper params` marker is an error and its declarations do not apply. Indentation, multiple spaces, tabs, blank lines and `//` comments (on their own or trailing) are allowed inside the block; nested block comments are not. Every parameter has to be declared completely on one line:

```text
<name> <type> <default> [key=value ...] [// inline comment]
```

| Parameter / API | Use |
|---|---|
| `n1_animation_continuous` / `n1_animation_continuous()` | Declare `bool true` or `bool false`, default false; true keeps the effect refreshing while playing |
| `n1_animation_layer_switch_time` / `n1_animation_layer_switch_time()` | Declare a non-negative `f32` in seconds, default 0; 0 disables layer-switch refresh |
| `n1_animation_pointer` | Declare `bool true` or `bool false`, default false; true makes the layer take part in redraws when the pointer snapshot changes; there is no reader of the same name |

Built-in parameters accept no `control/min/max`. Durations accept decimal and scientific notation, are normalized to a finite f32, and reject overflow and non-zero underflow to 0.

### Custom parameters

Declare `n1_param_*` parameters in the metadata block to let the user adjust numbers, switches or colors in the brush panel. Each line gives a name, a type and a default. Numeric parameters must give `min` and `max`; `control` is optional:

```wgsl
/* @n1paper meta
    n1_param_ink color #000000FF control=color_picker
    n1_param_opacity f32 0.8 min=0 max=1 control=number
    n1_param_count i32 8 min=1 max=64
    n1_param_enabled bool true control=switch
*/
```

| Type | Default | Allowed control | Default control |
|---|---|---|---|
| `f32` | finite f32, negatives and scientific notation allowed | `number` | `number` |
| `i32` | decimal signed 32-bit integer | `number` | `number` |
| `bool` | `true` / `false` | `switch` | `switch` |
| `color` | strictly `#RRGGBBAA`, normalized to an uppercase string | `color_picker` | `color_picker` |

Numeric parameters must declare both `min` and `max` with `min <= default <= max`; an `i32` range must also be valid i32. `control` only picks a widget for the generated parameter panel: numeric parameters support `number` alone and may omit it, and it never changes the value type. Names follow WGSL's Unicode identifier rules, keep their original code points and are not Unicode-normalized. Attributes may come in any order; unknown or duplicate attributes, extra fields, duplicate names, illegal names and clashes with API names are all errors. Multi-line declarations, expressions, `group` and `step` are not supported. Apart from the quoted `label` and `description` strings, a parameter line supports no other strings; a parameter line does not accept `name=` (it reports an unknown parameter attribute), and `name` is valid on the effect metadata line only — see "Declaring the effect name and description".

`label` is optional and only changes the display name in the panel. Add the tag `label[zh-Hans]="…"` to declare the Simplified Chinese variant — see "Declaring default and Simplified Chinese display text". Internal identifiers, the generated WGSL reader, storage keys, import and export are all unchanged. Write it as a quoted string right after the equals sign: `label="Ink-Opacity_A"`. Inside the quotes only letters (CJK included), spaces, hyphens `-` and underscores `_` are allowed, so `label="墨水颜色"` is just as valid. Leading and trailing whitespace is trimmed; an empty string counts as no `label`, and the display name stays the identifier without its `n1_param_` prefix. Single quotes, digits, other punctuation and escapes are not supported. Built-in parameters still accept no attribute at all, `label` and `description` included.

`description` is optional and gives a parameter one line of help text, used for the question mark in the panel and for the control's description. Also written as a quoted string right after the equals sign: `description="How opaque the stroke is; smaller values are more transparent."`. Inside the quotes ordinary text — digits, punctuation — is kept as written with leading and trailing whitespace trimmed; an empty string counts as no `description` and shows no question mark. It works without `label` and affects neither reading the parameter, its default, its range nor the rendering semantics. Like `label`, `description` also accepts a tag such as `description[zh-Hans]="…"` to declare the Simplified Chinese variant, with the same tag rules. The text cannot span lines and supports no escapes, so it cannot contain a double quote; `/*` and `*/` are read as comment markers and cannot appear in it either.

```wgsl
n1_param_opacity f32 0.8 min=0 max=1 label="Ink-Opacity_A" description="How opaque the stroke is; smaller values are more transparent."
n1_param_ink color #000000FF label="Ink Color" description="Color laid over the stroke, non-premultiplied RGBA"
```

Once declared, read the current value through the parameterless WGSL function of the same name. The parameters above, for example, are read as `n1_param_ink()`, `n1_param_opacity()`, `n1_param_count()` and `n1_param_enabled()`, returning `vec4f`, `f32`, `i32` and `bool`. Colors come back as non-premultiplied RGBA with every component in `[0, 1]`.

Colors are like any other parameter: the shader declares its own default. You may declare several colors under different names, or no color at all. Parameter values belong to each layer; switching to a different source takes the defaults of the new declarations, and applying the same source again does not reset the user's current values.

A shader declares at most 256 custom parameters. An illegal declaration or a compile error appears in the editor with a line number and a reason; until it is fixed the default shader draws and the brush panel shows no controls for the failed shader.

`n1_animation_continuous()` reads the continuous-animation declaration; to ask whether animation is paused use `n1_animation_rate()`. Continuous animation and the layer-switch transition may both be declared. If the effect only changes on a layer switch, declare the transition duration alone — see "Active state and transition effects" below.

`n1_animation_time()` returns animation time starting at 0 in microseconds, with `x` as the low 32 bits and `y` as the high ones. Convert to seconds with `f32(time.y) * 4294.967296 + f32(time.x) * 0.000001`; `f32` precision is finite, so the precision of small time changes degrades after a long run.

Driving coverage with a small sine of animation time gives a breathing effect over the previous color.

Animation time stops advancing while animation is paused, the frame rate is 0, the page is hidden or the paper cannot render. On resume it continues from the frozen point without catching up, and a new or freshly loaded paper starts at 0. Animation time is not saved in the paper file. Pointer changes still trigger ordinary redraws while paused or at frame rate 0 — see "Reading pointer input" above.

`n1_real_time()` returns Unix epoch microseconds in the same low/high format, with millisecond precision in practice and following adjustments of the system clock. For periodic effects take the integer time modulo something first, so a huge epoch value converted straight to `f32` does not lose short-period changes. Real time is independent of animation pause, but a shader still runs only when rendering, so a real-time function cannot trigger a refresh by itself.

## Declaring the effect name and description

A shader may declare its display name and one line of description in a single metadata line. The UI shows the name in the layer sidebar and the description behind a question mark; that line describes the effect itself and takes no part in rendering, stroke hit testing, parameter validation or template recognition.

The syntax is a `title` line inside the metadata block. The old `meta name="..." description="..."` line now gets a parameter-format or unknown-parameter diagnostic and the whole block falls back; there is no compatibility path.

```wgsl
/* @n1paper meta
title name="Ink Bloom" description="Softens stroke edges while keeping the paper texture."
n1_param_ink color #000000FF
*/
```

- `name` and `description` are both optional and may come in either order; write one, the other, or both. `description` without `name` is legal: the UI shows no name and the row in the effect area keeps the fixed "Rendered effect" text, exactly as when neither is declared.
- A bare `title` line (no attributes) is a legal no-op that changes no display, but it still uses the one-line allowance below.
- At most one `title` line per metadata block; a second `title` line is an error (duplicate title line), whether or not it carries attributes and whether its values are empty.
- `name` is valid on the `title` line only. `name=` on a parameter line is not a legal attribute and reports an unknown parameter attribute; it is not ignored. `description` on a parameter line keeps its meaning and describes that one control.
- Values are single-line text: leading and trailing whitespace trimmed, no escapes, no multiple lines, no double quotes, `/*` or `*/`. Empty after trimming counts as not declared.
- The declaration is presentation metadata: it generates no WGSL reader, takes no parameter slot, does not enter parameter values, and changes neither the rendering result nor the animation scheduling. The Simplified Chinese variant tag is part of Shader API v21; an untagged declaration behaves as before.
- Errors on a `title` line are reported as metadata-line errors with a line number, naming it a `title` line — an unterminated quote, trailing text after the closing quote, a duplicate or unknown attribute. A `title` immediately followed by `=` (`title=1`, `title = 1`) is reported the same way.
- Any diagnostic anywhere in the metadata block drops the whole declaration to defaults: name and description disappear together, the UI returns to the fixed "Rendered effect" text and stops showing the question mark. A recoverable WGSL compile failure keeps the declared name and description.

The row in the effect area that describes this layer's parameters shows the name: the name when there is one, the fixed "Rendered effect" text when there is none; with a description declared a question mark follows the name, and with a description but no name there is no question mark.

## Declaring default and Simplified Chinese display text

The four display texts — the effect `name` and `description` on the `title` line, and each parameter's `label` and `description` — have an untagged default and may also declare a Simplified Chinese variant. The untagged value carries no language identity; the Shader API itself carries no language state and reads no browser setting. The host decides what to request; the SDK only returns the default text and the `zh-Hans` variant.

The only accepted tag is `zh-Hans`, written in square brackets right after the attribute name:

```wgsl
/* @n1paper meta
title name="Ink Pen" name[zh-Hans]="水性笔" description="Draws this layer's strokes." description[zh-Hans]="绘制本层笔画。"
n1_param_ink color #000000FF label="Color" label[zh-Hans]="颜色" description="Stroke color and opacity." description[zh-Hans]="笔画的颜色与不透明度。"
*/
```

- `zh-Hans` compares case-insensitively (`[zh-hans]` and `[ZH-HANS]` are the same tag) and always maps to the fixed field suffix `_zh_hans`. No other language tag is accepted: `[zh]`, `[zh-CN]`, `[zh-Hans-CN]`, `[en]` and others report a diagnostic saying only `zh-Hans` is supported. Malformed attribute names such as empty brackets remain ordinary syntax or unknown-attribute errors.
- Only `name`, `label` and `description` accept a tag. Attaching one to `control`, `min`, `max` or a built-in declaration is an unknown or invalid attribute error.
- The untagged value is the default text. It does not have to exist: a field may declare only the Simplified Chinese variant (`name[zh-Hans]="水性笔"`). An empty value counts as undeclared.
- Selection has two levels and reads exact fields only: when the host requests `zh-Hans` (case-insensitive) and the field has a non-empty Simplified Chinese variant, that variant is used; otherwise the default text is used; when no default is declared the variant is used for every caller. `zh-CN`, `zh-TW`, `zh` and the field suffix `zh_hans` are not requests for `zh-Hans`.
- The same attribute with `zh-Hans` twice is a duplicate attribute error; a different capitalization still counts as a duplicate.
- Every value keeps the rules of its field: `label` allows only letters (CJK included), spaces, hyphens and underscores, and `description` is single-line text without a double quote, `/*` or `*/`. The tagged value is not exempt.
- This tag is still presentation metadata. The Simplified Chinese variant was added in Shader API v21: it generates no WGSL reader, takes no parameter slot, changes no rendering, storage key or pipeline, and untagged sources behave exactly as before.
- Errors behave as elsewhere in the metadata block: any diagnostic drops the whole declaration to defaults, so one bad or unsupported tag takes the effect name, description and every parameter declaration with it.

## Declaring whether the layer uses its strokes

A shader may declare in the metadata block whether the current effect uses the strokes of its layer, so the writing UI knows whether that layer suits writing:

```wgsl
/* @n1paper meta
n1_layer_accept_strokes bool false
*/
```

The declaration defaults to `true`, and a shader that draws strokes may omit it entirely. `false` means the current effect does not use this layer's strokes — image effects such as paper, background, rulers or a HUD. A writing UI that honours it can hide the writing affordance on that layer and, when the user tries to write, explain and block the stroke input.

The declaration only describes the current effect as metadata; it does not change what the shader draws — the same source renders identically with or without it. It also deletes and modifies no strokes the layer already has; layer order, enabled state, parameters and shader editing are all unaffected.

It accepts `bool true` or `bool false` and no `control`, `min`, `max` or other attributes. It generates no reader of the same name and takes no custom-parameter slot. There is still one metadata block only, so it goes in the same block as the other declarations; a duplicate declaration, a missing default, an illegal type or attribute reports a line number and a reason under the ordinary parameter diagnostics.

Image effects such as paper or background read no strokes: declare `n1_layer_accept_strokes bool false` in the metadata block, then return the background color straight from the pixel position.

Keep the default `true` when the effect reads this layer's strokes (`n1_stroke_count()`, `n1_stroke()` and so on). Those functions can still read the layer's strokes when the declaration is `false`; the declaration does not restrict stroke access. A shader author should keep declaration and effect in agreement so the writing UI picks the right writing target.

## API quick reference

The system provides these types and functions. The type definitions only describe the fields; do not paste them into your source.

```wgsl
struct N1Point { position: vec2f, radius: f32 }
struct N1Bounds { min: vec2f, max: vec2f }
struct N1Stroke { index: u32 }
struct N1Viewer { x: f32, y: f32, zoom: f32 }
struct N1Pointer { position: vec2f, device: u32, action: u32, tool_type: u32, tool_size: f32 }
```

| Function | Return value and use |
| --- | --- |
| `n1_resolution()` | `vec2f`, render target width and height in pixels |
| `n1_css_resolution()` | `vec2f`, canvas width and height in CSS pixels; equals `n1_resolution()` when there is no layout size |
| `n1_viewer()` | `N1Viewer`, view origin and zoom of the paper |
| `n1_pointer()` | `N1Pointer`, current pointer snapshot (pixel coordinates, device class, host-reported action and intended tool) |
| `n1_layer_is_active()` | `bool`, whether the current layer is the active layer |
| `n1_layer_state_changed_at()` | `vec2u`, low/high Unix epoch microseconds of the current layer's latest activation or deactivation |
| `n1_animation_continuous()` | `bool`, the continuous-animation setting declared by this shader |
| `n1_animation_layer_switch_time()` | `f32`, the layer-switch duration declared by this shader, in seconds |
| `n1_animation_rate()` | `f32`, configured FPS; `-1.0` when unlimited, `0.0` when paused or at FPS 0 |
| `n1_layer_index()` | `u32`, zero-based position of the current layer in draw order |
| `n1_previous_color(pixel_position: vec2f)` | `vec4f`, premultiplied previous color at a pixel coordinate |
| `n1_sample_previous(uv: vec2f)` | `vec4f`, linearly sampled premultiplied previous color at a UV |
| `n1_persist_pixel_read` / `n1_persist_pixel_write` | Read and write one element of the pixel buffer when it is declared |
| `n1_persist_pixel_frame()` | `u32`, frame count of the pixel buffer; 0 means just cleared or just allocated |
| `n1_persist_pixel_index(pixel_position: vec2f)` | `u32`, row-major index of the pixel buffer |
| `n1_persist_memory_read` / `n1_persist_memory_write` | Read and write one element of the memory buffer when it is declared |
| `n1_persist_memory_frame()` | `u32`, frame count of the memory buffer; 0 means just cleared or just allocated |
| `n1_stroke_count()` | `u32`, number of accessible strokes on the current layer |
| `n1_stroke(index: u32)` | `N1Stroke`, a stroke handle |
| `n1_stroke_point_begin(stroke: N1Stroke)` | `u32`, index of the stroke's first point |
| `n1_stroke_point_count(stroke: N1Stroke)` | `u32`, number of points in the stroke |
| `n1_point(index: u32)` | `N1Point`, position and radius |
| `n1_stroke_bounds(stroke: N1Stroke)` | `N1Bounds`, reference bounds of the stroke, stored radius included |
| `n1_draw_bounds()` | `N1Bounds`, overall reference bounds of the current draw data |
| `n1_stroke_created_at(stroke: N1Stroke)` | `u32`, history position where the stroke was created |
| `n1_stroke_erased_at(stroke: N1Stroke)` | `u32`, history position where the stroke was effectively erased, erase preview included |
| `n1_timeline_position()` | `u32`, current history position; unrelated to microsecond time |
| `n1_real_time()` | `vec2<u32>`, low/high microseconds of real time |
| `n1_animation_time()` | `vec2<u32>`, low/high microseconds of animation time |

Use your own names for custom types, functions and variables. `N1*` and `n1_*` are reserved by the system, apart from the entry `n1_fragment_main`; do not rely on `n1_internal_*` and do not declare `@group` / `@binding` GPU resources yourself. Using a name in the `n1_internal_*` namespace or declaring `@group` / `@binding` resources shows a warning in the Shader editor; it does not prevent compilation.

## Active state and transition effects

Use `n1_layer_is_active()` to ask whether the current layer is active, and `n1_layer_state_changed_at()` to read when it last became active or inactive. Activating the current layer again does not restart the clock; with fast layer switching the most recent change wins. Layer indices change after a reorder, while the state-change time stays with its original layer. A new or imported layer has time 0 and should show its stable appearance right away.

A layer-switch transition measures elapsed time with `n1_real_time()`. After `n1_animation_layer_switch_time` is declared, the SDK refreshes the canvas for the given duration following a switch; the shader still computes and draws the transition itself. The default stroke shader uses a 0.3 second transition.

`n1_animation_rate()` returns the configured FPS, not a measured frame rate: `-1.0` when unlimited, `0.0` when paused or at FPS 0. At 0, draw the stable appearance. Transitions are timed by real time, so pausing or hiding the page does not freeze them; after resuming they may already be over, and changing animation time does not move transition progress either.

For a layer-switch transition, subtract `n1_layer_state_changed_at()` from `n1_real_time()` for the elapsed time; `smoothstep` it against `n1_animation_layer_switch_time()` and multiply the result into the color's alpha to fade over a while after the switch; for strokes multiply opacity into the alpha that matches stroke coverage.
