[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Why -1paper

Handwriting apps are a bit boring. You get a handful of pens, fixed: how the ink spreads, how thick it builds, what it looks like — whoever wrote the app decided that, and there is no switch and nowhere to ask. So: make a different one, and learn WebGPU and WebAssembly properly along the way.

What makes it different is how a layer draws. You write one layer in WGSL and that decides everything about it: it takes the image underneath and returns a new one. Want the ink to smear, to glow, or to drop leaves from the nib? Do not wait for us to implement it — read the shader, change it, see it on the next frame. An agent can write it too. Get it wrong and the compiler answers with a line and a column.

That is all of it: the pen is yours.

## The name

It was going to be ipaper — i for the imaginary unit, not Apple's i. Apple had worn that out, and 0 was worn out too. So take the other side of one paper: minus one.

## Later

- An online template library, Shadertoy-style — one you can share
- A screen annotation app

# 为什么是 -1paper

市面上的手写应用都有点无聊。能挑的就那么几支笔，墨迹多粗、怎么渗开、颜色怎么叠，都写死在代码里，取决于作者当时怎么想；想让它抹开一点、亮一点，界面里没有这个开关，也没地方去问。那就做一个不一样的，顺便把 WebGPU 和 WebAssembly 学明白。

不一样的地方在一层怎么画上。你给某一层写一段 WGSL，这一层就照它画：拿到下面已经画好的图，返回一张新的。想让墨迹抹开、发光，或者叶子从笔尖掉下来，不必等我们做，自己读、自己改，改完下一帧就看得见；写的也是 agent 能替你写的语言。写错了，编译器会指出第几行第几列。

说到底就一句：笔在你手上。

## 名字

名字本来想叫 ipaper，那个 i 是虚数单位，不是苹果的 i。可苹果已经把它用滥了；退一步用 0，0 也滥了。于是反过来，站到 one paper 的反面：负一。

## 后面再说

- 一个像 Shadertoy 那样能在线分享的模板库
- 一个叠在屏幕上的批注应用
