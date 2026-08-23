[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 架构决策记录 (ADR)：Emscripten glue 后处理与宿主 WASM URL

## 状态

已批准 (Approved)

## 背景

SDK 使用 Emscripten 生成 `n1paper-core.js` glue 和独立的 `n1paper-core.wasm`。Emscripten glue 默认会通过
`new URL('n1paper-core.wasm', import.meta.url)` 推导 WASM 地址；经过 Vite bundle 后，这个地址可能相对
bundle 位置解析，而不是相对实际的 package asset 或宿主部署位置解析。

SDK 的公共初始化契约已经要求宿主显式传入 `wasmUrl`。因此，默认的 `import.meta.url` fallback
与 SDK 的资源所有权边界不一致，也不应由 Vite 在打包阶段隐式修补 Emscripten 产物。

## 决定

1. Emscripten glue 被视为构建中间产物，而不是手工维护的 SDK 源码。
2. 每次 Emscripten debug/release 编译完成后，执行 `post-process-glue.mjs`，将 glue 中唯一的
   `new URL('n1paper-core.wasm', import.meta.url)` 定位表达式替换为 `'n1paper-core.wasm'`。
3. 后处理必须命中目标恰好一次。命中 0 次或多次都直接失败，并且失败时不得写回 glue，防止
   Emscripten 升级后静默产生错误产物。
4. SDK 运行时继续通过 `N1Paper.create({ wasmUrl })` 传入宿主资源地址，并通过 Emscripten 的
   `locateFile` 将 `.wasm` 请求映射到该地址。SDK 不根据自身 JavaScript bundle 位置推导 WASM URL。
5. Vite 不再承担 glue 修补职责，只负责以 debug/release 配置构建 SDK JavaScript。
6. `verify-dist.mjs` 必须拒绝最终 `dist/n1paper.js` 中残留的 `n1paper-core.wasm` 与 `import.meta.url`
   组成的静态定位表达式。

构建顺序固定为：

```text
Emscripten build
→ post-process glue
→ Vite bundle SDK
→ copy n1paper-core.wasm
→ verify dist
```

## 决策依据

### 1. 明确资源所有权边界

宿主负责 npm、CDN、Vite、Webpack 或其他部署环境中的 WASM 资源 URL；SDK 只消费宿主传入的
`wasmUrl`。这样 JavaScript bundle 的部署位置不会隐式决定 WASM 的部署位置。

### 2. 将脆弱耦合限制在生成物边界

Emscripten 输出格式确实需要被检查，但这种耦合属于编译产物适配，而不是 Vite 的通用 bundle
逻辑。后处理脚本在编译后立即校验并失败，能够把 Emscripten 输出变化转换为明确的构建错误。

### 3. 保持独立 WASM 发布形态

SDK 继续发布独立的 `n1paper.js` 与 `n1paper-core.wasm`，不把 WASM 内联到 JavaScript，也不要求
宿主采用特定的 bundler asset 推导方式。

## 考虑过的替代方案

### 在 Vite transform 中修改 glue

该方案能在单次 SDK 打包中完成替换，但把 Emscripten 输出格式和资源策略隐藏在 bundler 配置中，
且无法明确保证其他 glue 消费路径使用同一语义。未采用。

### 保留 `import.meta.url` fallback

该方案依赖 bundle 后的模块位置，无法覆盖 package asset、CDN 和宿主自定义部署路径；也会使
显式 `wasmUrl` 契约失去唯一资源入口。未采用。

## 后果

- debug/release 构建各增加一个很小的 glue 后处理步骤，并且需要在 Emscripten 输出变化时维护
  目标匹配规则。
- 构建失败会更早暴露 glue 结构变化，避免生成看似成功但运行时加载错误的 SDK bundle。
- SDK 对外 API 和发布物不变；宿主仍需显式获得 WASM URL 并传给 `N1Paper.create()`。
