[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# svg-stroke

把 SVG 路径的**位置**采样成笔画点列。纯算法，零依赖：不读文件、不碰 DOM、不依赖 WebGPU，也不认识 n1paper SDK。

## 输入与输出

```ts
svgPathToStrokes(pathData, {
    tolerance,          // 输出空间单位，见下
    transform?,         // 输入坐标 → 输出坐标，缺省为单位矩阵
    radius?,            // number 或 ({ arcLength, index, strokeIndex }) => number
}): Stroke[]
```

- `Stroke` 是 `{ points: { x, y, radius }[] }`，一个断开的子路径对应一条。
- 输入只取位置。`style`、`stroke-width`、`fill`、端点形状都不读；半径由调用方给。
- 输出点的坐标就是 `transform` 作用后的坐标；本包不声明它是视图坐标还是文稿坐标。
- 闭合子路径（`z`）末尾重复首点；相邻重合点会被合并；只有 `move` 没有绘制段的子路径不产生笔画。

## 容差

容差是**折线允许偏离真实曲线的最大距离，单位是输出空间的单位**。它不是步长也不是点数：细分是自适应的，步长和点数都是结果。

保证是硬上界：判定时量的是控制点到**弦段**（投影夹紧到 `[0, 1]`）的距离，控制点都在 `tolerance` 以内即停。到弦段距离不超过 `d` 的点集是凸的（弦的 stadium），控制点凸包因此不会越界，曲线也不会。

用弦段而不是弦所在直线是必需的：一条与弦共线、却越过弦端点的曲线，到直线的距离是 0，会被误判为平坦。

## 路径命令

支持 `m/M l/L h/H v/V c/C s/S a/A z/Z`。

- `m`/`M` 之后的多组坐标按规范展开为隐式 lineto。
- 弧按规范的端点→中心参数化后切成不超过 90 度的三次贝塞尔；`rx` 或 `ry` 为 0 时按规范退化为直线；端点重合的弧不产生段。一段 90 度弧的拟合误差约为半径的 2.7e-4。
- `q/Q/t/T` 及其他未实现命令抛 `SvgPathSyntaxError`，不会静默跳过。

## 不做的事

- 不解析 SVG 文档：`transform` 属性、样式、组结构都由调用方处理，本包只收一个合成好的仿射。
- 不做样式推导、平滑、半径渐变策略。
- 不做持久化格式；产物怎么存是调用方的事。

## 开发

```bash
npm run test --workspace=svg-stroke      # node 项目，无浏览器、无 GPU
npm run typecheck --workspace=svg-stroke
```

`test/purity.test.mjs` 会扫描 `src/**/*.ts`，出现 SDK、Node 内建、浏览器全局或跨包相对路径即失败；`tsconfig.json` 也没有 DOM 类型可退回。

SVG 层面的验证也在这里：`test/fixtures/mixed-shapes.svg` 是一份带组变换、椭圆弧、隐式 lineto 与 baked outline 的文档，`test/svg-fixture.test.mjs` 读它、合成变换、采样并核对几何。包外不需要为了信任采样器去读任何 SVG。
