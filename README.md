# 知课 · 课程智慧教学平台

React + TypeScript + Spring Boot + PostgreSQL。当前为 **v0.1.0 首轮开发源码**：已建立身份、课程、班级和学生导入的前后端流程；其他六个业务领域按后续阶段继续实现。当前不能视为九模块项目全部完成或已验收。

## 共同开发

共享仓库为 [5intro/zhike-course-platform](https://github.com/5intro/zhike-course-platform)，默认分支为 `main`。首次获取项目时运行以下命令。

```sh
git clone https://github.com/5intro/zhike-course-platform.git
cd zhike-course-platform
```

建议从最新的 `main` 创建任务分支，通过 Pull Request 合并。公开仓库允许所有人读取，写入权限由仓库所有者单独授予。原始课程资料、连接说明、真实环境变量、学生名单和节点凭据应留在本地。

## 从哪里看

| 入口 | 内容 |
|---|---|
| [AGENTS.md跨会话记忆](AGENTS.md) | 新会话首先阅读；每一步同步维护当前状态、约束与断点 |
| [逐步变更记录](docs/变更记录/README.md) | 每一步独立记录文件、决定、验证结果及下一步 |
| [开发进度与本次验证](docs/开发进度.md) | 已写代码、测试结果、未验证内容及下一阶段依赖 |
| [工程总规划](工程规划/README.md) | 九模块完整设计与需求 |
| [接口合同](contracts/openapi.json) | 31个HTTP操作及请求响应结构 |
| [部署准备](deploy/README.md) | 以后使用Docker部署的配置与前置步骤 |

## 本轮实现

- 统一登录、教师注册与管理员审批、个人资料、强制初始改密、密码重置和账号禁用；旧会话按凭据版本失效。
- 按用户授权查看课程，创建和编辑课程、富文本大纲清理、草稿开放、归档及空草稿删除；更新采用版本检查。
- 班级列表、详情与关联课程，按学号添加和移除学生，关联班级时同步选课。
- UTF-8 CSV / XLSX名单预检、错误行显示、整批确认、已有身份冲突检查、重复操作保护和初始凭据一次性提供。
- 10张PostgreSQL业务表、Flyway迁移、审计记录、统一错误和请求编号、CSRF与登录限流。

前端为8个实际接口页面，按业务分包。没有将尚未实现的作业、AI、题库、考试、图谱和评测做成假成功页面。

## 本机资源约束

本轮未安装项目node_modules，未下载JDK/Maven/PostgreSQL，未运行Docker命令、拉取镜像或创建容器。现有Node运行时用于轻量测试；没有生成dist或JAR。

当前电脑命令路径中没有可用的Java 21、Maven和PostgreSQL客户端，已发现的JDK为Java 8，不满足工程要求。系统Node 20.18也不适用于本项目Vite配置；可复用Codex已有的Node 24运行时做轻量检查，不需要另装Node。

## 将来具备运行环境时

以下是启动说明，本轮没有执行依赖安装、建库和启动服务。

需要Java 21、Maven 3.9+、Node 22.12+或24、PostgreSQL 17。先建立仅用于本项目的数据库角色与空库。使用数据库管理员在psql内执行：

```sql
CREATE ROLE course_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\password course_app
CREATE DATABASE course_platform OWNER course_app;
```

后端使用环境变量，不会自动读取根目录的.env。首次启动设置DB_URL、DB_USER、DB_PASSWORD、BOOTSTRAP_ADMIN_ENABLED=true和至少12字符的BOOTSTRAP_ADMIN_PASSWORD。账号创建后关闭初始化开关并移除初始化口令；启动器不会覆盖已经存在的管理员密码。

```text
DB_URL=jdbc:postgresql://127.0.0.1:5432/course_platform
DB_USER=course_app
DB_PASSWORD=你设置的本地数据库口令
BOOTSTRAP_ADMIN_ENABLED=true
BOOTSTRAP_ADMIN_USER=admin
BOOTSTRAP_ADMIN_PASSWORD=你生成的初始管理员口令
```

从根目录运行后端；Flyway读取database/migrations这一份迁移源：

```sh
mvn -f server/pom.xml spring-boot:run
```

前端首次安装时生成并提交package-lock.json，再运行开发服务。当前没有伪造锁文件；Docker前端构建也会要求这份锁文件存在。

```sh
cd web
npm install --ignore-scripts --no-audit --no-fund
npm run dev
```

访问http://127.0.0.1:5173，前端把/api转发至本机8080，保持同源Cookie和CSRF。正式部署必须HTTPS且COOKIE_SECURE=true。

## 第一条人工联调流程

1. 初始化管理员，登录后改密并重新登录。
2. 教师注册；管理员通过审核；教师登录。
3. 教师创建课程和班级，在课程详情关联班级。
4. 下载名单模板，保留学号前导零，先预检再确认，妥善交付初始凭据。
5. 开放课程；学生使用学号登录，首次改密后查看已选课程及大纲。
6. 验证另一教师不能读取该课程，禁用学生后原会话失效，重复导入不新增账号。

初始密码只保存在首次成功响应的内存中，不入库、不记日志、不保存浏览器持久缓存。如果首次响应丢失，重复确认只返回处理统计；由管理员显式重置密码，不能为了重放而保存明文密码。

## 轻量检查

已有Node 24时，无需安装任何项目依赖即可运行：

```sh
node --experimental-transform-types --test "web/tests/*.test.mjs"
python tools/check-source.py
```

tools/check-frontend.mjs可以使用已经安装的Playwright Babel包解析前端，不会安装浏览器或生成构建文件。完整命令和本轮结果见开发进度。

server/src/test中的JUnit用例不连接数据库、不使用容器；将来具备现成JDK21与Maven依赖时，可单独运行mvn -f server/pom.xml test。真实数据库、并发与Docker隔离测试留待具备环境后执行。
