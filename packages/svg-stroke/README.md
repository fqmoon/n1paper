[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# svg-stroke

把 SVG 路径的**位置和线宽**采样成笔画点列。纯算法，零依赖：不读文件、不碰 DOM、不依赖 WebGPU，也不认识 n1paper SDK。

## 输入与输出

```ts
svgPathToStrokes(pathData, {
    width,              // 笔画宽度，输入空间的单位，见下
    tolerance,          // 输出空间单位，见下
    transform?,         // 输入坐标 → 输出坐标，缺省为单位矩阵
}): Stroke[]
```

- `Stroke` 是 `{ points: { x, y, radius }[] }`，一个断开的子路径对应一条。
- 位置来自路径数据；`radius` 由本包算出来，不是调用方给的。
- 输出点的坐标就是 `transform` 作用后的坐标；本包不声明它是视图坐标还是文稿坐标。
- 闭合子路径（`z`）末尾重复首点；相邻重合点会被合并；只有 `move` 没有绘制段的子路径不产生笔画。

## 线宽与半径

`width` 是**墨水宽度**（和 SVG 的 `stroke-width` 同一个语义），不是半径；单位是路径自身坐标系的单位，也就是 `transform` 之前的那一层。本包负责两件事：

1. **半径是半宽**：`radius = width / 2`。
2. **换算到输出空间**：乘以 `widthScale(transform) = sqrt(|det|)`。均匀缩放、旋转、平移下这就是唯一的缩放因子；非均匀变换下取面积等效的那个值，是保守选择。

因此同一份路径数据配不同 `transform`，半径会跟着输出尺寸变，而调用方的 `width` 不变。

- `width` 可以是数字（整条笔画同宽），也可以是 `({ arcLength, progress, index, strokeIndex }) => number`，用来表达沿笔画变化的宽度。
- `progress` 是点在笔画里的相对位置，按弧长量出，起点 0、终点 1：细分的疏密不会让它偏斜。宽度档案用 `progress` 表达，与画布尺寸和变换都无关。
- `piecewiseWidth([[0, 4], [0.02, 20], [1, 6]])` 是用 `progress` 写宽度档案的现成实现：按 `[progress, width]` 停靠点线性插值，第一个点之前和最后一个点之后保持不变。两个停靠点就是一条匀变；三个停靠点才能先粗后细。两端都是墨水宽度，不是半径。
- 宽度为负、非有限值、或 `transform` 把平面压扁（`sqrt(|det|)` 为 0）都会抛错，不会静默产出半径 0。宽度为 0 会如实产出半径 0，是否可绘制由调用方判断。
- 本包不读样式：`style`、`stroke-width` 属性、PowerStroke 的 `offset_points` 都由调用方解析后以 `width` 传进来。

## 容差

容差是**折线允许偏离真实曲线的最大距离，单位是输出空间的单位**。它不是步长也不是点数：细分是自适应的，步长和点数都是结果。

保证是硬上界：判定时量的是控制点到**弦段**（投影夹紧到 `[0, 1]`）的距离，控制点都在 `tolerance` 以内即停。到弦段距离不超过 `d` 的点集是凸的（弦的 stadium），控制点凸包因此不会越界，曲线也不会。

用弦段而不是弦所在直线是必需的：一条与弦共线、却越过弦端点的曲线，到直线的距离是 0，会被误判为平坦。

宽度和容差是耦合的：同样的偏差在宽笔画上看不出，在细线上会露出多边形状。绑定方式（例如 `min(绝对上限, k × radius)`）由调用方决定，本包只接受一个容差值。

## 路径命令

支持 `m/M l/L h/H v/V c/C s/S a/A z/Z`。

- `m`/`M` 之后的多组坐标按规范展开为隐式 lineto。
- 弧按规范的端点→中心参数化后切成不超过 90 度的三次贝塞尔；`rx` 或 `ry` 为 0 时按规范退化为直线；端点重合的弧不产生段。一段 90 度弧的拟合误差约为半径的 2.7e-4。
- `q/Q/t/T` 及其他未实现命令抛 `SvgPathSyntaxError`，不会静默跳过。

## 不做的事

- 不解析 SVG 文档：`transform` 属性、样式、组结构都由调用方处理，本包只收一个合成好的仿射和一个宽度。
- 不读 `stroke-width`、不做 PowerStroke 的宽度插值：怎么把设计稿的宽度属性翻译成 `width`，是调用方的事。
- 不替调用方挑宽度档案：只提供逐点求值点和分段线性停靠点这一种现成曲线，停靠值与形状由调用方定。
- 不做平滑、不做半径策略。
- 不做持久化格式；产物怎么存是调用方的事。

## 开发

```bash
npm run test --workspace=svg-stroke      # node 项目，无浏览器、无 GPU
npm run typecheck --workspace=svg-stroke
```

`test/purity.test.mjs` 会扫描 `src/**/*.ts`，出现 SDK、Node 内建、浏览器全局或跨包相对路径即失败；`tsconfig.json` 也没有 DOM 类型可退回。

SVG 层面的验证也在这里：`test/fixtures/mixed-shapes.svg` 是一份带组变换、椭圆弧、隐式 lineto 与 baked outline 的文档，`test/svg-fixture.test.mjs` 读它、合成变换、采样并核对几何。包外不需要为了信任采样器去读任何 SVG。
