[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# IndexedDB 测试删库阻塞分析

## 现象

浏览器测试偶发失败：

```text
FAIL  packages/demo/src/browser-storage.test.mjs > loadPaperBytes returns null when no PAPER has been saved
Error: Could not delete the n1paper database
```

异常来自测试的 `afterEach` 清理，而不是 `loadPaperBytes()` 返回值断言。清理调用
`indexedDB.deleteDatabase('n1paper')` 后收到 `blocked` 事件，测试随即将其判为失败。

## 原因

`loadPaperBytes()` 当前在 IndexedDB `get` 请求触发 `success` 时返回读取结果。请求成功只表示读取请求已经完成，不保证所属的只读 transaction 已经触发 `complete`。

函数随后在 `finally` 中调用 `database.close()`。如果 transaction 尚未完成，连接会先进入待关闭状态，等 transaction 结束后才真正关闭。测试在读取 Promise 返回后立即执行删库，因此存在以下时序窗口：

1. `get` 请求成功，`loadPaperBytes()` 返回结果；
2. transaction 尚未完成，数据库连接尚未真正关闭；
3. `afterEach` 立即请求删除数据库；
4. 删除请求因仍存在连接而触发 `blocked`；
5. 测试的 `onblocked` 处理器立即拒绝 Promise。

因此，该失败是读取完成边界与测试清理时序之间的竞态。`blocked` 本身也不是删除请求的最终失败结果；阻塞连接关闭后，删除请求仍可能继续完成，但当前测试会在收到事件时立刻失败。

## 验证

在允许监听本地 browser runner 端口的环境中执行：

```text
npx vitest run packages/demo/src/browser-storage.test.mjs --reporter=verbose
```

结果为 1 个测试文件、3 个测试全部通过。

继续执行完整浏览器测试：

```text
npx vitest run --reporter=verbose
```

结果为 11 个测试文件、67 个测试全部通过，包括真实 WebGPU 相关测试。单独运行和完整运行均未稳定复现用户观察到的失败，符合时序敏感竞态的特征，不能据此认为问题不存在。

沙箱内运行时曾在执行任何测试断言前失败：

```text
listen EPERM: operation not permitted 127.0.0.1:9000
```

这是环境禁止监听端口，不属于本问题的测试结果。

## 建议修复方向

从生产代码消除时序窗口：读取请求成功后先保存或校验结果，等只读 transaction 触发 `complete` 后再完成 `loadPaperBytes()` 的 Promise。这样函数返回时 transaction 已完成，`finally` 中的连接关闭不再等待仍在进行的 transaction。

测试可以继续把意外的长期 `blocked` 视为连接泄漏信号，不必用放宽清理断言来掩盖生产代码的生命周期问题。

本文仅记录分析和建议，未实施代码修复。
