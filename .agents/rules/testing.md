[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 测试规则

## 机器本地流程

开始任何浏览器测试前，先检查仓库根目录下是否存在 `tmp/testing-local.md`。`tmp/` 不纳入版本控制，该文件记录当前这台机器实际的 provider、浏览器启动与连接方式。

- 存在：按其记录的流程执行。其中与本文冲突的**机器本地信息**（provider、浏览器位置、连接 endpoint）以该文件为准；本文的强制项（能力探查必须执行、不得跳过、失败即停）仍然适用，不得因该文件而被绕过。
- 不存在：按本文默认流程执行。

## 测试入口与浏览器

- 常规测试在仓库根目录运行 `npm test`，由根配置统一调度 App browser、SDK browser 和 SDK node 测试。
- 仅在调试特定项目时单独运行 App 或 SDK 测试；不得与根目录测试或同一项目的另一测试进程并行，避免 browser API 端口和 session 冲突。
- 浏览器测试使用项目配置的 provider 和启动方式，明确确认实际承载测试的浏览器实例；不得仅凭默认启动程序、浏览器名称或运行平台推断 WebGPU 可用。环境与 provider 说明见 `docs/dev/browser-test-environment.md`。
- 需要指定浏览器时，仅对当次运行设置启动参数；不得为绕过能力检查而擅自更换 provider 或另启浏览器实例。
- 使用 preview provider 时，每个 runner session 只打开一次当前输出的 URL，不得复用上一轮 session URL 或重复打开已由测试运行器启动的页面。

## WebGPU 能力探查

能力探查以 **browser session** 为粒度。同一 session 只需确认一次；换浏览器、换 provider 或重启 runner 后，之前的结论作废，必须重新确认。

每个 browser project 都包含一个强制的 WebGPU 能力测试，在承载本轮测试的同一个浏览器 session 内执行。它分两层：

1. 读环境状态：页面处于安全上下文、存在 `navigator.gpu`、能取得非 fallback 的 adapter、能创建 device、能用项目采用的格式和 usage 配置 canvas context。
2. 走最短真实路径：用项目真实 renderer、绑定布局和 WGSL 完成一次渲染、GPU 命令提交与像素读回，结果符合预期，且无 validation error、无非主动销毁导致的 device loss。

能力测试应把实际浏览器与页面信息、各层结果、adapter 信息和相关 device limits 输出到本轮日志。

该测试必须无条件运行、不得跳过；其他 GPU 测试不得以它的结果决定是否 skip。不得把跳过的 GPU 用例、仅打开窗口、服务启动成功或尚未输出错误视为检查通过。

App 与 SDK 使用不同 browser session，应分别确认；上一轮结果或另一个浏览器中的检查不能替代本轮确认。

## 不满足要求时停止

- 能力测试失败，必须停止本轮后续测试并向用户报告；测试无法完成或超时，也应停止并报告“WebGPU 能力未确认”，不能当作通过。
- 报告失败发生在哪一层、原始错误、实际浏览器／页面信息，以及已经执行和尚未执行的测试范围。区分浏览器不满足要求与 runner 连接或 session 错误，不在证据不足时断言根因。
- 不得为了继续运行而自动添加绕过 GPU 限制的启动参数、跳过 GPU 测试、降低断言、安装依赖或修改环境及测试配置。
- 停止后清理本轮启动的测试进程和临时资源，保留诊断日志；不终止用户原有的浏览器或无关进程。

## 执行与结果记录

- 测试可能超过单次工具调用时限，应保存日志并持续收集结果，避免用过短的命令超时截断整套测试。
- 根据本轮日志确认是否已经开始执行。不能仅因暂时没有新输出就认定测试未运行，也不能把 runner URL 输出当作测试已完成。
- 最终报告明确区分完整结果、部分结果与未执行用例。发生旧 session 重连或其他 unhandled error 时，须说明对结果可信度的影响。
