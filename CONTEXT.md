[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# N1Paper 文稿

N1Paper 是用于编辑带图层手写内容的文稿应用。本文只定义该应用的领域术语。

## Language

**文稿 (Paper)**:
可编辑的完整文档，由文稿级元数据和一个或多个图层组成。
_Avoid_: 笔记, Note

**图层 (Layer)**:
文稿内可独立保存和加载的绘制数据单元。

**N1Paper SDK**:
嵌入宿主 canvas 的双图层文稿编辑器，只提供绘制、视图和文件字节接口，不读取或操作宿主 DOM。

**App**:
-1paper 的应用宿主，负责工具栏、PointerEvent、文件、IndexedDB 与状态提示。

**笔画样本 (Stroke Sample)**:
由宿主从输入事件转换出的归一化 `{ x, y, pressure, tilt, ori, time }`；SDK 不接收 DOM 事件。

**画笔 (Brush)**:
用于采集新笔画输入的交互工具；其参数只影响随后创建的笔画，不是图层材质参数。

**画笔材质 (BrushMaterial)**:
由图层拥有的完整、可持久化 WGSL 渲染配置；材质行为直接由 Shader 源码定义，不提供独立参数模型。
