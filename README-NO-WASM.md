# WASM + WebGPU 三角形演示 (简化版)

由于当前环境缺少Emscripten编译器，我们先提供一个纯WebGPU的演示版本。

## 快速测试

1. **测试WebGPU部分**:
   - 直接打开 `test-webgpu.html` 文件
   - 或使用Python服务器: `python serve.py --port 8080`
   - 然后在浏览器访问 `http://localhost:8080/test-webgpu.html`

2. **浏览器要求**:
   - Chrome 113+ 或 Edge 113+
   - 需要支持WebGPU

## 完整WASM版本

要获得完整的WASM + WebGPU体验，你需要:

1. **安装Emscripten**:
   ```bash
   # 按照官方指南安装
   # https://emscripten.org/docs/getting_started/downloads.html
   ```

2. **编译WASM**:
   ```bash
   # 在项目根目录运行
   build.bat
   ```

3. **运行完整版本**:
   ```bash
   python serve.py --port 8080
   # 访问 http://localhost:8080/index.html
   ```

## 当前文件说明

- `test-webgpu.html` - 纯WebGPU演示（无需WASM）
- `index.html` - 完整版本（需要编译后的WASM）
- `wasm/triangle_math.c` - C语言源文件
- `js/webgpu-renderer.js` - WebGPU渲染器
- `js/main.js` - 主应用逻辑

## WebGPU测试结果

如果 `test-webgpu.html` 正常工作，你应该看到:
- 一个彩色的三角形（红、绿、蓝顶点）
- 深色背景
- 控制台无错误信息

如果看到错误信息，说明浏览器不支持WebGPU。