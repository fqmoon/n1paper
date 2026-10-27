[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# -1paper

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

这是一个 WebGPU + WebAssembly（纯C语言）的电子手写文稿项目，起因在于我想学习WebGPU和C语言，以及市面上没有一个如我所想的特定功能的软件。

特色功能
- 全局效果，不只传统的笔刷
- 动画效果，非静态稿纸
- 多图层的无限画布，组装渲染管线

*核心绘制、文稿管理与 Shader 功能已基本实现，目前主要完善界面、交互体验与稳定性。*

# roadmap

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
- [x] 轨迹平滑
- [x] 自定义shader参数面板
- [x] 指标相关shader效果
- [x] 公共 UI 组件与交互反馈统一
- [x] 图层管理与 Shader 参数侧栏
- [x] 文稿与图层侧栏的自适应布局
- [x] UI 视觉完善与触屏体验验收
- [x] 交互边界与稳定性完善
- [x] 持久化状态渲染 pipeline
- [ ] 更多内置 Shader 模板
- [ ] app帮助信息
- [ ] LOGO设计

# 项目编译

- `npm run dev` 运行开发服务器
  - 推荐从仓库根目录执行；该命令会先构建 SDK debug 产物，再启动 App dev，并持续监听 SDK 构建输入的变化。
  - SDK 源码、Shader 文档、WASM 源码与头文件、构建脚本及配置变更后，会防抖执行完整的 SDK debug 构建；构建串行运行，构建期间发生的新变化会继续触发重建。后续构建失败时会输出错误，并继续监听，修正后保存即可重试。
  - 按 `Ctrl+C` 会一起停止 SDK 监听、正在运行的构建和 App dev。可通过 `npm run dev -- --port 8081 --strictPort` 向 App dev 传递 Vite 参数。
  - `packages/app` 下的 `npm run dev` 仅启动 App，不包含 SDK 构建与监听；直接执行前必须确保 `packages/sdk/dist` 已存在且是最新的。App 不直接解析 SDK source。
  - [UB] Vite dev 模式下刷新页面时，可能短暂出现无样式内容闪烁（FOUC），并导致窄屏侧栏播放一次收起过渡；vite build + vite preview 下不复现，当前视为开发环境加载时序现象，不作为产品缺陷处理。
- `npm run test` 测试
- `npm run build` 打包

# License

MIT License © 2026 [fqmoon](https://github.com/fqmoon)
