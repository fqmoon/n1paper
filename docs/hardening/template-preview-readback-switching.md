[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 模板预览切换与暂停 readback 等待

## 当前行为与优化动机

模板库共用一个 Preview Paper 和 live canvas。打开菜单的模板优先于 Hover；播放目标切换或清空时，controller 停止持续调度，保存最近成功输出的动画时间，冻结动画时间并调用 `captureImage()`。当前串行处理通道会等待 bitmap 返回，再切换下一个模板的 shader。因此，A 的暂停 readback 耗时会进入 B 的启动等待时间。

当前没有实测证据说明该等待不可接受。本项记录为待优化方向，不阻塞当前实现；若代表性设备上快速切换的等待影响浏览体验，再评估实施。

## 保持的目标与边界

- 卡片内播放菜单所属模板，无菜单时播放 Hover 模板；目标切换或清空时保留实际看到的暂停画面，再次播放从该模板暂停时间续播。
- 单 Preview Paper、固定 canvas/context，同时最多一个 live 模板；播放期间不逐帧取图。
- 播放位置只在本次打开会话中保存，关闭释放；后台暂停期间不补算时间。
- 暂停时间来自有效成功输出，不能以 pointer leave 或排帧时间代替。

## 候选方案

只串行 GPU 输出与复制提交，将 bitmap readback 完成与后续模板切换分开：

```text
当前：停止 A → 保存时间并提交复制 → 等待 A 的 bitmap → 切换 B
候选：停止 A → 保存时间并提交复制 → 切换 B
                                  ↘ A 的 bitmap 异步返回并更新卡片
```

SDK 的 `captureImage()` 已将申请时输出复制到独立资源。按[帧通知与取图契约](../adr/paper-frame-capture.md)，shader 切换前必须提交复制，但不必等待 readback 完成。候选方案预计主要调整 App controller 的等待范围；实施前仍需核对 SDK 的复制提交及资源生命周期，不能仅删除一个 `await`。

## 额外工作与成本

- 分开暂停提交与截图完成：保存实际输出时间、冻结动画时间并提交复制后，允许 controller 处理最新播放目标。
- 判断异步截图是否仍有效：快速 A → B → A 时，A 的旧截图不能覆盖更新的截图；应以请求身份或版本判断归属，失效 bitmap 及时关闭。
- 覆盖模板删除、源码更新、device loss 与会话关闭：迟到结果不得更新已失效 entry，也不得泄漏 bitmap 或 readback 资源。
- 隔离截图失败：A 的 readback 失败应按其快照状态处理，不中断已开始播放的 B。
- 调整 canvas ownership 时序：复制提交后即可停放或移动 canvas；截图完成回调仅更新对应 bitmap，不得把正在 B 中播放的 canvas 移走。
- 控制未完成 readback 的数量与资源占用：完整串行目前天然限制为一次，候选方案可能有多个并发请求，需要根据测量确定限制或合并策略，不能通过取消尚未保存的有效暂停帧破坏续播语义。

## 验证与决策依据

- 对比快速 A → B → A、A → B → C 的目标启动延迟，并分别报告 shader 准备、首帧输出和暂停 readback 耗时。
- 覆盖截图迟到及完成顺序颠倒，确保暂停时间与对应快照一致、旧结果不会覆盖新结果。
- 覆盖 readback 失败、模板删除/更新、device loss 和关闭期间的资源释放；失败不得影响其他正在播放的模板。
- 保持单 canvas/context、无额外 configure、播放不逐帧 capture，并观察并发 readback 的峰值资源占用和主 Paper 交互延迟。

没有可接受延迟或资源预算的实测依据时，不将候选方案视为必需改动。若实施，优化的是串行等待范围，原 Hover 暂停与续播目标保持不变。

相关实现：`packages/app/src/template-library/preview-controller.ts` 的 `pause()`、`pump()` 与会话释放逻辑。
