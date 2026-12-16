[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# 表单文案被点击时控制响应

## 状态与范围

用户观察到：界面里的表单文案（标签/tag 文字）本身是可点的，点击文字会让对应控件响应，例如切换开关。这种现象不止一处，已确认包括但不限于 Shader 卡片（图层侧栏参数面板）里的参数行，以及设置面板。

当前实现不是事件冒泡误触发，而是多个控件用原生 `<label>` 或 Base UI 的 Slider Label 把文字与控件关联起来；浏览器按标准 label 激活语义处理文字点击。记录为 UI hardening，待明确产品上文字是否应保持可交互后再决定统一处理方式，本轮只做记录，不改代码。

## 当前实现与锚

- [Switch](../../packages/app/src/components/switch/Switch.tsx) 是原生 `input[type="checkbox"][role="switch"]`；原生 `<label htmlFor>` 点击文字会触发关联 checkbox 的激活，因此开关会被切换。
- [Shader 参数面板](../../packages/app/src/shared/shader-parameters/shader-params-panel.tsx) 的 `ParameterLabel` 对所有有效参数统一渲染 `<label htmlFor={controlId}>`；每个参数行的控件 id 就是 `controlId`。布尔参数的 `Switch` 使用该 id，点击参数文案会切换开关。其它类型的控件 id 也挂在这个 `htmlFor` 上，文字点击会按浏览器 label 关联规则转给对应按钮式控件；无效参数行才退回不可点的 `<span>`。颜色面板里的 `HEX` 文案同样是 `<label htmlFor={controlId + '-hex'}>`。
- [设置面板](../../packages/app/src/settings/settings-dialog.tsx) 中，「手指书写」与「停顿变橡皮擦」两行的文案是 `<label htmlFor="finger-drawing-enabled">` / `htmlFor="hold-to-erase-enabled"`，分别指向两个 `Switch`，所以点击文字会切换开关。设置里的四个 Slider 复用 [公共 Slider](../../packages/app/src/components/slider/Slider.tsx) 的 `BaseSlider.Label`；Base UI 的 Slider Label 会渲染可点击的 label，点击时把焦点转到滑块控件（Base UI 的 `SliderLabel` 里有 `focusElementWithVisible`），覆盖渲染分辨率、动画帧率、粗细平滑和位置平滑；Shader 编辑器里的不透明度 Slider 也走同一路径。
- 参数面板用例 [shader-params-panel.test.tsx](../../packages/app/src/shared/shader-parameters/shader-params-panel.test.tsx) 已有 `label.htmlFor` 与控件 id 一致、多个标签指向目标控件的断言；这些断言锁住的是当前 label 关联方式，改动关联方式时需要同步改。
- 设置面板的语言选择行用的是普通 `span` 加 `aria-labelledby`，没有 `<label>` 关联，不在本次观察范围内。

## 为什么暂不修

原生 label 关联同时承担可访问名称和更大的点击目标，直接去掉会牵连读屏器的控件命名、键盘焦点、帮助说明入口与测试选择器；不同控件（原生 checkbox、按钮式 NumericControl/PopoverTrigger、Base UI Slider）需要分别评估用非交互文本 + `aria-labelledby` 等名称关联，还是保留 label 激活。这是跨公共组件与业务消费者的交互口径问题，不能只在一处加 `pointer-events: none` 或阻止点击来掩盖，需先确认产品期望：表单文字究竟应完全只是可读标签，还是允许作为点击目标。

## 后续处理与验收方向

- 统一盘点公共层与业务层的 label 关联：原生 `Switch` 文案、Shader 参数行（布尔/数值/颜色）、颜色面板 `HEX` 文案、设置面板两处开关与全部 Slider、Shader 编辑器不透明度 Slider；确认是否还存在由其它组件库生成的 label。
- 明确口径后统一处理：若要求点击文字不触发控件，需在保留可访问名称的前提下弱化 label 激活，覆盖开关、按钮式控件与滑块；若允许某些控件保留文字点击，也应记录明确边界，不能由各业务点分别猜测。
- 验收覆盖鼠标、触摸与键盘：点击/点按文案不产生意外切换、打开弹层或焦点跳转；控件本身仍可操作，读屏可读出名称与描述，帮助问号仍独立可点；Shader 参数、设置面板与 Shader 编辑器相关用例同步更新。
