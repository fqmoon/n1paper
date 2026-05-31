# 🎨 WebGPU SDF 笔画渲染器：基于空间划分树（BVH）的 $O(\log N)$ 剪枝优化方案

> [!IMPORTANT]
> **当前实现状态**：🔴 **未完成（架构规划 / 待后续实践）**
> * **说明**：此文档为未来优化路线的架构设计草案，用于备忘和技术储备。目前项目已通过线段级 AABB 筛除和早期退出解决了 PC 端卡顿，更深层的 BVH 空间二分树重构待后续有空时实践。

> [!NOTE]
> 本文档记录了通过 **WASM (C) 构建包围盒层次树 (BVH)**，并利用 **WebGPU Storage Buffer & WGSL 扁平线索化搜索**，将现有的 $O(N)$ 片段着色器遍历算法彻底降维至 $O(\log N)$ 的极致优化方案。

---

## 1. 💡 核心设计理念

目前，片段着色器（Fragment Shader）中对于任意像素都需要线性地遍历所有笔画及线段：
1. **CPU 侧（WASM）**：只负责将线段以线性数组的形式打包上传 GPU。
2. **GPU 侧（WGSL）**：对每一个像素，以 $O(N)$ 的复杂度暴力迭代所有笔画，在局部重叠或画笔放大时，造成了极为严重的像素填充率（Fillrate）和算力（ALU）瓶颈。

### 🌟 改进方案
将**空间搜索剪枝**的重心向 CPU 转移，利用 **WASM (C 语言)** 极高的高速算力，在 CPU 端预先计算出所有历史笔画线段的 **空间层次包围盒树 (Bounding Volume Hierarchy - BVH)**。

将这棵树扁平化编码（Flatten）并上传至专用的 GPU Storage Buffer 中，使 Shader 可以沿着树形结构进行 **$O(\log N)$ 复杂度的二分查找**，在 Fragment 阶段实现硬件级的空间分支剪枝。

---

## 2. 🌲 二叉 AABB 空间划分树的两大架构路线

由于 GPU 的 Shader 中**强行禁用了递归调用（No Recursion）**，传统的二叉树递归遍历在 WGSL 中是无法实现的。

为了解决这个硬伤，图形学界有两个极为经典的工业级解决方案：

### 📌 路线一：线索二叉树 / 跳步指针（Threaded BVH / Skip Pointer）
通过深度优先搜索（DFS）将任意结构的二叉树扁平化编码进一维数组。在每个节点中，存储一个 `skip_pointer`。

#### 📦 数据结构设计 (32-Byte 内存对齐)
```c
struct alignas(16) BVHNode {
    float aabb_min[2];      // 8 bytes (x_min, y_min)
    float aabb_max[2];      // 8 bytes (x_max, y_max)
    uint32_t skip_pointer;  // 4 bytes: 当 AABB 剔除成功时，直接跳过的扁平节点索引
    int32_t segment_idx;    // 4 bytes: 若 >= 0，代表叶子节点（线段索引）；若 < 0，代表内部节点
    uint32_t padding[2];    // 8 bytes: 补齐至 32 字节对齐
};
```

* **`skip_pointer` 的工作原理**：
  如果当前像素没有落入当前节点 $i$ 的 AABB 包围盒，则直接令 `node_idx = node.skip_pointer`。该指针存储了“跳过当前节点的整棵子树后，下一个应当访问的兄弟/堂兄弟节点在一维数组中的绝对索引”。这避免了在 Shader 内部维护辅助栈。

---

### 📌 路线二：隐式堆完全二叉树寻址（Implicit Heap-like BVH）🌟【极致推荐】
**如果您想追求极致的精简，我们甚至可以彻底废除 `skip_pointer` 以及任何子节点索引！**

#### 📦 极致精简的数据结构 (24-Byte)
如果我们将 BVH 构建并填充为一棵**完全二叉树**（如堆结构），任何节点在数组中的拓扑结构和子树范围，在数学上是**完全确定且隐式推导**的：
* **左孩子绝对索引**：$2i + 1$
* **右孩子绝对索引**：$2i + 2$
* **双亲节点绝对索引**：$\lfloor (i - 1) / 2 \rfloor$

```c
struct alignas(8) BVHNode {
    float aabb_min[2];   // 8 bytes: (x_min, y_min)
    float aabb_max[2];   // 8 bytes: (x_max, y_max)
    int32_t segment_idx; // 4 bytes: >= 0 代表叶子，< 0 代表内部节点
    uint32_t padding;    // 4 bytes: 补齐 24 字节对齐
};
```

#### 🎮 无栈、无指针的“位路径回溯（Bit-trail）”遍历算法
没有了 `skip_pointer`，当 AABB 筛除成功时，Shader 怎么“跳过子树”？
* **答案**：利用**算术回溯**。
* 当 AABB 剔除成功或探索完毕时，Shader 通过 `(i - 1) / 2` 直接退回到父节点。
* 配合一个 `u32` 类型的 `bit_trail` 路径寄存器（每一位代表我们在对应层数是“往左走(0)”还是“往右走(1)”），我们可以瞬间知道刚才是从左边回溯上来的（下一步应该右转去 `2*i+2`），还是从右边上来的（两边都探索完了，继续向上退回）。
* **成效**：**完全消除了 `skip_pointer`**。节点体积缩减了 $30\%$，WASM 侧建树不需要任何复杂的 DFS 偏移重算，WGSL 侧则通过纯粹的快速位运算和标量算术实现完美的空间剪枝！

---

## 3. 🔄 系统的三层核心数据流

```mermaid
sequenceDiagram
    participant WASM as WASM (C 编译)
    participant JS as JavaScript (主线程)
    participant GPU as WebGPU (GPU Buffer)
    participant WGSL as WGSL Shader (fs_main)

    Note over WASM: 1. 抬笔瞬间 (strokeEnd)
    WASM->>WASM: 快速构建二叉 AABB 树
    WASM->>WASM: 深度优先排序 (DFS) 并写入 skip_pointers
    WASM->>JS: 返回扁平化的 BVHNode 数组指针
    JS->>GPU: 2. writeBuffer 上传至专用 GPU Buffer
    Note over WGSL: 3. 平移 / 缩放重绘
    WGSL->>GPU: 读取 BVH Buffer
    WGSL->>WGSL: zero-recursion 扁平二分搜索
    WGSL->>WGSL: $O(1)$ 精确 SDF 计算并输出
```

---

## 4. 🛠️ 主要改动点与实现方案

### 💻 A. WASM (C 侧) 改动
1. **新增数据结构**：引入二叉树节点 `BVHNode` 及线段节点。
2. **新增建树算法**：
   * 在抬笔时，对当前笔画的全部 Segment 使用 **SAH（表面积启发式）** 或 **空间中值二分法** 构建 AABB 二叉树。
3. **序列化线索树**：
   * 将树以 DFS 顺序扁平化输出为一维 `BVHNode` 数组。
   * 递归遍历树，为每个节点计算并写入其对应的 `skip_pointer` 偏移。
4. **接口导出**：
   * 导出 `sd_get_bvh_nodes(ctx)` 和 `sd_get_bvh_count(ctx)` 等 WASM 接口供 JavaScript 调用。

### 🌐 B. JavaScript (JS 侧) 改动
1. **GPU 资源配置**：
   * 在 `strokes-gpu-object.js` 中新增 `_bvhBuffer`（GPUBuffer），它的 Usage 包含 `STORAGE | COPY_DST`。
   * 在 `_layout` / `_strokeLayout` 中新增一个 Binding，挂载 `_bvhBuffer`（`binding: 4`，`type: "read-only-storage"`）。
2. **动态数据传输**：
   * 在 `strokeEnd()` 抬笔的瞬间，从 WASM 提取 `BVHNode` 的二进制 HEAP 数据，并通过 `device.queue.writeBuffer` 写入 `_bvhBuffer` 中。

### ⚡ C. WGSL (Shader 侧) 改动
1. **绑定声明**：
   ```rust
   @group(0) @binding(4) var<storage, read> bvh_tree: array<BVHNode>;
   @group(0) @binding(5) var<uniform> bvh_node_count: u32;
   ```
2. **零递归二分查找算法**（在 `fs_main` 中替代原有的暴力 `for` 循环）：
   ```rust
   var node_idx = 0u;
   var minDis = 9999999.0f;

   while (node_idx < bvh_node_count) {
       let node = bvh_tree[node_idx];
       
       // 1. 包围盒粗筛
       if (worldPos.x < node.aabb_min.x || worldPos.x > node.aabb_max.x || 
           worldPos.y < node.aabb_min.y || worldPos.y > node.aabb_max.y) {
           
           // 【剔除成功】：像素不在当前包围盒内，利用跳步指针跳过整棵子树
           node_idx = node.skip_pointer; 
       } else {
           // 【剔除失败】：像素在当前包围盒内
           if (node.segment_idx >= 0) {
               // 2. 到达叶子节点，计算该线段的精确最近邻距离
               let dis = calcSegmentSDF(worldPos, node.segment_idx);
               minDis = min(minDis, dis);
           }
           
           // 3. 继续向下访问左子树（一维数组的下一个邻接节点）
           node_idx = node_idx + 1u;
       }
       
       // 【极速早期退出】
       if (minDis < 0.0f) {
           break; 
       }
   }
   ```

---

## 5. ⚠️ 潜在的难点与应对策略

> [!WARNING]
> **1. 绘制中笔刷（Drawing Stroke）的动态建树开销**
> * **问题**：在用户写字/画图的滑动期间，每帧都在 WASM 中重新构建一棵完美的二叉树，CPU 计算及向 GPU 频繁传输的开销会彻底抵消 GPU 的优势。
> * **应对策略**：**分治渲染**。
>   * 正在画的笔画（数量极少，通常在几十到几百点），继续走现有的 **线性 AABB 筛选**（开销极低，绰绰有余）；
>   * 历史已抬笔的稳定笔画（数量很多，上万点），在抬笔的一瞬间构建 **二叉 BVH** 并固化。

> [!TIP]
> **2. 极低像素密度下的“光栅化过载”**
> * 当画布被缩小至极小状态时，所有的笔画都挤在几个像素里，二叉树会退化为深层次的无效查找。
> * **应对策略**：配合 **LoD（层次细节）** 或我们之前讨论的 **“贴图缓存仿射变换”** 架构。在平移缩放期间，完全停止 SDF 全量重绘，只对离屏贴图进行仿射变换。两者结合，将彻底攻克移动端（TBDR 架构）的性能极限！
