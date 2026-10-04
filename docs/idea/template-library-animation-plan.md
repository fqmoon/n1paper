[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# Template Library Animation Follow-up Plan

本文保留后续 Hover 动画方向，不属于当前执行范围。静态预览已实现，帧通知与取图契约见 [Paper 帧通知与取图 ADR](../adr/paper-frame-capture.md)；执行前需重新核对 SDK/App，再展开具体 Implementation Plan。

## Goal / Constraints

- Hover 时播放，离开后保留暂停图像，再次 Hover 从该模板暂停时间继续。
- 沿用单 Preview Paper 和固定 canvas/context，同时最多一个 live 模板。
- 沿用 SDK animation scheduler，不增加 Grid 动画轮询。
- 播放期间不逐帧取图；初次生成和暂停时生成静态快照。
- 播放位置只按打开会话保存，关闭释放，不写入 store 或 workspace。
- 保持卡片操作菜单，没有详情页。

## SDK Direction

- 增加可替换 render time source，默认保持真实 epoch microseconds，不改变 WGSL 时间编码或 shader ABI。
- 时间源只影响 shader 时间，不影响 scheduler FPS 判断；更换时间源使相关输出 dirty。
- 成功输出记录/事件提供对应 shader 时间，不能以排帧或 pointer leave 时间代替实际输出时间。
- 明确时间范围、时间源异常和渲染失败处理，避免等待悬挂。
- 复用现存帧取图 API：暂停时停止持续排帧，读取现存成功帧及其时间，在 shader 切换前提交 readback，无需为保存暂停帧额外渲染。
- 停止持续排帧与冻结 shader 时间是两个操作；后续普通请求也使用暂停时间，恢复首帧与快照一致。

## App Direction

- 同一 controller 串行处理静态生成、shader 切换、播放和暂停，当前 Hover 优先于待生成预览。
- 每模板增加会话内暂停时间。初始时间及静态图像何时切换为固定时间，在动画实施时明确；静态阶段不承担该要求。
- Hover 进入：提交目标 shader，在隐藏状态按暂停时间输出首帧，确认目标有效后将同一 live canvas 移入卡片，再启用推进时间源和 SDK 调度。
- Hover 离开：停止持续排帧，保存最近成功输出时间，冻结到该时间，读取现存帧替换 bitmap，再隐藏/停放 canvas。
- 快速 A → B → C：切换 shader 前保存 A 快照；B 已失去 Hover 时不启动动画，直接处理 C。
- touch pointer 不触发持续 Hover；live canvas 设置 pointer-events: none，保持菜单行为。
- 页面隐藏或窗口失焦时暂停，返回前台不补算离开期间时间。
- React 管理 host，controller 管理外部 canvas；移动/卸载不重新获取 context、configure 或修改 backing size。
- rename 保留位置，内容更新重置位置，删除当前目标安全停止；fallback 不当作正常动画预览。

## Required Verification

- 时间冻结/恢复、时间源切换、默认真实时间兼容与失败路径。
- A → B → A 位置独立，快速 Hover、生成期间 Hover、暂停/截图期间目标变化。
- 暂停快照与恢复首帧时间一致，capture 次数不随播放帧数增长。
- 删除/更新、关闭、失焦、device loss 和 host 卸载安全收尾。
- canvas/context 身份稳定，无额外 configure；测量暂停取图和主 Paper 交互延迟。

## Deferred

- 多模板同时播放、跨关闭续播、播放位置持久化和前帧反馈 GPU 状态保存。

当前 previous image 是前一个 Layer 的累计图像，不是前一动画帧。按现有 shader 模型续播只需保存时间，无需每模板历史 GPU 帧。
