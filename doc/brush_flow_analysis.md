# 画笔粗细与颜色设置流程分析报告

本报告对当前项目中画笔的**粗细（Width）**和**颜色（Color）**设置与处理流程进行详细分析，梳理了从 JS 层交互、WASM 数据存储到 WebGPU 渲染管线的完整数据流，并指出了当前设计的局限性与未来的改进建议。

---

## 1. 架构数据流概览

当前系统由 JavaScript 逻辑层、C WASM 数据管理层以及 WebGPU 着色器渲染层三部分组成。画笔的粗细和颜色数据流向如下：

```mermaid
graph TD
    UI[UI 交互层 <br/>目前无画笔/颜色控件] -->|默认参数| JS[JS 逻辑层: layer.js]
    JS -->|计算动态粗细 / 硬编码颜色| WASM[C WASM 层: sd_add_point]
    WASM -->|维护 StrokePoint 结构体| GPU_Buffer[GPU 存储缓冲区: storage buffer]
    GPU_Buffer -->|渲染调用| WGSL[WebGPU 着色器: stroke.wgsl]
    WGSL -->|硬编码输出黄色| Canvas[画布显示]
```

---

## 2. 画笔粗细（Width）处理流程

画笔粗细支持基于**压感**和**绘制速度**的动态微调，具体流程如下：

### 2.1 JS 层：初始值与动态计算
1. **基准粗细（`baseWidth`）**：
   在 [layer.js](file:///home/fqmoon/code/wasm-webgpu/src/js/layer.js#L9) 的 `Layer` 构造函数中，基准粗细被初始化为视口相对单位：
   ```javascript
   this.baseWidth = 0.01; // 占画布宽度的 1%
   ```
2. **动态粗细计算（`calculateDynamicWidth`）**：
   在用户绘制（`pointermove`）过程中，[layer.js](file:///home/fqmoon/code/wasm-webgpu/src/js/layer.js#L110-L127) 会根据当前的压感、距离及时间差计算每个点的实际宽度：
   * **压感因子（`pressureFactor`）**：将输入设备的压感范围 `[0, 1]` 映射为缩放系数 `[0.4, 1.6]`。如果设备不支持压感（如普通鼠标），默认系数为 `1.0`。
   * **速度因子（`speedFactor`）**：根据相邻两个点在视口空间的位移距离 $dist$ 和时间差 $dt$ 计算速度 $speed = dist / dt$（单位：视口宽度占比/毫秒）。速度越快，画笔越细（映射范围 `[0.3, 1.0]`）。
   * **计算公式**：
     $$\text{width} = \text{baseWidth} \times \text{pressureFactor} \times \text{speedFactor}$$

### 2.2 WASM 层：点数据存储
计算得到的 `width` 会与点坐标等信息一起通过 `sd_add_point` 传入 WASM 模块。
* C 语言底层在 [stroke_point.h](file:///home/fqmoon/code/wasm-webgpu/src/wasm/src/stroke_point.h#L9) 中通过 `StrokePoint` 结构体进行存储：
  ```c
  typedef struct StrokePoint {
      float x, y, z;
      float width; // 宽度（类似半径）
      uint32_t color;
      // ... 其它属性
  } StrokePoint;
  ```
* 每次添加新点时，对应点在 WASM 堆内存（Heap）中的数据会被更新。

### 2.3 GPU 与着色器渲染层：SDF 渲染
1. **GPU 缓冲写入**：
   在 `strokeEnd` / `strokeDrawing` 中，JS 端通过 [strokepoint_icd](file:///home/fqmoon/code/wasm-webgpu/src/js/layer.js#L299) 获取 WASM 堆上的 `StrokePoint` 内存视图，并通过 WebGPU 的 `writeBuffer` 写入到只读存储缓冲区（Storage Buffer）中。
2. **WGSL 宽度计算**：
   在 [stroke.wgsl](file:///home/fqmoon/code/wasm-webgpu/src/js/stroke.wgsl) 中，利用 SDF（有向距离场）算法进行笔刷渲染：
   * 顶点着色器根据笔画的 AABB 包围盒绘制四边形。
   * 片段着色器遍历存储缓冲区中的线段，使用线性插值算法计算当前像素对应的宽度：
     ```wgsl
     let w = mix(w1, w2, k); // 线性插值混合相邻两点的宽度
     let dis_rel = dis - w; // 计算距离笔画边缘的 SDF 距离
     ```

---

## 3. 画笔颜色（Color）处理流程

当前系统的画笔颜色流向相比粗细流程存在较多硬编码和未打通的环节。

### 3.1 JS 层：颜色值硬编码
在 [layer.js](file:///home/fqmoon/code/wasm-webgpu/src/js/layer.js#L162) 中，无论在笔画开始还是绘制中，调用 `sd_add_point` 时传入的颜色均被**硬编码**为 `0xFFFFFFFF`（32位无符号整数，代表不透明白色）：
```javascript
exports.sd_add_point(ctx, x, y, 0.0, width, 0xFFFFFFFF, pressure, tilt, ori, actualTime);
```

### 3.2 WASM 层：属性保持
WASM 底层在 `StrokePoint` 结构体中如实记录了 `uint32_t color`，并在合并笔画上下文（`sd_concat_strokecontext`）时保留该属性。

### 3.3 GPU 与着色器渲染层：着色器硬编码输出（阻断）
1. **着色器属性声明**：
   在 WGSL 中，`StrokePoint` 结构体中正确声明了对应的字段：
   ```wgsl
   struct StrokePoint {
       // ...
       width: f32,
       color: u32,  // 对应存储缓冲区中的颜色数据
       // ...
   };
   ```
2. **渲染计算硬编码**：
   在 [stroke.wgsl](file:///home/fqmoon/code/wasm-webgpu/src/js/stroke.wgsl#L171-L176) 的片段着色器中，完全没有使用读取到的 `points[i].color` 属性，而是采用硬编码逻辑：
   ```wgsl
   var color: f32;
   if(minDis < 0.0f) {
       color = 1.0f; 
   } else {
       discard; 
   }
   return vec4f(vec2f(color), 0f, 1f); // 实际返回 vec4f(1.0, 1.0, 0.0, 1.0)
   ```
   **结果**：所有像素只要在笔画范围内（`minDis < 0`），最终在图层持久化纹理（`persistTex`）上都会被渲染成**黄色** `RGBA(1.0, 1.0, 0.0, 1.0)`。

---

## 4. 现有局限与改进建议

### 4.1 核心局限总结
1. **界面层缺少控制终端**：页面上只有图层切换与重载，用户无法在页面上实时调整画笔的粗细上限（如基准粗细）或选择颜色。
2. **着色器颜色管线断路**：尽管 JS -> WASM -> GPU 传递了 `color` 变量，但在 WGSL Shader 中颜色计算被直接硬编码为黄色，传入的颜色配置未生效。
3. **缺少笔画级/层级颜色状态管理**：JS 端的 `Layer` 类中没有维护 `currentColor` 或 `currentBaseWidth` 等画笔状态，不支持动态修改。

### 4.2 架构改进建议（改造路径）

若要支持完整的画笔粗细与颜色设置，建议按以下步骤进行重构：

#### 第一步：打通 Shader 中的颜色读取
修改 [stroke.wgsl](file:///home/fqmoon/code/wasm-webgpu/src/js/stroke.wgsl) 片段着色器，解析传入的 `u32` 颜色（以 RGBA 格式为例）：
```wgsl
// WGSL 解包 32 位无符号整数颜色的示例代码
fn unpackColor(color: u32) -> vec4f {
    let r = f32((color >> 24u) & 0xFFu) / 255.0;
    let g = f32((color >> 16u) & 0xFFu) / 255.0;
    let b = f32((color >> 8u) & 0xFFu) / 255.0;
    let a = f32(color & 0xFFu) / 255.0;
    return vec4f(r, g, b, a);
}
```
并在 `fs_main` 中，对插值得到的点颜色进行解码输出。

#### 第二步：在 JS 中维护画笔配置状态
在 [layer.js](file:///home/fqmoon/code/wasm-webgpu/src/js/layer.js) 的 `Layer` 类中，将硬编码值替换为成员变量管理：
```javascript
export class Layer {
    constructor(...) {
        // ...
        this.baseWidth = 0.01;
        this.brushColor = 0xFFFFFFFF; // 默认白色，格式为 0xRRGGBBAA 或 0xAABBGGRR
    }
    
    setBrushColor(colorHex) {
        this.brushColor = colorHex;
    }
    
    setBaseWidth(width) {
        this.baseWidth = width;
    }
}
```
并在 `strokeStart` 和 `strokeDrawing` 调用 `sd_add_point` 时，使用 `this.brushColor` 代替 `0xFFFFFFFF`。

#### 第三步：添加 HTML 交互控件
在 [index.html](file:///home/fqmoon/code/wasm-webgpu/src/index.html) 中加入颜色选择器（`<input type="color">`）和粗细调节滑块（`<input type="range">`），在 [main.js](file:///home/fqmoon/code/wasm-webgpu/src/js/main.js) 中监听改变并同步调用 `activeLayer.setBrushColor` 与 `activeLayer.setBaseWidth`。
