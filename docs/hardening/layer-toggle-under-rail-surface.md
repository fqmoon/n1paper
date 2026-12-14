[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Layer 折叠/展开按钮尾部叠在 Rail 面板下方的透出问题

## 状态与范围

用户观察到：Layer Rail 收起时，折叠/展开 Tab 的 UI 实际上压在 Rail 面板下方；由于 Rail 面板是半透明的，重叠的那一段在不同浏览器上表现不一致 —— 有的能看见尾巴，有的看不见。当前实现靠一层固定尺寸的不透明遮罩把尾巴盖住，属于补丁式掩盖而非消除重叠，记录为后续 UI hardening。

影响限于视觉：Tab 命中、点击与 Rail 层的激活行为未受影响，也不涉及数据或领域模型，可以延后处理。本次仅静态阅读实现，未在具体浏览器上复现或对比。

## 当前实现与锚

- 层叠顺序决定了 Tab 在面板之下：[layer-dock.tsx](../../packages/app/src/paper-editor/layer-dock.tsx) 把 Tab 与面板容器并排放在同一个 dock 内；[style.css](../../packages/app/src/style.css) 中 `.layer-dock-body` 带 `z-index: 2`，承载 Rail 与 Sidebar，而 [layer-sidebar-toggle.module.css](../../packages/app/src/paper-editor/layer-sidebar-toggle.module.css) 的 `.toggle` 是 `position: absolute; inset-inline-end: 100%; z-index: 1`，因此整个 Tab 排在面板之后。
- 尾巴在设计上就伸进面板下方：同一 CSS 的 `.surface` 宽度为 `calc(100% + var(--tab-overlap) - var(--tab-open-press))`，`--tab-overlap: 10px`，让 Tab 在 hover / press 向外位移时尾巴仍与面板保持连接，代价是常态下这段 10px 落在面板覆盖范围内。
- Rail 面板是半透明的：[toolbar.module.css](../../packages/app/src/toolbar/toolbar.module.css) 的 `.layerRail` 使用 `background: var(--surface-bg)`，[tokens.css](../../packages/app/src/components/styles/tokens.css) 中该值为 `rgb(255 255 255 / 72%)`，并叠加 `backdrop-filter: blur(20px)`；面板之下的内容因此会被削弱但可能仍然可见。
- 现有遮罩写在 [style.css](../../packages/app/src/style.css) 的 `.layer-dock[data-open='false'] > .layer-dock-body::before`：用不透明的 `--surface-bg-solid`、固定在 `top: calc(50% - 22px)`、`left: 0`、`24px × 44px` 的矩形，以 `z-index: -1` 排在 Rail 之下，挡住透出的尾巴。
- 这个遮罩依赖几件事同时成立：只在收起态生效、Tab 的几何（44px 高、24px 宽、垂直居中）与遮罩常量保持一致、以及浏览器在带 `backdrop-filter` 的合成层内对 `z-index: -1` 子元素的绘制/合成顺序与预期一致。最后一条正是不同浏览器表现不一致的合理来源 —— 带 `backdrop-filter` 的元素会建立自己的合成层与层叠上下文，负 z-index 遮罩在不同引擎下可能落在不同的合成阶段。

## 预期形态

- Tab 与 Rail 的重叠关系本身应当是确定的，而不是“叠上去再想办法盖住”：无论引擎如何合成，面板覆盖区域都不应露出 Tab 的尾巴。
- 不依赖对 `backdrop-filter` 元素下方负 z-index 子元素的合成细节；Chromium、WebKit、Firefox 上观感一致。
- 保留现有交互：hover / press 外移时尾巴与面板之间不出现缝隙；Tab 向左扩展的命中区（`::before` 的 20px 延伸）不回归；展开态 Sidebar 不透明时的行为与布局不变。

## 后续处理与验收方向

候选手段包括让 Tab 的绘制边界止于面板边缘、让面板在对应条带内保持不透明，或调整 Tab 与面板的层叠归属；本记录不锁定实现方案。

- 收起与展开切换、hover / press、减少动态效果偏好下，重叠条带不再出现可见线条或色块。
- 覆盖不同 DPR、页面缩放，以及 Rail 高度受限（内容多、需要滚动）与内容很少两种几何。
- 展开态 Sidebar、Tab 命中区扩展与键盘焦点圈不回退；删除或保留现有 `::before` 遮罩时，需同步确认没有依赖它的布局假设。
