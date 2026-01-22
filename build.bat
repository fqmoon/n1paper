@echo off
echo 构建 WASM + WebGPU 三角形项目...

REM 检查是否安装了Emscripten
if not exist "C:\Users\fqmoon\scoop\apps\emscripten\4.0.23\python\3.13.3_64bit\python.exe" (
    echo 错误: 未找到 Emscripten Python 环境
    echo 请先安装 Emscripten: https://emscripten.org/docs/getting_started/downloads.html
    pause
    exit /b 1
)

REM 创建输出目录
if not exist "dist" mkdir dist
if not exist "dist\wasm" mkdir dist\wasm
if not exist "dist\js" mkdir dist\js

echo 编译 C 代码到 WASM...
C:\Users\fqmoon\scoop\apps\emscripten\4.0.23\python\3.13.3_64bit\python.exe C:\Users\fqmoon\scoop\apps\emscripten\4.0.23\upstream\emscripten\emcc.py wasm/triangle_math.c wasm/renderer_core.c -O2 -s WASM=1 -s EXPORTED_FUNCTIONS="['_init_renderer', '_create_triangle', '_generate_scene_render_commands', '_get_render_commands', '_get_render_command_count', '_get_render_commands_size', '_cleanup_renderer']" -s EXPORTED_RUNTIME_METHODS="['ccall', 'cwrap']" -s ALLOW_MEMORY_GROWTH=1 -o dist/wasm/triangle-math.js

if %errorlevel% neq 0 (
    echo 错误: WASM 编译失败
    exit /b 1
)

echo 复制 JavaScript 文件...
copy js\webgpu-renderer.js dist\js\
copy js\main.js dist\js\
copy js\command-executor.js dist\js\

echo 复制 HTML 文件...
copy index.html dist\

echo 构建完成！
echo 请在浏览器中打开 dist/index.html 文件来查看结果
echo 注意：需要使用支持 WebGPU 的现代浏览器（Chrome 113+, Edge 113+, Firefox Nightly）