TODO:
- [x] split bussiness command and render command to respective file
- [ ] square vertex buffer
- [ ] instance render
- [ ] data structure of stroke
stroke need be support for redo/undo, so how can I impl it? Link list? or some advanced data structure?
- [ ] how to share vertex buffer data between JS and WSAM?
- [ ] add model matrix to object
- [ ] 命令执行时，区分了普通命令与注册命令，就很奇怪。这似乎也导致了command缓冲区被清理
- [ ] sceneData的command缓冲区，设置过程存在重复，可以用函数优化
- [ ] scene is global variable
- [ ] stroke is not object? We need object system.
- [ ] stroke render in webgpu by js
