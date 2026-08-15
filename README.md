[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# -1paper

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

这是一个WebGPU+WASM（C语言）的电子手写文稿项目，起因在于我想学习WebGPU和C语言，以及市面上没有一个如我所想的特定功能的软件。

特色功能
- 支持多图层，类似于PS
- SDF渲染笔画，而非点渲染
- 后期会有一些动画笔画效果？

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
- [ ] 文稿数据导入、导出
- [ ] 模拟真实书写，支持笔锋
- [ ] 笔画抗锯齿
- [ ] 多画布配置

# 项目编译

- `npm run dev` 运行开发服务器
- `npm run test` 测试
- `npm run build` 打包

# License

MIT License © 2026 [fqmoon](https://github.com/fqmoon)
