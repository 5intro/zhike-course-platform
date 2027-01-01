# 04 HOST-C 自测、自审和候选交接

- 状态为定向候选就绪，待 Runner 固定输入核验和快照。
- 日期为 2027-01-01，Asia/Shanghai。需求为 HW-01、HW-02 与 AI 故障隔离。主责分支为 `host-c/HW-01`。
- 固定 main 为 `d75e4a3f98ae086543c503d3379a70d4edd41315`。Runner 在进程停止后生成固定候选，候选提交号和 PR 留待 Runner 与主责成员回填。

## 变更记录

1. [工作范围与依赖](01-scope.md)记录固定基线的公开接口和交付边界。
2. [作业服务](02-backend.md)记录版本、名单、提交与归档实现。
3. [课程页面与接口](03-web-contract.md)记录课程内前端入口和合同。
4. [辅导故障隔离](../assistant/01-isolation.md)记录辅导数据授权、受控替身和后续联调。

## 自测证据

| 检查 | 实际结果与执行方式 |
|---|---|
| Node 轻量用例 | 21 项通过，含 3 项新增。通过 Node `process.chdir` 进入工作区后运行 `node --preserve-symlinks --preserve-symlinks-main --experimental-transform-types --test web/tests/*.test.mjs`。保留 symlink 参数以适配 Runner 父目录权限。 |
| 源码与合同 | `python -B -X utf8 tools/check-source.py` 通过。51 个 Java 包声明及依赖、2 个 SQL 迁移、17 张表的引用和 42 个 HTTP 操作与 schema 引用通过静态核对。 |
| 迁移检查器 | `python -B -X utf8 -m unittest discover -s tools -p test_migration_checks.py` 的 5 个临时样例通过。 |
| Java 局部编译和 JUnit | 用 Java 21 执行 `javac -encoding UTF-8 -parameters -cp <现有缓存依赖> -d <临时目录> <新增模块及引用源码>` 编译 29 个文件。JUnit Platform Launcher 扫描 `org.courseplatform.assignment`、`org.courseplatform.assistant`，17 项通过。使用 `java -Dnet.bytebuddy.experimental=true -cp <临时目录与缓存依赖> <临时 Launcher 源码>` 启动，结束后已删除临时目录。缓存 Spring、MyBatis 和 Mockito 与 POM 目标组合有差异。 |

首次 Node 绝对路径通配检查因 Runner 父目录权限失败，改由 Node 设置工作目录后通过。首次 Java 启动检查因指定的 Spring Security 缓存版本缺失，改用已存在缓存后通过。未找到可复用的前端 JSX 检查器。工作区文件时间清单最初以 AGENTS.md 时间比较时混入 checkout 文件，改以本轮首条记录的创建时间核对，44 个本轮文件全部落在授权范围。时间清单只是辅助证据，Runner 负责对固定版本做完整差异和私有输入检查。

## 用例覆盖与联调断点

| 用例 | 本次证据 | 待执行 |
|---|---|---|
| TC-HW-001、002 | 发布替身返回重复学生时只写一次名单。有效名单替身拒绝跨课程班级，缺 A 或 B 任一适配器时发布返回 503。已检查授课权限、非法时间、版本冲突。 | 接入 A/B 后对真实班级关联、有效选课、知识点同课校验和 PostgreSQL 名单快照验收。 |
| TC-HW-003、004、005、010、011 | 文本路径单元验证同键重放、换键重交、旧题面引用、本人历史、无权访问和开闭毫秒边界。已交人数使用 `count(DISTINCT student_id)`，MyBatis 绑定测试核对了按作业计数和学生过滤。 | PostgreSQL 并发重交、回滚、计数和刷新持久化验收。附件部分及 TC-HW-006 待实现。 |
| TC-HW-012、TC-AI-003、004、009、010、012 | Java 对替身的超时、限流、断流、所属课程与名单、本人及题面版本隔离进行单元验证。Node 模拟辅导 503 后提交写入成功。公开提示投影仅含题面版本号、标题和要求。 | 真实 HTTP 和数据库联调，真实知识点上下文，供应商流式与故障恢复。 |
| TC-HW-007、008、009 和其他完整 TC-AI | 按定向范围，学生投影没有评分、未发布反馈或其他学生内容。 | 评分和发布反馈交付后的可见性验收，以及 AI 会话、自动生成和真实模型协议等全量用例。 |

完整 POM 编译、前端类型检查、浏览器页面和真实 Spring HTTP、Flyway、PostgreSQL、部署、供应商 API 验收均待执行。测试输入均为合成数据。现有 Spring multipart 单件上限 5 MB，Nginx 上传上限 6 MB。若后续定向实现规划中的单件 10 MB、最多三件，需先协调 `server/src/main/resources/application.yml`、`deploy/nginx/container.conf`、`deploy/nginx/host.example.conf` 的上传策略及平台错误说明。当前交付为文本重交。

## 自审、影响与回退

- 自审核对了课程与作业双层对象权限、学生名单和本人数据过滤。教师、学生和辅导分别使用限定投影。课程写锁用于发布与归档。学生写入共享锁定当前题面指针，再锁本人名单行串行分配序号。同一请求键重放原结果。数据库并发时序仍待实测。
- [V4](../../database/migrations/V4__assignment.sql)追加 7 张表，引用 V1 的课程与账号。合并与执行顺序为题库 V2、课程知识点 V3、作业 V4。本次未在数据库执行 V4。部署前先验证空 PostgreSQL 17 和从 V1 依序升级，避免 V4 先应用后补低版本。作业存在时，V4 外键也会保护仍被引用的课程。
- [接口](../../contracts/openapi.json)新增课程范围内 11 个操作；原接口和 schema 保留。发布必须具备 `AssignmentRoster` 和 `AssignmentKnowledge` 两个适配器。B 的知识点 ID 列表目前是待校验的版本选择，A 的有效名单在首发固化。题面修订保留已发布的班级与时间，统一延期和名单调整另行交付。
- V4 应用前可撤回候选的模块、路由和合同。V4 应用后，回退应用须保留已应用的 V4 迁移和历史表，并验证回退版本可通过 Flyway 校验。需要撤销数据库结构时，使用经审查的后续迁移或在独立库验证后恢复迁移前备份，按业务要求处理备份后产生的记录。
- 交付留在定向私有工作区，由 Runner 停止进程后生成快照。本轮只启动短时检查，已结束并清理 Java 临时目录。后续由 HOST-C 原主机维护分支、PR、自审记录和合并证据。

## 根记忆同步建议

中心维护者可将 HOST-C 检查点更新为“定向候选包含课程内草稿与不可变题面版本、本人文本重交、人数去重、归档阻塞与可控辅导故障隔离。V4 在 V2、V3 后集成。真实发布依赖 A 的有效名单及 B 的同课程知识点校验。Node 21、局部 JUnit 17、迁移检查器 5 项及源码合同静态核对已通过，实际数据库、HTTP 和浏览器验收待执行。” 全局索引和开发进度可引用本记录。
