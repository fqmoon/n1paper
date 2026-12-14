[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 诊断导出的语言

## 状态与当前问题

[ADR 0025](../adr/0025-app-localization.md) 定「诊断导出固定英文，不随界面语言」，理由是它的读者是 bug 报告与 agent。现状相反：导出文本仍是中文。

这不是漏译，也不是没排到的迁移。导出文本的措辞本身就是产物，改成英文是**改写措辞**，与各阶段「中文逐字不变」的 Gate 方向相反，所以在阶段 5 的准备期就把它摘出去另开（[阶段 5 实施方案](../progress/app-i18n-phase5.md) 的 Deferred / D3），至今未开工。

## 现状与锚

- 段落标题、字段名、表头都是中文：`应用版本:`、`画布 #0:`、`指针事件:`、`指针边界:`、`指针发布:`、`— 控制台（最早在前）—`。锚：`packages/app/src/diagnostics/format.ts`
- 行内诊断同样是中文：`画布内=是`、`压力=`、`倾斜=`、`可信=`、`命中=`。锚：`packages/app/src/input/canvas-input.ts`
- 兜底文案也是中文：`<无法描述的日志参数>`、`未处理的 Promise 拒绝: …`。锚：`packages/app/src/diagnostics/console-capture.ts`
- 三个用例锁着这些中文原文，改措辞必须同步改断言：`diagnostics/format.test.mjs`、`input/canvas-input-diagnostics.test.ts`、`diagnostics/console-capture.test.mjs`。
- 界面侧不受影响：设置里的入口文案（`Diagnostics Log` / `Export` / `Diagnostics log downloaded`）已在字典里，随界面语言走。

## 不顺手改的原因

这一批文案的读者是写 issue 的人与阅读 issue 的 agent，不是操作界面的用户。跟着界面语言变会让同一份导出在两种语言下有两套字段名，跨 issue 比对与让 agent 解析都要多做一层判断。

另一个原因是它与多语言的迁移方向相反：其余各面要求中文逐字不变、只把取值路径挪进字典，这里要动的恰恰是中文字面本身。

## 后续处理与验收方向

- 把 `format.ts` 的段落标题、字段名、表头与 `canvas-input.ts` 的行内诊断、`console-capture.ts` 的兜底文案逐条改成英文，保持字段顺序、数值格式与分段结构不变。
- 同步更新上述三个用例的中文断言；改动范围应止于措辞，不借机调整采样、格式或归档结构。
- 验收看导出件本身：两种界面语言下导出的 `diagnostics.txt` 应当完全一致，且只含英文标签与既有的环境值。
- 完成前，英文界面走查里这些中文行不算漏译，属本条目覆盖的范围。
