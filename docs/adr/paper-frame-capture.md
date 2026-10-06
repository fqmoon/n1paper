[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：Paper 帧通知与现存帧取图

## 状态

已批准 (Accepted)

## 背景与决定

模板预览需要在 shader 输出成功后取得对应图像。Shader 提交完成与请求排帧都不保证新图像已经输出；若取图隐式触发渲染，静止时保存画面也会重新执行 shader，动画结果可能发生变化。

决定将输出通知与取图分离：`frame` 通知完整合成命令已提交，`rendererror` 通知合成未完成或同步编码/提交失败；`captureImage()` 只读取调用时最近成功且仍有效的输出。宿主负责等待目标帧并立即申请取图，SDK 负责提交复制和异步 readback。这样既能在没有新渲染时保存现存画面，也能明确结束成功或失败的帧等待。

输出复用最后一个启用 Layer 的累计 texture，不增加常驻快照 texture；每次取图立即复制到独立 readback buffer，使后续渲染不影响已申请的截图。代价是输出资源被 resize、删除或 replacement 替换后，必须等待新的成功帧才能再次取图，无法继续读取失效的旧输出。

这项决定约束 SDK 的公开事件、取图语义及资源所有权；预览尺寸和样例笔迹属于 App 实现选择。

## 接口契约

`paper.captureImage(): Promise<ImageBitmap>` 保存调用时最近成功且仍有效的 Paper 输出，不触发渲染，也不等待新的 shader 或编辑状态输出。没有新渲染时仍可以取图；dirty 状态尚未输出时，结果仍是旧画面。

返回内容为当前有效输出的完整 composited viewport，尺寸为该帧的 canvas backing size，保留透明度，不包含 App UI，也不负责 PNG/JPEG 编码。每次调用返回独立 bitmap，调用方负责 `close()`。

```typescript
const bitmap = await paper.captureImage();
try {
  previewContext.drawImage(bitmap, 0, 0);
} finally {
  bitmap.close();
}
```

SDK 复用最后一个启用 Layer 的累计 texture，不创建额外常驻输出 texture。调用取图入口时即提交 texture 到独立 readback buffer 的复制，随后异步读取；后续渲染不会改写已经申请的截图。全部 Layer 禁用且透明帧成功提交时，返回完整尺寸的透明图像。

## 帧事件

`frame` 事件在完整合成命令成功提交后同步发送，此时可直接取图。事件表示 `queue.submit()` 已成功调用，不表示 GPU 执行完成；取图 API 在内部处理异步 readback。

`frame.timeUs` 为该次成功输出实际使用的 shader 微秒时间。默认时钟使用真实 epoch 时间；调用动画时间接口后可由 Host 指定位置。`paper.animation.getTime()` 读取当前动画时钟，不代表画面已经输出；设置位置后，旧输出在新帧成功前仍可取图。调用方判断画面复用应记录对应 shader 与成功 `frame.timeUs`，并在输出失效时清除记录。

`paper.animation.setTime(timeUs)` 接收非负 safe integer microseconds（`0..Number.MAX_SAFE_INTEGER`），保持暂停或播放状态，使全部 Layer dirty 并请求普通帧，但不会使现存输出失效。非法位置同步拒绝，不改变时钟或输出。播放增量导致时间越界时，当前输出失效，通知 `rendererror` 并按同步渲染异常路径抛出，不发成功事件。

`paper.animation.pause()` 返回 `void`，停止持续调度但保留配置帧率，将时钟冻结到最后成功输出位置；重复暂停不改变位置。没有有效输出或新设置的位置尚未成功输出时，冻结当前时钟位置。暂停不使 Layer 缓存失效，也不请求额外渲染；已有普通渲染请求保留，并使用冻结时间。暂停可直接提交 `captureImage()`，无需等待额外输出。

`paper.animation.resume()` 返回 `void`，不接收时间参数，从当前暂停位置继续，不补算暂停期间；已播放时重复恢复不重置锚点。恢复后的首个成功帧使用当前位置，再从该帧 RAF 时间推进，失败或跳过的输出不建立锚点。配置帧率为 `0` 时，显式恢复采用 `Infinity`（跟随显示器），否则沿用配置帧率。只有启用的动画 Layer 才会建立持续 source。

停止持续调度与冻结 shader 时间仍是不同语义：`paper.animation.setFrameRate(0)` 只关闭持续帧，不能代替暂停。FPS 判断始终使用真实 RAF 时间。动画位置是 Paper 会话状态，不写入 PAPER 文件；文稿替换不隐式重置该状态。模板库继续保存每模板的会话位置与初始 epoch。

无 dirty 而跳过渲染时不发送事件。shader 编译失败但已使用 fallback 完成合成，仍属于成功输出；调用方可通过 material 的 fallback/diagnostics 接口判断渲染状态。

```typescript
paper.addEventListener('frame', () => {
  // 有需要时才保存；动画期间无需逐帧调用。
  void paper.captureImage().then((bitmap) => {
    try { previewContext.drawImage(bitmap, 0, 0); }
    finally { bitmap.close(); }
  }).catch(reportError);
});

paper.addEventListener('rendererror', (event) => {
  if (event.type === 'rendererror') reportError(event.error);
});
```

`rendererror` 通知合成未完成或同步编码/提交异常，不发送对应成功事件。同步异常还会按原有渲染行为抛出。设备丢失通过既有 `devicelost` 事件通知。

需要新内容的 Host 应先 await shader 提交，再订阅成功和失败通知并请求渲染。在成功回调内立即申请取图，避免切换下一份内容后才取图。相同源码提交可能是 no-op，Host 应复用自己确认过的现存输出，不能无条件等待下一次事件。Host 关闭/取消时负责解除监听并结束自己的等待。

## 有效性与资源生命周期

- 从未成功输出、最近合成未完成/失败或有效输出 texture 已被删除时，取图 reject。
- resize 和 Paper replacement 成功采用新 Layer 集合会使旧输出失效，需等待新的成功帧。
- replacement 进行中禁止取图；失败且旧资源仍有效时，原输出仍可读取。
- 合成尝试开始时，旧输出暂时失效；只有完整成功提交后才重新建立有效输出。
- 未初始化、destroy 或 device loss 时，取图 reject；destroy/device loss 同时结束读取中的请求并释放临时资源。失效后才创建完成的 bitmap 自动关闭。
- 已提交的 readback 不因后续 resize、Layer 删除或普通内容变化而取消，其尺寸和内容属于原帧。
- GPUTexture 所有权不暴露给 Host，bitmap 所有权则明确交给调用方。
