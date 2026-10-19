[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 画笔 baseWidth 所有权暂不迁移到 App

## 当前边界

App 通过 SDK 的活动画笔读取、修改 `baseWidth`；SDK 按 Layer 持有画笔设置，将其随 Layer 导出和导入；App 在一笔开始时固定读取的 `baseWidth`，根据 pressure 和 viewportSpeed 为每个绘制 Point 计算最终 world-space `radius` 并传给 SDK。橡皮宽度由 App 的 DrawingSurface 独立持有，初始值取自 `new Brush().baseWidth`；切换工具或 Layer 不会从活动 Layer 画笔重新读取橡皮宽度。Draw 与 Erase 最终都向 SDK 传入 world-space `radius`。当前 `baseWidth` 在宽度计算中是基础半径，不是直径。

## 暂缓事项

App 预计算每个绘制 Point 的最终 world-space `radius`，不意味着将 `baseWidth` 的所有权迁到 App。SDK 继续作为每层 Draw 画笔设置的单一权威来源；这不包含 App 已独立持有的橡皮宽度。Point 计算职责与画笔设置所有权是两个独立问题。

将 `baseWidth` 改由 App 持有，需要同时重新定义按 Layer 切换画笔、文稿导入导出及其他 SDK 调用方的画笔配置契约；橡皮宽度已有独立的 App 状态，不应重新绑定到活动 Layer。仅因 Point 的半径由 App 计算而迁移所有权，会扩大改动范围并带来双份状态或兼容性问题。

## 以后再评估

只有在明确要让 SDK 不再管理画笔设置、只管理绘制几何时，才另行设计 App 持有 `baseWidth` 的方案及其持久化、图层切换和橡皮擦语义。在此之前不迁移该状态；Point 输入接口已改为 `x`、`y`、`radius`，现有文件格式不变。
