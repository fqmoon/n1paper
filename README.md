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
- [x] 画布缩放、移动
- [x] 图层叠加
- [x] 笔画擦除
- [x] 笔画支持redo/undo
- [x] 文稿数据导入、导出
- [x] app 与 sdk 的 npm 工程化改造
- [x] 引入工作区，支持多画布
- [x] APP的UI架构改造升级
- [x] 鼠标交互升级
- [x] typescript 化改造
- [x] 图层数量可以自由配置
- [x] 工具栏升级，支持画笔参数
- [x] 可编辑的SHADER
- [x] 笔刷模板库与画笔特效
- [x] 异常处理
- [x] 动态笔刷
- [x] 渲染性能优化
- [x] 基于layer的复合渲染管线
- [x] 纸张材质
- [x] 交互优化
- [x] 模板库预览和动画
- [ ] 收尾工作
- [ ] UI面板

# 项目编译

- `npm run dev` 运行开发服务器
  - 推荐从仓库根目录执行；该命令会先构建 SDK debug 产物，再启动 App dev。
  - `packages/app` 不能直接独立执行 `npm run dev`。如需直接执行，必须先确保 `packages/sdk/dist` 已存在且是最新的；App 不直接解析 SDK source。
  - SDK 修改后，已运行的 App dev 不会自动重编译 SDK。需要手动执行 `npm run build:debug --workspace=n1paper`，再启动或刷新 App dev。
  - [UB] Vite dev 模式下刷新页面时，可能短暂出现无样式内容闪烁（FOUC），并导致窄屏侧栏播放一次收起过渡；vite build + vite preview 下不复现，当前视为开发环境加载时序现象，不作为产品缺陷处理。
- `npm run test` 测试
- `npm run build` 打包

# License

MIT License © 2026 [fqmoon](https://github.com/fqmoon)
