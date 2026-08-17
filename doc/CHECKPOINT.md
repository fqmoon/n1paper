[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# CHECKPOINT

## Issues

- [ISSUE] `packages/demo/src/app.js` 尚未实现双指状态机；第二个 Pointer 仅取消当前笔画，未触发双指平移或缩放。
- [ISSUE] `packages/sdk/src/n1paper.js` 的默认 WASM 在 SDK 构建后成为 `data:` URL，未按约定使用相对包资源，且与 `dist/wasm/wasm_core.wasm` 重复交付。

## Decisions

## Constraints

## Risks

- [RISK] 删除的 `src/js/app-events.test.mjs` 与 `src/js/main.test.mjs` 共 9 组回归未等价迁移；当前缺少事件、PAPER 原子导入和 Demo Pointer 状态测试。

## Questions

## Next Actions

## Facts
