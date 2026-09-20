# 北京双机 Debian 12 纯净重装与 Swap（ACI-0248）

状态：`DRAFT / OPERATOR_GUIDE_ONLY / LIVE_REBUILD_DONE / FIREWALL_HOST_CLOSED / IMAGE_DIGEST_HOST_PINNED / GO_LIVE_WITHHELD`
本文件不是 deploy / DNS 授权。2026-09-20 所有者已授权 Debian 12 重装后的 Swap、Docker CE、单向 8104 隧道、主机防火墙收口、主机 env 与 Compose。经营机 ED25519 主机键已由所有者独立通道核验（`HOST_KEY_CONSOLE_VERIFIED`）。生产镜像 digest 已写入主机 env；Compose 已按经营机 → 空站点 → 临床机顺序启动。这不是 `PRODUCTION-READY`。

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

本文件原软件切片禁止代做控制台重装。2026-09-20 重装已由所有者完成；其后 SSH 仅限已授权步骤。未获对应步骤授权前，实施者 MUST NOT 继续改防火墙、Compose 或 DNS。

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

## 4. 重装后主机基线（2026-09-20 部分已执行）

已执行（见 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`）：Docker CE + Compose 插件；**禁止再装宝塔**。Swap 已配。单向 8104 隧道已启用。主机 iptables `CLINIC-OS-INPUT` 已收口：公网 22 来源受限；经营机另放行临床机公网 IP 的 22 以保隧道；**未开 80/443**（DNS/TLS 未授）。

仍须另授：

- 生产 Integration / ERPNext+Marley 镜像由发布流水线写入 `@sha256:` digest。北京主机访问 `registry-1.docker.io` 会超时；主机侧使用腾讯云 `registry-mirrors`（`https://mirror.ccs.tencentyun.com`）拉取官方基础镜像后再按 production Dockerfile 构建。禁止改用 lab/cloud-test Dockerfile。2026-09-20 已在目标角色主机写入 digest。
- 防火墙：经营机 8104/3306 **不对公网**。主机 INPUT 已 DROP 非授权来源；云控制台安全组/轻量防火墙仍须所有者核对其与主机规则一致。
- 工作站私钥仍只留在操作者本机，路径不得写入本目录。
- production 应用镜像只接受发布流水线记录的 `@sha256:` 不可变引用；不得在主机从 lab/cloud-test Dockerfile 构建。
- 临床机 PostgreSQL 内部 TLS 目录包含 `ca.crt`、`tls.crt`、`tls.key`；服务器证书 SAN 包含 Compose DNS `integration-postgres`，私钥权限须允许容器内 PostgreSQL 只读且不向其他服务暴露。
- `/etc/clinic-os/tunnel.env`、专用转发私钥与 `known_hosts` 均在主机生成；缺任一项时隧道 unit 不得启动。2026-09-20 经营机 ED25519 主机键已由所有者独立通道与临床机 `known_hosts` 比对一致（`HOST_KEY_CONSOLE_VERIFIED`）。这 **不是** 自愈已验证，也 **不是** 闭环验收通过。
- `clinic-preview.boonai.cn` 在生产切流前须让位下线；未获授权不得改 `clinic.boonai.cn`。
