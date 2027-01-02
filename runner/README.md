# 独立 C17 评测代理

代理在专用 Linux 账户下运行，应用只提供源码、用例输入及限额。Java 保留期望输出和成绩，代理以 HTTPS 和 Bearer 凭据提供私有接单、状态查询和清理确认。根路由及未授权健康检查不提供内部数据。SQLite 只在代理本地记代号、受限原始输出和完成状态，业务记录仍在 PostgreSQL。

## 模块

- `protocol.py` 验证大小、语言、代号与执行配置。
- `store.py` 持久化同代号幂等、单在途约束和恢复。
- `worker.py` 调度、主机容量门槛和清理失败停收。
- `sandbox.py` 调用固定 rootless Podman 镜像，分离编译和各个用例。
- `cgroup.py` 验证 payload cgroup 及实际资源控制，读取内核累计 CPU 与峰值内存。
- `streams.py` 监督 Podman 客户端、限流收发与回收。
- `judge.py` 负责认证、TLS、内网收发和启动前核对。

## 启用门槛

以非 root 专用账户在 Linux cgroup v2 环境安装，提前准备固定 C17 镜像、内部证书、可用存储和 runner 私有目录。Java 需要信任代理证书的签发者。运维只从应用私有网络放行代理端口。凭据由目标环境注入，应用容器无容器引擎权限。

隔离验收在目标或等额独立环境完成，覆盖固定镜像、cgroup 委派和配额、编译与运行时限、进程树回收、网络与文件隔离、输出限制、低内存准入、重启恢复及 2 GB 同机容量。运维安装 `course-judge.service` 与 `zhikejudge.slice` 两个用户级单元。专用账户的 systemd 用户管理器必须运行，且 `zhikejudge.slice` 只承载评测 payload。Python、Podman/Conmon 控制进程和其他业务都应在 slice 外。确认目标内核允许该账户对专用 slice 的 `memory.peak` 执行同文件描述符重置与读取。

通过现场验收后，由运维把准确镜像引用与配置版本写入 root 所有的批准文件，格式为 `{"image":"<完整固定镜像引用>","profile":"LAB_V1_CGROUP_ACCOUNTING"}`。先前只存镜像引用的纯文本批准文件需要重新验收后迁移。批准文件目录链应为 root 所有且仅 root 可写。服务启动时检查批准文件、固定镜像、rootless、seccomp 和 cgroup 控制器，再初始化一个固定的探测容器检查实际 cgroup 位置与配额。启动探测不运行容器入口。文件与启动探测只是准入门槛，现场隔离验证的证据须独立保留。[Podman 初始化手册](https://docs.podman.io/en/stable/markdown/podman-init.1.html)

配置项为 `JUDGE_ENABLED=true`、`JUDGE_BIND`（明确的私有 IPv4 或回环地址）、`JUDGE_PORT`（默认 8443）、`JUDGE_STATE_DIR`（专用账户所有，0700）、`JUDGE_TOKEN`、`JUDGE_IMAGE`（本机已有的完整 digest 引用）、`JUDGE_APPROVAL_FILE`、`JUDGE_TLS_CERT`、`JUDGE_TLS_KEY`。安装目录和批准文件由运维维护。示例用户级 systemd 单元由目标机管理员结合 cgroup 委派核对后采用。

### 资源读数与恢复

- 每个阶段独立初始化容器。启动用户程序前，代理从已初始化的 payload PID 验证容器实际进入专用 slice，并核对 CPU 周期配额、memory、swap 和 pids 上限。编译与运行分别采用 10 秒和 2 秒的聚合 CPU 预算，依照 `cpu.stat` 的累计增量监督，包括子进程。采样周期为 20 ms，加上调度延迟存在误差；0.75 核的周期配额由内核持续执行，且墙钟和容器自身的超时均独立约束。
- 运行耗时包含容器启动附加时延。每个阶段从专用 slice 的同一文件描述符重置、读取 `memory.peak`，报告评测进程树按内核口径记账的 KiB 峰值，计入页缓存和内核资源。进程状态与容器名清理完成后，由仍存活的父 slice 提供最终读数。峰值不是程序进程的 RSS。MLE 需要工作负载所在 slice 的 OOM 与 OOM kill 事件，无法证明原因的强制退出视为基础设施故障。[Linux cgroup v2 内核文档](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- 正常退出的程序应输出合法 UTF-8。非法字节使该用例得到 RE，并返回简短的编码提示；现有 TLE、MLE 和 OLE 等结论继续保留。stderr 等诊断使用替代字符，再按编码后的字节上限截断。合法 stdout 原样交给 Java 比对。
- 指标丢失、实际配额不符、清理后仍有进程或无法证明回收时，代理停止接收并保留在途代号。重启先清理带评测标签的容器，再确认专用 slice 已无进程、收回任务目录，并完成启动探测。随后才允许把之前中断的运行标为基础设施失败。结果数据库由代理账号读取。清理存储前先确认 Java 已消费对应代号并保留当前在途任务。

`python -B -m unittest discover -s runner -p "test_*.py"` 覆盖协议、SQLite 状态、模拟的计量控制和回收门槛。轻量测试不调用 Podman。实际 JVM 到代理的传输、rootless 用户和内核配额、内存峰值重置、总 CPU 计量及 2 GB 容量仍需独立现场验证。验收完成前，保持真实评测关闭。
