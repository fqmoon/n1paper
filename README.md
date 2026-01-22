# WASM + WebGPU 三角形演示

这是一个展示如何将C语言编译为WebAssembly (WASM) 并与WebGPU集成来渲染彩色三角形的项目。项目采用**命令式渲染架构**，让WASM层负责场景管理和渲染命令生成，JS层只负责WebGPU API调用。

## 🆕 命令式渲染架构

本项目采用创新的**命令式渲染架构**，将渲染逻辑分层处理：

### 架构设计
- **WASM层 (C语言)**: 场景管理 + 渲染命令生成
- **JS层 (JavaScript)**: WebGPU API调用 + 命令执行
- **数据层**: 二进制渲染命令缓冲区

### 主要优势
- 🚀 **高性能**: WASM负责复杂计算，JS专注API调用
- 🏗️ **清晰架构**: 逻辑分离，职责明确
- 🔄 **可扩展**: 易于添加新的渲染命令类型
- 📦 **数据驱动**: 渲染命令以二进制形式传递，高效传输

## 功能特点

- 🚀 **C语言WASM集成**: 使用C语言计算三角形的顶点数据，编译为WebAssembly
- 🎨 **WebGPU渲染**: 使用现代WebGPU API进行高性能图形渲染
- 🌈 **彩色三角形**: 支持多个不同颜色、大小的三角形同时渲染
- 📱 **响应式设计**: 自适应窗口大小调整
- ⚡ **现代Web技术**: 使用ES6模块和异步编程
- 🎯 **命令式渲染**: WASM生成渲染命令，JS执行WebGPU操作

## 技术栈

- **C语言**: 场景管理、渲染命令生成，编译为WebAssembly
- **WebAssembly (WASM)**: 高性能计算和内存管理
- **WebGPU**: 现代GPU图形渲染
- **JavaScript ES6+**: 命令执行器和应用逻辑
- **HTML5 Canvas**: 渲染目标

## 项目结构

```
wasm-webgpu-triangle/
├── wasm/
│   ├── triangle_math.c          # C语言场景管理和渲染命令生成
│   ├── renderer_core.h          # 渲染命令架构定义
│   └── renderer_core.c          # 渲染命令核心实现
├── js/
│   ├── webgpu-renderer.js       # WebGPU渲染器类
│   ├── command-executor.js      # 渲染命令执行器
│   └── main.js                  # 主应用逻辑
├── dist/                        # 构建输出目录
│   ├── index.html               # 主HTML文件
│   ├── js/                      # JavaScript文件
│   └── wasm/                    # WASM文件
├── index.html                   # 源HTML文件
├── build.bat                    # Windows构建脚本
├── serve.py                     # 开发服务器
└── README.md                    # 项目文档
```

## 命令式渲染架构详解

### 渲染命令类型

| 命令类型 | 值 | 描述 |
|---------|-----|------|
| CMD_CLEAR | 7 | 清除渲染目标 |
| CMD_SET_PIPELINE | 1 | 设置渲染管线 |
| CMD_SET_VERTEX_BUFFER | 2 | 设置顶点缓冲区 |
| CMD_DRAW | 4 | 绘制几何体 |
| CMD_PRESENT | 8 | 呈现渲染结果 |

### 命令缓冲区格式

渲染命令以二进制格式存储，包含命令头和命令数据：

```c
typedef struct {
    uint32_t type;          // 命令类型
    uint32_t size;          // 命令大小
    uint32_t offset;        // 数据偏移
} RenderCommandHeader;
```

### 典型渲染流程

1. **初始化**: WASM初始化场景管理器和命令缓冲区
2. **场景构建**: 创建多个三角形对象，设置位置、大小、颜色
3. **命令生成**: WASM生成渲染命令序列
4. **数据传输**: 二进制命令数据传递给JS层
5. **命令执行**: JS层解析并执行WebGPU渲染命令
6. **呈现**: 渲染结果显示在Canvas上

## 构建说明

### 前置要求

1. **Emscripten**: 用于将C代码编译为WebAssembly
   - 安装指南: https://emscripten.org/docs/getting_started/downloads.html
   
2. **现代浏览器**: 支持WebGPU
   - Chrome 113+
   - Edge 113+
   - Firefox Nightly (需要启用WebGPU)

### 构建步骤

1. 安装Emscripten并配置环境变量
2. 运行构建脚本:
   ```bash
   build.bat
   ```
   或者使用npm:
   ```bash
   npm run build
   ```

3. 构建完成后，会在`dist/`目录生成可部署的文件

## 运行项目

### 本地服务器

由于WebAssembly和WebGPU的安全要求，需要通过HTTP服务器运行：

```bash
# 使用Python内置服务器
cd dist
python -m http.server 8080

# 或者使用npm脚本
npm run serve-dist

# 或者使用项目提供的开发服务器
python serve.py --dir dist --port 8082
```

然后在浏览器中打开: `http://localhost:8082`

### 浏览器要求

确保使用支持WebGPU的现代浏览器，并启用相关功能：

- **Chrome/Edge**: WebGPU默认启用（版本113+）
- **Firefox**: 需要在`about:config`中启用`dom.webgpu.enabled`

## 核心代码说明

### C语言部分 (triangle_math.c)

```c
// 初始化渲染器
int init_renderer(int max_objects, int cmd_buffer_size);

// 创建三角形对象
int create_triangle(float size, float r, float g, float b);

// 生成渲染命令
int generate_scene_render_commands();

// 获取渲染命令数据
uint8_t* get_render_commands();
```

### 渲染命令执行器 (command-executor.js)

```javascript
class CommandExecutor {
    // 执行渲染命令序列
    executeCommands(commandData);
    
    // 解析不同类型的渲染命令
    executeClearCommand(data, offset);
    executeDrawCommand(data, offset);
    executeSetPipelineCommand(data, offset);
}
```

### 主应用 (main.js)

```javascript
class TriangleApp {
    // 初始化WASM渲染器和WebGPU
    async init();
    
    // 创建场景对象
    async createScene();
    
    // 执行渲染循环
    render();
}
```

## 自定义扩展

### 添加新的渲染命令

1. **C语言层**: 在`renderer_core.h`中定义新的命令类型和结构
2. **C实现层**: 在`renderer_core.c`中实现命令生成逻辑
3. **JS执行器**: 在`command-executor.js`中添加命令执行逻辑

### 添加更多图形

1. **WASM层**: 扩展场景管理器支持更多图形类型
2. **命令层**: 添加新的几何体创建命令
3. **渲染层**: 在WebGPU渲染器中添加对应的渲染支持

### 交互功能

在`main.js`中添加鼠标或键盘事件处理来实现交互功能：
- 点击创建新的三角形
- 拖拽移动三角形
- 滚轮缩放三角形

## 性能优化建议

### WASM层优化
- 使用内存池减少动态分配
- 批量处理多个对象的渲染命令
- 优化命令缓冲区的内存布局

### JS层优化
- 使用对象池复用GPU缓冲区
- 实现命令批处理减少WebGPU调用
- 使用Transferable Objects优化数据传输

### WebGPU层优化
- 使用渲染捆绑（Render Bundles）缓存命令
- 实现实例化渲染处理大量相似对象
- 优化GPU内存使用和资源管理

## 故障排除

### WebGPU不支持

确保使用支持WebGPU的浏览器版本，并检查是否启用了相关功能。

### WASM加载失败

检查浏览器控制台的网络请求，确保WASM文件路径正确且服务器配置正确。

### 渲染命令执行失败

1. 检查命令缓冲区数据完整性
2. 验证命令类型和参数正确性
3. 确认WebGPU资源已正确创建

### 编译错误

确保Emscripten正确安装且环境变量配置正确。运行 `emcc --version` 检查。

## 学习资源

- [WebGPU官方文档](https://gpuweb.github.io/gpuweb/)
- [WebAssembly教程](https://developer.mozilla.org/zh-CN/docs/WebAssembly)
- [Emscripten文档](https://emscripten.org/docs/)
- [命令模式设计模式](https://refactoringguru.cn/design-patterns/command)

## 许可证

MIT License - 详见 LICENSE 文件