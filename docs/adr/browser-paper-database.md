[//]: # (SPDX-License-Identifier: MIT)
[//]: # (Copyright (c) 2026 fqmoon (https://github.com/fqmoon))

# ADR：浏览器端 Paper 数据库

## 状态

已批准 (Accepted)

## 背景

App 需要在浏览器内持久化多份 Paper，并在刷新后恢复 Paper 列表、每份 Paper 的可编辑内容以及当前选中的 Paper。Paper 正文是体积可能持续增长的 `.n1paper` 二进制数据，而列表只需要名称和时间等少量元数据；如果将两者作为一个记录读取，枚举列表也会加载全部正文。

创建、保存和删除 Paper 还会同时改变多类数据。数据库必须避免只写入元数据或正文的“半个 Paper”，并保证当前 Paper 的引用与 Paper 集合一致。

## 决定

浏览器端持久化属于 App，不进入 N1Paper SDK。App 使用 IndexedDB 数据库 `n1paper`，当前 schema 版本为 3，并在一个 Workspace 中保存多份 Paper。V2 定义 Workspace 的三个 store，V3 增加独立的 `shader-templates` store；Workspace 数据边界保持不变。

数据库使用四个无内联 key 的 object store；前三个参加 Workspace 事务，模板存储使用独立事务：

| Object store | Key | Value | 用途 |
| --- | --- | --- | --- |
| `paper-metadata` | Paper ID | `{ id, name, createdAt, updatedAt, sortAt? }` | 枚举 Paper 和展示列表，不读取正文 |
| `paper-data` | Paper ID | `ArrayBuffer` | 保存完整 `.n1paper` 文件字节 |
| `workspace` | `metadata` | `{ currentPaperId }` | 保存当前选中的 Paper |
| `shader-templates` | Template UUID | Shader 模板记录及创建时间 | 保存用户 Shader 模板，与 Workspace 清理独立 |

Paper ID 使用 UUID，是元数据与正文之间的稳定关联；名称不是身份，重命名不改变 ID。`.n1paper` 字节继续遵循文稿文件协议，Workspace 信息和用于列表展示的元数据不写入该文件。

Workspace 访问只暴露该范围的只读或读写事务；模板访问使用独立的存储接口。每次 Workspace 操作打开数据库，在上述三个 Workspace object store 上创建一个 IndexedDB transaction，等待业务操作和 transaction completion 都成功后才返回，并在操作结束后关闭连接。业务操作失败时主动中止仍在进行的 transaction。

`PaperWorkspace` 位于持久化层之上，负责生成 ID 和默认名称、选择当前 Paper，以及决定删除当前 Paper 后的 fallback。以下复合写入必须在一个跨 store 的 `readwrite` transaction 中完成：

1. 创建 Paper：同时新增元数据、正文并更新当前 Paper。
2. 保存 Paper：同时更新正文和 `updatedAt`。
3. 删除 Paper：同时删除元数据、正文并更新当前 Paper。

重命名只更新元数据。读取 Paper 列表只访问 `paper-metadata`；只有加载指定 Paper 时才读取 `paper-data`。

数据库中的有效状态满足以下不变量：

1. 每份 Paper 同时具有同 ID 的 metadata 和 data。
2. 空 Workspace 的 `currentPaperId` 为 `null`。
3. 非空 Workspace 的 `currentPaperId` 指向真实存在的 Paper。
4. 数据层允许 Workspace 暂时为空；是否自动创建空白 Paper 由 App 启动流程决定。

当前实现允许数据库不存在时从版本 0 初始化为 V3，并允许 V2 增加模板 store 后非破坏升级到 V3；已有 V1 或高于 V3 的数据库报告不兼容，不进行破坏性重建。不承诺其他旧 schema 迁移、修复损坏记录或多 Workspace 支持。读取到类型错误、正文缺失或无效当前引用时应报告错误，不静默猜测或修复。

## 考虑过的替代方案

### 每份 Paper 使用单一记录

将元数据和正文放在同一个 object store 中可以减少 store 数量，但每次枚举 Paper 都可能读取全部二进制正文，增加内存和 I/O 开销，因此未采用。

### 使用多个独立写事务拼接复合操作

该方案接口更简单，但任一事务失败都可能留下孤立元数据、孤立正文或失效的当前引用，无法维护 Workspace 不变量，因此未采用。

### 将 Workspace 信息写入 `.n1paper`

`.n1paper` 表示一份可独立导入、导出的 Paper，而当前选择和 Paper 列表属于本地 App Workspace。混合两者会让单文件协议承担宿主数据库语义，因此未采用。

## 后果

- Paper 列表读取与正文大小解耦，切换 Paper 时才加载目标正文。
- 跨 store transaction 提供 Paper 级原子性，但所有参与 transaction 的 IndexedDB 请求必须在 transaction 活跃期内发起；不得在回调中等待无关的外部异步工作。
- metadata 与 data 的一致性由写入路径和事务边界维护，IndexedDB schema 本身没有外键约束。
- schema 演进必须通过提高数据库版本并明确设计迁移；不能假定现有 V2 数据可被破坏性重建。
- 当前模型只有一个 Workspace。引入多 Workspace、回收站、缩略图、搜索或排序索引时，需要重新审视 key、object store 和事务边界。
