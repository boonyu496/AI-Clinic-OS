# 北京双机 Debian 12 纯净重装与 Swap（ACI-0248）

状态：`DRAFT / OPERATOR_GUIDE_ONLY / LIVE_REBUILD_WITHHELD`  
本文件不是重装授权，也不是 SSH/deploy 授权。真实云控制台操作只能由项目所有者执行。

## 1. 为什么必须重装

现有北京两台主机曾用于合成预览（`clinic-preview.boonai.cn`），含测试数据、历史密钥与可能的宝塔残留。D-06A 空库起步禁止把脏预览站提拔为生产。D-02-B 的前提是：**在腾讯云控制台彻底重装 Debian 12 64 位**，不恢复快照，不保留旧数据盘内容。

禁止：

- 在现有系统上“删库当重装”
- 从含测试库的快照/镜像恢复
- 重装后拷回旧 `/var/lib/docker` 或宝塔目录
- 把 `clinic-preview.boonai.cn` 证书或合成口令带到生产

## 2. 控制台重装清单（所有者执行）

对临床机 `82.156.85.60` 与经营机 `154.8.237.187` 分别：

1. 登录腾讯云控制台（具名子账号 + 虚拟 MFA）。
2. 选择该实例 → 重装系统 → 公共镜像 **Debian 12 64 位**。
3. 登录方式：绑定工作站已有 SSH 公钥；**不要**把口令写进工单或仓库。
4. 确认数据盘/系统盘格式化。重装完成后旧 Docker 卷与测试库必须不存在。
5. 重装后首次登录只验证：`uname -a`、无 `/www/server/panel`、无宝塔进程、磁盘为空。

本工单实施者 **MUST NOT** SSH 这两台主机。

## 3. Swap（防 2C4G OOM）

临床机 **8 GiB**，经营机 **4 GiB**。建议文件型 Swap，开机自动挂载：

```bash
# 临床机示例：8G。经营机把 count 改为 4096。
# 仅在重装后的纯净主机上由所有者执行。不要把输出贴进仓库。
fallocate -l 8G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=8192
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/99-clinic-swap.conf
sysctl --system
swapon --show
```

Swap 不足时装配策略失败关闭，不得继续宣称可承载双栈。

## 4. 重装后主机基线（仍未授权本工单执行）

- 安装 Docker CE + Compose 插件；**禁止再装宝塔**。
- 防火墙：公网只放 22（来源受限）与 80/443（仅临床机，且须另授 DNS/TLS）。经营机 8104/3306 **不对公网**。
- 工作站私钥仍只留在操作者本机，路径不得写入本目录。
- production 应用镜像只接受发布流水线记录的 `@sha256:` 不可变引用；不得在主机从 lab/cloud-test Dockerfile 构建。
- 临床机 PostgreSQL 内部 TLS 目录包含 `ca.crt`、`tls.crt`、`tls.key`；服务器证书 SAN 包含 Compose DNS `integration-postgres`，私钥权限须允许容器内 PostgreSQL 只读且不向其他服务暴露。
- `/etc/clinic-os/tunnel.env`、专用转发私钥与已核对的 `known_hosts` 均在主机生成；缺任一项时隧道 unit 不得启动。
- `clinic-preview.boonai.cn` 在生产切流前须让位下线；未获授权不得改 `clinic.boonai.cn`。
