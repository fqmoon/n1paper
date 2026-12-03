[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# n1paper

用 WebGPU 与 WebAssembly 写的手写引擎：图层、渲染调度、编辑命令、`.n1paper` 文稿字节都在这里；DOM、输入事件、浏览器存储留在宿主。

A handwriting engine on WebGPU and WebAssembly — layers, render scheduling, editing commands and `.n1paper` bytes. Your DOM, your input events and your storage stay yours.

仓库与完整文档（中文）：<https://github.com/fqmoon/n1paper>  
Shader 规范：`n1paper/shader-api.md`（可以交给 agent 读）

## 安装

```bash
npm i n1paper
```

纯 ESM，只支持 `import`。运行环境必须有 WebGPU。

## 最小用法

```js
import { N1Paper } from 'n1paper';

const paper = await N1Paper.create({
    canvas: document.querySelector('canvas'),
    // wasm 与 JS 同版本发布；两者版本不一致时 SDK 拒绝启动
    wasmUrl: new URL('n1paper/n1paper-core.wasm', import.meta.url).href,
    layers: [{}, { shaderSource: glowShader }],
});

// x、y 是归一化的视图坐标，radius 是调用方算好的最终世界半径
paper.beginStroke({ x: 0.0, y: 0.0, radius: 0.004 });
paper.addStrokePoint({ x: 0.1, y: 0.02, radius: 0.005 });
paper.endStroke();
paper.requestRender();
```

`N1Paper.create()` 失败时抛 `WebGPUUnavailableError`，`reason` 区分三类原因：非安全上下文、浏览器没有 WebGPU、有 `navigator.gpu` 却没有 adapter。

## 输入归宿主

SDK 不监听事件、不归一化坐标、也读不到压力：

- **笔画**：压力、速度、倾角、采样时机都由你决定，折进每个点的 `radius` 再交进来。`x`、`y` 是有限的视图坐标，可以落在画布外。
- **指针**：`setPointerState()` 发布一份快照（位置、设备类别、动作、工具类别与粗细），shader 通过 `n1_pointer()` 读它；指针离开时调 `clearPointerState()`。工具是指针的属性——没有指针就没有工具。
- **视图**：`pan()`、`zoomAt()`、`transformView()` 由你的手势驱动；图层的平移缩放可以联动，也可以各自独立。

## 图层与 Shader

一个文稿由若干图层组成，每层是一段可编辑的 WGSL：

```js
paper.layers.items              // 按合成顺序
paper.layers.active             // 当前激活层，非 null
const layer = paper.layers.add();

const material = layer.getBrushMaterial();
await material.setShaderSource(myShaderSource);
material.getParameterDefinitions();   // 面板就按它生成
material.getParameterValues();
material.setParameter('width', 0.012);
material.getShaderCompilationDiagnostics();   // 非空即说明这份源码没编译通过
material.isUsingFallbackPipeline();           // 编译失败后已回退默认笔
```

改掉某一层的 shader，就改掉了那一层画出来的效果。参数与默认值由 shader 在元信息块里自己声明，见 `n1paper/shader-api.md`。

## 文稿文件

`exportPaperFile()` 返回 `Uint8Array`，`importPaperFile()` 接受同样的字节：

```js
const bytes = paper.exportPaperFile();
await paper.importPaperFile(bytes);   // 事务性：全部图层解析成功才替换当前文稿
```

写文件、存 IndexedDB、做同步都是宿主的事。导入结果里带着 shader 版本与参数恢复的警告，不阻止整份文稿加载。

## 渲染与事件

- `requestRender()` 请求一帧；`captureImage()` 取回最近一次成功输出的 `ImageBitmap`。
- `paper.animation` 控制跨帧动画时钟：`setFrameRate()`（`0` 冻结、`Infinity` 跟随显示器）、`pause()`、`resume()`、`setTime()`。
- 事件：`contentchange`、`viewchange`、`frame`、`rendererror`、`devicelost`。`frame` 表示合成命令已提交，`rendererror` 表示这一帧没有成功输出。

## 不是它管的事

不做 UI，不做工具栏与图层面板，不做文件下载与 IndexedDB，不做快捷键，不做坐标平滑——这些都在宿主侧。SDK 只承诺：给它 canvas、wasm 地址和归一化样本，它给出可见的文稿与可导出的字节。

## 版本与兼容

- SDK 版本与 WASM 版本必须一致，不一致直接拒绝启动。
- Shader API 有独立版本号，当前值见 `SHADER_API_VERSION`；低于兼容下限的源码不参与组合，回退默认笔并给出警告。
- 文稿格式是 0.x，仍在改；重要的文稿请导出保存。

## License

MIT © 2026 [fqmoon](https://github.com/fqmoon)
