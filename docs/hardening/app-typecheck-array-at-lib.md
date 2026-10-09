[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# App typecheck 的 Array.at 类型库不匹配

## 现有问题

从根目录运行 `npm run typecheck --workspace=n1paper-app`，会报告三处 TS2550：普通数组的 `at()` 不在当前配置的类型库中。

`packages/app/tsconfig.json` 的 `target` 和 `lib` 均使用 ES2020，且将 `src/**/*.ts` 与 `src/**/*.tsx` 纳入检查，包含测试文件。以下测试断言使用了需要 ES2022 类型声明的 `Array.prototype.at()`：

- `packages/app/src/input/canvas-input.test.ts`：位置平滑测试中的 `output.at(-1)`。
- `packages/app/src/input/interaction-machine.test.ts`：笔画回填测试中的 `snapshots[3].at(-1)`。
- `packages/app/src/input/interaction-machine.test.ts`：位置窗口测试中的 `output.at(-1)`。

这是静态类型库与测试使用的 API 不匹配；本次浏览器测试未出现对应的运行时错误。

## 与 Brush Popover 迁移的关系

已核对迁移前的基线提交 `445be3f`：以上三处断言及 ES2020 配置均已存在。基线行号分别为 `canvas-input.test.ts:595`、`interaction-machine.test.ts:264` 和 `interaction-machine.test.ts:380`。本次修改没有引入这些 `at()` 调用，也没有修改 TypeScript 配置；Canvas 输入测试扩展仅使第一处断言的行号前移。

Brush Popover 迁移验证期间，根目录测试全部通过（65 个文件、1079 项测试），生产构建通过。临时覆盖类型库的以下检查也通过：

```bash
./node_modules/.bin/tsc --noEmit --project packages/app/tsconfig.json --lib ES2022,DOM,DOM.Iterable
```

该命令只用于区分现有配置问题与新增类型错误，未修改项目配置，也不代表原始 `typecheck` 已通过。

## 范围与状态

记录为待处理的开发检查 Debt。本问题会使常规 App typecheck 失败，值得后续处理，但不阻塞本次 Material 入口迁移，无需因此扩大 UI 修改范围。

后续需根据项目支持的运行环境，决定调整类型库还是替换测试中的 `at()` 用法。提高 `lib` 只增加类型声明，不会提供运行时 polyfill；不应直接据此提高运行环境要求。

处理后应使原始 `npm run typecheck --workspace=n1paper-app` 通过，且保持相关笔画断言与运行环境兼容性。本次仅记录问题，未修复实现或配置。
