[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Logo

`logo.svg` 是 Logo 中心线的位置参考，不是最终效果，也不是引擎的输入定义。

文件里要采用的只有路径点的位置。颜色、粗细、路径连接、端点形状和填充都不是参考，也和设计意图不一致。神奇描边只是绘制时的示意。浏览器能直接看到粗细变化，是因为 Inkscape 把示意烤成了填充轮廓，不是这个效果本身被保留了下来。

引擎里的笔画是一串点，每个点只有位置和半径。点与点之间只有直线连接，渲染用这些直线段的距离场画出来。SVG 的曲线不能原样放进去。要先取中心线，再采样、插值成这种点列。半径和颜色都在这一步生成，不从 SVG 读。样式和动态效果也由引擎决定。最终效果以引擎为准。

读位置时用中心线，不要用烤进可见路径的那圈轮廓。中心线存在 Inkscape 的 original path 里。

采样由 `packages/svg-stroke` 完成（纯算法，取位置与线宽）。App 在**构建期**读这个文件，产出提交型数据 `packages/app/src/logo/logo-strokes.ts`；运行期不读 SVG，也不做采样。布局、容差与宽度的取值记录在 [中心线转笔画](../idea/logo-centerline-strokes.md)。
