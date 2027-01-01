# HOST-B · 课程知识图谱

- 固定基线 `d75e4a3f98ae086543c503d3379a70d4edd41315`，主责分支 `host-b/KG-01`。
- 固定基线上的 34 项原稿已在历史任务中复核并恢复。最新接续以 Runner 固定输入为起点。写入拒绝后的课程权限复核已完成轻量验证，待快照和独立复审。

| 步骤 | 状态 | 记录 |
|---|---|---|
| 范围与契约 | 完成 | [01](01-范围与契约.md) |
| 数据和服务 | 源码完成 | [02](02-数据和服务.md) |
| 页面与接口合同 | 源码完成 | [03](03-页面与接口合同.md) |
| 原稿自测与交接 | 历史记录 | [04](04-自测与交接.md) |
| 接续 · 原稿核验 | 34 项写后复核通过 | [接续 01](接续-01-原稿核验.md) |
| 接续 · 草稿与权限 | 源码、轻量回归完成 | [接续 02](接续-02-编辑草稿.md) |
| 接续 · 关系绘制 | 源码、轻量回归完成 | [接续 03](接续-03-关系绘制.md) |
| 接续 · 证据与自审 | 轻量验证完成，待 Runner 快照 | [接续 04](接续-04-证据与自审.md) |
| 接续 · 课程授权与标签复修 | 历史记录 | [接续 05](接续-05-图谱授权与标签复修.md) |
| 接续 · 写入拒绝后的权限复核 | 源码及轻量回归完成，待独立复审 | [接续 06](接续-06-写入拒绝后的权限复核.md) |
| 接续 · 本轮验证与交接 | 34 项轻量用例及源码合同检查通过，待 Runner 快照 | [接续 07](接续-07-权限复核验证.md) |

## 消费方接入

写入新绑定前，作业、题库和实验在自己的写事务中调用 `CoursePort.requireWritableTeacher(courseId)`，然后调用 `KnowledgePort.requireActiveNodes(courseId, ids)`。知识点校验对重复 ID 去重，接受空集合，拒绝缺失、停用和外课节点。写入本模块拥有的绑定表，并保留原有对象授权和历史快照规则。提供给选择器的图谱查询也走课程对象授权。消费方接入与验收由各自业务主机完成。

课程页面路径为 `/courses/:id/knowledge-graph`。HTTP 路径使用 `/api/v1` 前缀，读取复用 Session，写入由现有 CSRF 检查保护。完整字段见[OpenAPI](../../contracts/openapi.json)。

| 操作 | 作用域与语义 |
|---|---|
| `GET /courses/{id}/knowledge-graph` | 同一课程的章节、节点和边的一致快照。页面在本课快照内筛选章节和搜索。 |
| `GET /courses/{id}/knowledge-nodes/{nodeId}` | 课程授权与节点归属同时满足才返回详情。 |
| `POST /knowledge-chapters`、`PATCH /knowledge-chapters/{chapterId}` | 提交 `courseId`。编辑另传读取到的 `version`。 |
| `POST /knowledge-nodes`、`PATCH /knowledge-nodes/{nodeId}` | 提交 `courseId`、同课 `chapterId` 和状态。编辑另传 `version`。停用保留历史引用。 |
| `POST /knowledge-edges` | 提交 `courseId` 和两个启用节点 ID。先修从先学节点指向后学节点，相关关系按 ID 归一。 |
| `DELETE /knowledge-edges/{edgeId}?courseId=…` | 按课程和边 ID 删除关系，原节点及其他关系保留。 |
