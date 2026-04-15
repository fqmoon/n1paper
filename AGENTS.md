# WASM + WebGPU 电子手写笔记项目 - AI 编码助手指南

## 1. 项目概述
本项目是一个基于 WebAssembly (WASM) 和 WebGPU 的高性能**电子手写笔记应用程序**。
项目采用严格的前后端分离架构设计（WASM 充当本地后端，JS 充当执行前端），图形计算与业务渲染的关注点被彻底解耦。当前已初步实现基于有向距离场 (SDF, Signed Distance Field) 的单笔画渲染逻辑。

## 2. 核心架构与各层职责
- **WASM (C 语言)**: 充当项目的核心驱动和“重逻辑”处理层。负责：
  - 笔画数据的状态管理与维护。
  - 对象系统 (Object System) 和生命周期管理。
  - 图形相关的复杂数学计算（如生成笔画的 SDF 顶点与相关数据）。
  - 将计算结果打包成二进制渲染命令和业务命令，下发给 JS 层。

- **JavaScript (JS)**: 作为薄层执行器 (Thin Proxy)，仅负责纯业务逻辑与环境交互：
  - 接收并解析 WASM 传递的二进制命令。
  - 包装和调用对应的 WebGPU API 提交渲染。
  - 处理与宿主浏览器环境相关的事件（如指针、DOM 事件转换）。

- **WebGPU**: 现代图形渲染后端。目前核心技术点是通过 SDF 实现高质量、无锯齿、支持无限放缩的笔画渲染。

## 3. 数据流与资源管理
- **二进制命令架构**: WASM 层将场景状态打包成紧凑的二进制命令缓冲区传输给 JS 执行，避免频繁跨域 (WASM-JS) 调用的性能损耗和对象的序列化开销。命令被区分为`渲染命令`和`业务命令`。
- **资源映射缓存**: WASM 生成顶点数据后通过指令调用 JS 的 `registerResource` 执行 WebGPU 缓冲区的创建与绑定。
  - 资源缓存在 Map (如 `this.resources.set(...)`) 中，Key 即为资源 ID。
  - **历史遗留映射规则**：在之前的原型设计中，注册时 vertex 是 object id，而 color 则设定为 id + 1000。目前这套缓存设计正随着正式的笔画架构进一步演化。

## 4. 当前开发状态与里程碑 (TODOs 汇总)

### 已完成
- [x] 确立基础命令架构：分离渲染命令 (Render Commands) 和业务命令 (Business Commands) 到独立文件。
- [x] 完成基础的 SDF 笔画渲染 (Stroke render) 在 WebGPU 上的单例绘制逻辑。

### 进行中 / 待办事项
- **数据结构与撤销系统**: 
  - 为 stroke (笔画) 设计高级数据结构以支持 Redo/Undo 操作（考虑使用命令模式记录增量，或双向链表/进阶持久化数据结构）。
- **对象系统建立**: 
  - 笔画目前还没有完全被当做系统的标准 Object 管理。需要确立完整的 Object System，并支持对对象添加 Model Matrix，完成空间变换。
- **内存共享优化**: 
  - 确定并落实如何在 JS 和 WASM 之间零开销或低开销共享 Vertex Buffer Data。
- **渲染与架构重构**:
  - **实例渲染**: 实现 Instance Render，提升海量笔画对象的渲染性能。
  - **命令缓冲优化**: 解决 sceneData 命令缓冲区设置过程中存在的重复劳动，利用函数进行封装；明确和修复普通命令与注册命令混淆导致命令缓冲区被错误清理的 Bug。
  - **全局状态消灭**: 消除 `scene` 作为全局变量的设计，重构为封装良好的上下文模块。
  - 实现 Square vertex buffer 等基础图形的完备支持。

---

## 5. 开发规范与最佳实践 (Development Guidelines & Best Practices)

### 5.1 C 语言 (WASM 层) 规范
- **内存管理**: 严格避免内存泄漏，所有动态分配的内存 (`malloc`/`calloc`) 必须有对应的释放逻辑 (`free`)。尽可能利用栈内存代替小块堆内存分配。
- **轻量级数据结构**: 项目集成了 `third_party/uthash`，请优先使用其提供的宏实现哈希表、链表和动态数组，避免自己造轮子，同时保持 C 代码的轻量化。
- **指针与安全**: 严格检查数组与缓冲区的边界，避免 WASM 内存越界导致宿主环境崩溃。
- **模块化与封装**: 避免使用全局变量。状态应封装在对应的上下文结构体中（如 `SceneContext`, `StrokeContext`），并通过指针传递。

### 5.2 JavaScript 规范
- **渲染循环性能**: 在 `requestAnimationFrame` 驱动的每帧渲染逻辑中，**严禁进行高开销的对象创建**（如 `new Array()`、频繁的闭包分配或字面量对象创建），必须复用已有对象，以防触发垃圾回收 (GC) 导致画面卡顿。
- **类型安全**: 虽然是纯 JS 项目，但处理 WASM 传来的二进制数据时，必须极其严谨地使用 TypedArray (`Float32Array`, `Uint32Array`, `DataView`)。建议补充详细的 JSDoc 注释标明数据结构。
- **WebGPU 最佳实践**: 避免在每帧频繁创建 Buffer 或 BindGroup。尽早初始化并在需要时通过 `writeBuffer` 更新数据，或采用动态偏移量 (Dynamic Offsets) 策略。

## 6. 内存共享与跨语言通信准则
- **零拷贝原则 (Zero-Copy)**: JS 层应通过建立 WASM 内存缓冲区的视图（例如 `new Float32Array(wasmMemory.buffer, offset, length)`）来直接读取顶点和命令数据，绝对禁止不必要的数据复制。
- **内存增长警告**: 当 WASM 分配大量内存导致底层的 WebAssembly Memory `grow` 时，**所有现有的 TypedArray 视图（如 HEAPF32, HEAPU8）都会失效 (Detached)**。JS 层必须拥有处理这种情况的机制，通常是在调用可能触发内存分配的 WASM 导出函数后，重新获取并更新这些内存视图。
- **指令序列化契约**: WASM 中的 `command.h` 和 JS 中的 `command-constants.js` 必须严格保持同步。任何指令格式、枚举值或数据偏移量的修改，都必须在这两端同时更新。

## 7. 构建系统与工具链 (Build System & Toolchain)
项目提供了完善的 Shell 脚本以辅助开发，位于 `tools/` 目录下：
- `tools/wasm-compile.sh` 或 `tools/js-build.sh`: 用于调用 CMake 和 Emscripten 编译 C 代码并生成 WASM 模块。
- `tools/build-all.sh`: 全量构建脚本。
- `tools/serve.py`: 本地简易 HTTP 服务器（主要用于规避浏览器的 CORS 和 WASM MIME 类型限制）。

## 8. 给 AI 编码助手的特殊指令 (AI Agent Directives)
1. **构建意识**: 如果你修改了 `src/wasm/` 目录下的任何 `.c` 或 `.h` 文件，必须主动使用 `run_shell_command` 执行 `tools/wasm-compile.sh`，确保 JS 端能加载到最新的 WASM 逻辑。
2. **API 前瞻性**: WebGPU 标准仍在快速演进中。在编写或修改 WebGPU 渲染代码时，请使用最新的 W3C 标准 API，如遇到废弃警告，请主动实施重构替换。
3. **架构纪律**: 严禁将本该由 WASM 处理的重度计算（如顶点生成、几何变换）泄露到 JS 层。JS 层只负责“解析命令”和“提交渲染”。
4. **日志与调试**: 在 WASM 中使用 `printf` 会被 Emscripten 桥接到 JS 的 `console.log`。但在每帧执行的渲染循环中，严禁留下未经节流的 `printf`，以免引发严重的性能衰退。
5. **代码注释**: 除非特别要求，否则在代码中不要添加注释。

## 9. 核心代码路径

### JavaScript (JS)
- `/home/fqmoon/code/wasm-webgpu/src/js/main.js` (主应用逻辑, `TriangleApp`)
- `/home/fqmoon/code/wasm-webgpu/src/js/drawing-interaction-manager.js` (鼠标交互管理)
- `/home/fqmoon/code/wasm-webgpu/src/js/webgpu-renderer.js` (WebGPU 渲染器)
- `/home/fqmoon/code/wasm-webgpu/src/js/resource-manager.js` (WebGPU 资源管理)

### WebAssembly (WASM) C 语言
- `/home/fqmoon/code/wasm-webgpu/src/wasm/src/stroke.c` (笔画数据结构与操作)
- `/home/fqmoon/code/wasm-webgpu/src/wasm/src/scene.c` (场景管理，包含笔画集合)
- `/home/fqmoon/code/wasm-webgpu/src/wasm/src/command_buffer.c` (渲染命令缓冲区)
