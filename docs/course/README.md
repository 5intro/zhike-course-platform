# HOST-B · 课程授课权限与归档交接

任务使用固定基线 `d75e4a3f98ae086543c503d3379a70d4edd41315`，主责分支 `host-b/KG-01`。相关证据与回退见[自测与交接](../knowledge/04-自测与交接.md)。

## 课程公开接口

- `CoursePort.visible(courseId)` 复用课程对象授权。授课教师可查本课。有效选课学生可查开放与归档课程。
- `CoursePort.requireTeacher(courseId, true)` 在调用方写事务内取得课程行锁。锁前检查授课归属，锁后复核授权并重新读取课程状态。
- `CoursePort.requireWritableTeacher(courseId)` 在同一把行锁内拒绝归档课程。图谱和课程编辑走此入口。跨模块写入按课程、业务记录的顺序加锁，并在事务提交前完成。发布及重新开放使用下方 C-03 入口，并执行调用方自己的任务状态检查。
- 课程删除在同一课程锁内查询 `CourseDeletionGuard`。图谱通过该接口报告历史记录。含图谱记录的草稿返回 409，空草稿仍可删除。

## 待接授课教师选择

固定基线的 `IdentityPort` 只提供学生、账号及导入能力。创建课程继续把当前教师设为授课教师。HOST-A 提供可选教师列表与有效教师校验接口后，再接教师选择及授课关系变更。任何增加或移除授课教师的操作都应与归档和任务写入共用课程行锁。

## C-03 · 发布与重新开放

- 主责为 HOST-B。
- 固定输入候选为 `54d5664164705416f0a6bf4ab0a621b036a78461`。
- 源码与自审已完成，Java 聚焦用例和真实 PostgreSQL 并发待验证。
- 对应 TC-C-005、TC-C-006 的课程归档与任务发布前置规则。

作业、考试及实验的发布或重新开放服务应通过 `course.api.CoursePort.requireOpenForPublication(courseId)` 接入。
写事务内先调用此方法取得课程行锁，再校验调用方的任务状态、更新业务记录并注册活动，同一事务提交。
调用应经过 Spring 管理的课程端口。该入口要求事务已存在，使课程锁持续到业务写事务结束。
归档取得同一把课程行锁后通过 `CourseActivityPort` 检查各模块的阻塞活动。

校验沿用授课检查与课程锁，获得锁后复核授课归属，再重读课程状态。仅 `OPEN` 通过，`DRAFT` 和 `ARCHIVED` 返回业务冲突（409）。
未获本课授课授权的教师得到现有的资源隐藏响应（404），角色检查仍使用原有认证与授权规则。
课程编辑与图谱仍使用既有可写检查，归档课程的查询权限沿用原规则。

本次增加 Java 模块间接口，未修改 HTTP 合同或迁移。后续调用模块各自实现活动注册和归档阻塞查询。
如需回退且已有下游接入，先回退下游对本入口的依赖，再移除端口及实现、回归用例和本节说明。无需回退数据库。


### 本轮验证

在固定输入候选上验证本节所述增量。以下命令从仓库根目录执行，输出摘录已脱敏。

| 检查 | 命令 | 退出码与结果 |
|---|---|---|
| 源码与接口合同 | `python -B -X utf8 tools/check-source.py` | 0。检查 42 个 Java 包声明、模块依赖、2 份迁移、14 张表和 39 个 OpenAPI 操作。 |
| 原登记前端命令 | `node --experimental-transform-types --test "web/tests/*.test.mjs"` | 1。Runner 路径权限返回 `EPERM`，测试断言未执行。 |
| 前端轻量回归 | 见下方相对路径命令 | 0。55 项通过、0 失败、0 跳过。 |
| 图谱定向回归 | 同一命令仅传入 `web/tests/course-knowledge.test.mjs` | 0。37 项通过、0 失败、0 跳过。 |

```powershell
node --experimental-transform-types --test --preserve-symlinks --preserve-symlinks-main --test-reporter=tap web/tests/course-knowledge.test.mjs web/tests/credentials.test.mjs web/tests/http.test.mjs web/tests/page-framework.test.mjs
```

自审核对了事务声明、锁查询的缓存清理设置，以及授课预检、取锁、授课复核、课程状态读取的调用顺序。
归档在同一课程锁内读取状态并查询阻塞活动。该顺序已做静态核对。

| 测量对象 | SHA-256 |
|---|---|
| `CoursePort.java` | `5086fc824dd3f7cdf90abb4f605c6ca0fc4abda284bd06d030d938540db33d68` |
| `CourseService.java` | `fab10b135d7cd3e92172be850570717f76ad2ad8560387cb7819602890195067` |
| `CourseServiceTest.java` | `de13a14d64d1d107fcb24df0795644f04ccdeed666e8c47fd12c0e2a4847370c` |

`CourseServiceTest` 新增用例覆盖 `OPEN` 放行、`DRAFT` 与 `ARCHIVED` 冲突、等待锁后授课归属移除，
以及取锁和状态重读顺序。原权限和归档阻塞用例补充了发布入口或调用顺序断言。
这些用例通过 Mockito 模拟 Mapper 响应和先后顺序。直接调用服务实例的用例没有 Spring 事务代理或数据库锁等待。
本次可用 JDK 为 8，未找到 Java 21 或 Maven，未执行 Java 编译及 JUnit。
在已有 Java 21 和完整缓存的环境可用 `mvn -o -f server/pom.xml "-Dtest=CourseServiceTest" test` 复核。

本次没有可用的独立 PostgreSQL 并发验证环境，TC-C-005、TC-C-006 的跨模块并发部分仍待验收。
后续应使用独立数据库和两个真实写事务核对两种次序。
发布先取得锁并提交阻塞活动后，归档读取该活动并返回冲突；
归档先提交时，等待锁的发布方重读到 `ARCHIVED` 后返回冲突。
另需核对授课归属变更先提交时，等待锁的发布方在锁后复核返回 404。
Runner 停止回执和登记检查的原始产物由 Center 独立核验。

### 供中心同步的检查点

HOST-B 的 C-03 增量提供了业务发布与重新开放时的课程校验入口。下游作业、考试和实验接入，以及 Java 聚焦与 PostgreSQL 并发验收仍待完成。
图谱与前端回归证据继续沿用固定输入历史，本节新增相对路径复跑结果。
