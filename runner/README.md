# 独立 C17 评测代理

代理在专用 Linux 账户下运行，应用只提供源码、用例输入及限额。Java 保留期望输出和成绩，代理以 HTTPS 和 Bearer 凭据提供私有接单、状态查询和清理确认。根路由及未授权健康检查不提供内部数据。SQLite 只在代理本地记代号、受限原始输出和完成状态，业务记录仍在 PostgreSQL。

## 模块

- `protocol.py` 验证大小、语言、代号与执行配置。
- `store.py` 持久化同代号幂等、单在途约束和恢复。
- `worker.py` 调度、主机容量门槛和清理失败停收。
- `sandbox.py` 调用固定 rootless Podman 镜像，分离编译和各个用例。
- `judge.py` 负责认证、TLS、内网收发和启动前核对。

## 启用门槛

以非 root 专用账户在 Linux cgroup v2 环境安装，提前准备固定 C17 镜像、内部证书、可用存储和 runner 私有目录。Java 需要信任代理证书的签发者。运维只从应用私有网络放行代理端口。凭据由目标环境注入，应用容器无容器引擎权限。

隔离验收必须在目标或等额独立环境完成，包含固定镜像构建及验证、cgroup 委派和配额、编译与运行墙钟期限、进程树回收、网络和文件访问隔离、输出限制、内存低水位、重启恢复及 2 GB 同机容量。通过后由运维把准确镜像引用写到受保护的 root 所有的批准文件。代理检查批准文件、镜像 digest、rootless、seccomp 和 cgroup 控制器，之后才接受任务。批准文件仅用于绑定已采集的认证材料，不能代替隔离实测。

配置项为 `JUDGE_ENABLED=true`、`JUDGE_BIND`（明确的私有 IPv4 或回环地址）、`JUDGE_PORT`（默认 8443）、`JUDGE_STATE_DIR`（专用账户所有，0700）、`JUDGE_TOKEN`、`JUDGE_IMAGE`（本机已有的完整 digest 引用）、`JUDGE_APPROVAL_FILE`、`JUDGE_TLS_CERT`、`JUDGE_TLS_KEY`。安装目录和批准文件由运维维护。示例用户级 systemd 单元由目标机管理员结合 cgroup 委派核对后采用。

代理发出真实 stdout、stderr、执行时间和已知终态。运行时间包含容器附加时延。内存峰值目前返回 null，等待目标机验证可靠计量来源。CE、RE、TLE、MLE、OLE 以已知证据区分，无法判断的退出记为基础设施错误。结果数据库只能由代理账户读取并需限期留存，运维清理时必须先确认 Java 已消费对应代号，且不能删除当前在途任务。

`python -B -m unittest discover -s runner -p "test_*.py"` 验证协议和 SQLite 状态逻辑。这些测试不调用 Podman。用例级资源上限、cgroup 进程总 CPU 消耗、内存峰值采集和隔离验收仍需在独立机器完成，验收完成前保持关闭。
