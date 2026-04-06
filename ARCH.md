# 之前是如何进行buffer生成和绑定的

WASM生成顶点数据等，然后发送命令，调用到js的registerResource上，执行webgpu命令，注册资源

注册资源在

```js
// 缓存
this.resources.set(id, {
    buffer,
    type,
    size,
    version: 1
});
```

可见resources map中，key是资源id

注册时，vertex就是object id，而color要+1000