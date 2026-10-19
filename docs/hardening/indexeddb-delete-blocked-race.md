[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# IndexedDB 测试删库阻塞分析

## 状态

原 `loadPaperBytes()` 在读取请求 success 时提前返回造成的竞态已由存储层替换消除，不再列为待修复问题。旧函数与旧测试路径均已移除。

当前 [IndexedDB 事务封装](../../packages/app/src/storage/indexed-db.ts) 的 `run()` 会等待 `Promise.all([operationResult, completion])`，其中 `completion` 由 transaction 的 `complete` / `abort` / `error` 决定；只在操作结束后的 `finally` 中关闭数据库。读取成功返回已覆盖原分析要求的事务完成边界。

本次仅静态核对实现，没有重新运行存储测试，也不据此断言所有来源的 `blocked` 都已消除。

## 原现象与原因（历史记录）

旧测试曾报告 `Could not delete the n1paper database`。失败来自 `afterEach` 的 `indexedDB.deleteDatabase('n1paper')` 收到 `blocked`，并非读取结果断言。

旧读取函数在 `get` 请求 success 时返回；请求完成不保证只读 transaction 已经 complete。`database.close()` 会等待仍在进行的事务，测试在读取 Promise 返回后立即删库，因连接尚未真正关闭而存在竞态窗口。`blocked` 也不是删库请求的最终失败结果。

当时单独运行和完整运行均未稳定复现；这段历史验证既不能否定当时的竞态，也不能作为当前存储实现的测试结果。

## 当前回归与边界

相关代码与测试现位于：

- [storage/browser-storage.ts](../../packages/app/src/storage/browser-storage.ts)：Workspace / 模板数据访问。
- [storage/indexed-db.test.ts](../../packages/app/src/storage/indexed-db.test.ts)：事务读写、失败中止及测试结束时的删库清理。
- [storage/browser-storage.test.ts](../../packages/app/src/storage/browser-storage.test.ts)：数据库读写与每次测试后的删库清理，仍将意外 `blocked` 视为失败。

保留删库清理与连接释放的回归保护。若再次出现 `blocked`，应按当前连接、事务和多页面生命周期重新定位，而不是沿用已删除函数的原因或放宽断言。
