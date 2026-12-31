# 知课 · 课程智慧教学平台

React + TypeScript + Spring Boot + PostgreSQL。当前为 **v0.1.0 首轮开发源码**：已建立身份、课程、班级和学生导入的前后端流程；其他六个业务领域按后续阶段继续实现。当前不能视为九模块项目全部完成或已验收。

## 共同开发

共享仓库为 [5intro/zhike-course-platform](https://github.com/5intro/zhike-course-platform)，默认分支为 `main`。首次获取项目时运行以下命令。

```sh
git clone https://github.com/5intro/zhike-course-platform.git
cd zhike-course-platform
```

主责主机从最新的 `main` 创建自己的任务分支，在本机测试后推送到 GitHub，发起 Pull Request（PR）、自审并自行合并。按[交付流程](docs/项目要求.md#主责主机自行交付)回填测试、自审及合并记录。公开仓库允许所有人读取，写入权限由仓库所有者单独授予。原始课程资料、连接说明、真实环境变量、学生名单和节点凭据应留在本地。

## 目录与协作入口

先看[项目要求](docs/项目要求.md)和[主机分工台账](docs/主机分工台账.md)。每人对应一台开发主机，同一项功能的前端、后端、数据库与验收由同一台主机交付。按台账中的需求前缀找到主责和依赖，再核对 Center 的实际绑定。

`web/`、`server/` 和 `database/` 放实现，`contracts/` 存接口合同，`tools/` 存检查脚本，`deploy/` 存部署材料。`工程规划/` 维护设计与用例，`docs/` 维护项目要求、分工和进度。原始要求与调研资料单独保留在本地。

## 从哪里看

| 入口 | 内容 |
|---|---|
| [AGENTS.md跨会话记忆](AGENTS.md) | 新会话首先阅读；每一步同步维护当前状态、约束与断点 |
| [逐步变更记录](docs/变更记录/README.md) | 每一步独立记录文件、决定、验证结果及下一步 |
| [开发进度与本次验证](docs/开发进度.md) | 已写代码、测试结果、未验证内容及下一阶段依赖 |
| [架构和页面规范](docs/架构与页面规范.md) | 共享组件、路由权限、接口协作与首批接入步骤 |
| [Center 项目文档核对稿](docs/Center项目文档.md) | 初始化用的八项约定、分工、验收及风险 |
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

本机仅做轻量检查，复用 IDE 自带的 Java 21 和 Maven，以及已有的 Node 24。系统默认 Node 20 不满足前端要求。依赖锁通过仅解析元数据生成，本机未安装项目 node_modules 或构建镜像。

## 在独立开发环境启动

共享服务器已完成 PostgreSQL 17 和 Flyway V1 部署。以下建库步骤仅适用于新的独立开发库。各主机开发时使用自己的数据库，已部署的团队数据库由集成环境统一管理。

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

在具备依赖安装条件的开发环境，前端使用仓库锁文件安装并启动。

```sh
cd web
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

访问 http://127.0.0.1:5173，前端默认把 `/api` 转到本机 18080，避开 Coordica 管理台。换端口时，在启动 Spring 和 Vite 的两个终端设置同一 `SERVER_PORT` 环境变量。容器内部仍使用 8080。正式部署使用 HTTPS 和 `COOKIE_SECURE=true`。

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
