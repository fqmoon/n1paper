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
- [ ] 多画布配置

# 项目编译

- `npm run dev` 运行开发服务器
- `npm run test` 测试
- `npm run build` 打包

# License

MIT License © 2026 [fqmoon](https://github.com/fqmoon)
