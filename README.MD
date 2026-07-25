# 简述

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

这是一个WebGPU+WASM（C语言）的电子手写笔记项目，起因在于我想学习WebGPU和C语言，以及市面上没有一个如我所想的特定功能的软件。

特色功能：与一般的笔记不同，该项目的灵魂在于双图层叠加。
- 底部图层为正文层，不支持画布缩放、移动，支持橡皮擦擦除。
- 顶部图层为草稿层，支持无限画布功能，但不支持橡皮擦，只支持全部清除

特别的：不支持草稿层内容导出到正文层，这是为了以誊抄为手段实现必要的摩擦力。

*目前是项目中期，已经实现了重要的、基本的图层功能，笔画渲染开发中，交互也需要完善。*

# roadmap

当前项目还在初期开发阶段，功能和实现经常变动。

- [x] JS和WASM框架打通
- [x] 支持笔画绘制
- [x] 笔画BATCH渲染
- [x] 绘制过程中的笔画增量渲染
- [x] 画布缩放、移动
- [x] 图层叠加
- [x] 笔画擦除
- [x] 笔画支持redo/undo
- [ ] 笔记数据导入、导出
- [ ] 模拟真实书写，支持笔锋
- [ ] 笔画抗锯齿
- [ ] 多画布切换

# 项目编译

执行 `./tools/build-all.sh` 一键编译脚本，即可将项目打包编译至 `./dist/` 目录。开发中，运行 `npm run dev` 来启动 Vite 本地开发服务器。

# 代码地图

- `./` 项目根目录
  - `index.html`: 全局网页入口文件
- `./src/` 整体源码目录
  - `./src/js/` JS源码目录
    - `main.js`: 应用程序入口，负责初始化和启动。
    - `layer.js`: 实现图层数据与状态管理，处理笔画绘制逻辑。
    - `layer.test.mjs`: `layer.js` 的单元测试文件。
    - `render-context.js`: 封装 WebGPU 渲染所需的上下文和核心对象。
    - `strokes-gpu-object.js`: 管理笔画数据在 GPU 端的缓冲区与资源。
    - `touch-manager.js`: 处理来自触摸板和鼠标的输入事件。
    - `viewer.js`: 管理视图状态（如位置、缩放）和坐标变换。
    - `webgpu-renderer.js`: 实现基于 WebGPU 的核心渲染逻辑。
    - `stroke.wgsl`: 定义笔画顶点处理的着色器代码。
    - `texture.wgsl`: 定义纹理处理的着色器代码。
    - `touch/`: 触摸与手势操作状态目录。
      - `operation-state.js`: 管理操作（如绘制、平移、缩放）的状态机。
      - `touch-state.js`: 触摸状态基类（定义了生命周期钩子）。
      - `none-touch-state.js`: 无操作时的默认状态。
      - `drawing-touch-state.js`: 绘制笔画时的操作状态。
      - `dragging-1-pointer-touch-state.js`: 单指/鼠标拖动画布操作状态。
      - `dragging-2-pointer-touch-state.js`: 双指缩放与平移画布操作状态。
  - `./src/wasm/` 底层计算模块的 C++ 源码及胶水模块生成目录
    - `wasm_core.js`: 编译自动生成的 JS 胶水脚本，作为前端与二进制交互的接口。
    - `./src/wasm/src/` WASM 的 C 语言源码。
    - `./src/wasm/third_party/` WASM 的三方库（如数学库 cglm、 数据结构库 uthash）。
    - `./src/wasm/build/` WASM 编译的本地工作目录。
- `./public/` 公共静态托管目录
  - `./public/wasm/wasm_core.wasm` 编译自动生成的二进制文件，由网页动态加载请求。
- `./dist/` 打包生成的最终生产环境目标目录。
- `./tools/` 工具脚本目录
  - `./tools/build-all.sh` 一键编译与打包脚本。
  - `./tools/wasm-compile.sh` 编译底层计算模块并将产物拷贝到对应目录的脚本。
  - `./tools/serve.py` （备用）支持 HTTPS 的开发测试服务器。

# License

MIT License © 2026 [fqmoon](https://github.com/fqmoon)
