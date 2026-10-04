# 北京双机纯净生产装配物料（ACI-0248 / D-02-B）

状态：`DRAFT / TUNNEL_LISTENER_ENABLED / HOST_KEY_CONSOLE_VERIFIED / FIREWALL_HOST_CLOSED / IMAGE_DIGEST_HOST_PINNED / COMPOSE_STARTED / EMPTY_SITE_CREATED / SELF_HEAL_VERIFIED / LOOPBACK_DOCTOR_WEB_SERVED / LOGIN_WALL / GO_LIVE_WITHHELD`
证据上限：软件物料 `TESTED`；主机侧 Debian 12 重装 + Swap + Docker CE + 单向 8104 持久转发；主机键独立通道已核验；主机 iptables 已收口（公网不放 80/443）；经营机/临床机 Compose 已启动空站点；隧道自愈已由实施者演练并通过非实施者独立实机复核（VR-024808 PASS / AP-024803 ACCEPTED）。**不是** `INTEGRATION-VERIFIED`、**不是** `PRODUCTION-READY`、**不是** T-06 完成。

本目录是 D-02-B 初期过渡的**两套独立 Docker Compose 物料草案**：临床机与经营机。生产域名 `clinic.boonai.cn` 的 DNS 仍锁闭。真实密钥、云主机密码、私钥、员工口令与 TOTP 种子 **MUST NOT** 入库。2026-09-20 所有者已授权防火墙收口、镜像 digest、主机 env 与 Compose。DNS / 80/443 / push 仍未授权。生产 Integration 与 ERPNext/Marley 镜像已在目标角色主机由 production Dockerfile 构建，digest 写入 `/etc/clinic-os/*.env`（未回传仓库）。经营机空站点 `erp.internal` 与临床机 Compose 已启动。DNS / 80/443 / push 仍未授权。

## 硬红线

1. **空库起步（D-06A）**：禁止把现有合成预览脏机直接升为生产。所有者须先在腾讯云控制台对两台主机执行 **Debian 12 64 位纯净重装**，清除宝塔、旧日志、弱测试口令与测试脏库。见 `host-prep-clean-reinstall.md`。
2. **双机不得混装**：临床机不跑 ERPNext/Marley/MariaDB；经营机不跑 Medplum/Dex/Integration。
3. **公网只暴露 TLS 反代**：数据库、Redis、Medplum、ERPNext 管理端口不得直接暴露公网。Compose 发布端口一律 `127.0.0.1`。
4. **跨机通信**：禁止临时手工 SSH 隧道作为生产路径。须开机常驻自愈加密通道。见 `cross-host-tunnel.md`。
5. **实验室 fixture** `AI Clinic Synthetic` 不得当作生产 clinic/ERP 映射。
6. **运行物隔离**：production Compose 禁止引用 `cloud-test`、开发或 lab 镜像。Integration 与包含 ERPNext/Marley 的 Frappe 镜像必须由 CI 产出并以 `@sha256:` 不可变摘要注入；缺失时 Compose 配置阶段失败。
7. **临床附件持久化**：Medplum 文件型 Binary 使用独立持久卷；真实装配前仍须完成加密备份与恢复演练。

## 主机分工

| 角色   | 现有公网 IP（过渡标识，不是 DNS 授权） | 规格        | Swap      | Compose                  | 跑什么                                                                                  | 不跑什么             |
| ------ | -------------------------------------- | ----------- | --------- | ------------------------ | --------------------------------------------------------------------------------------- | -------------------- |
| 临床机 | `82.156.85.60`                         | CVM 2C4G    | **8 GiB** | `compose.clinical.yml`   | Doctor Web 静态站、主机 Nginx、Integration、Medplum、Postgres ×2、Dex、Redis、Binary 卷 | ERPNext / MariaDB    |
| 经营机 | `154.8.237.187`                        | 轻量云 2C4G | **4 GiB** | `compose.operations.yml` | ERPNext + Marley backend/frontend、WebSocket、队列 worker、scheduler、MariaDB、Redis    | Medplum / Dex / 宝塔 |

长期标准模型仍是成都 `ap-chengdu` 单地域 Compose（ACI-0203）。D-02-B 只授权**初期**用北京双机冷启动，且必须纯净重装。

## 推荐装配顺序（人类在控制台执行；已授权步骤除外，其余不得代做）

1. 所有者在腾讯云控制台重装两台主机为 Debian 12（不恢复快照、不保留数据盘脏库）。
2. 用工作站私钥登录，确认无宝塔、无旧 Docker 卷、无测试库。
3. 按 `host-prep-clean-reinstall.md` 安装 Docker CE、配置 Swap；防火墙来源收口须另授。
4. 由发布流水线产出 production 专用 Integration 和 ERPNext/Marley 镜像，记录 SBOM/签名并把不可变 digest 写入主机本地 env；禁止从 lab Dockerfile 现场构建。
5. 在临床机生成 PostgreSQL 内部 CA/服务器证书，证书 SAN 包含 `integration-postgres`；私钥只放主机 secret 目录。
6. 在主机本地复制 `clinical.env.example` / `operations.env.example` 为未跟踪的 `.env`，填入必需变量（**不要**拷回仓库）；任一必需值为空时不得启动。
7. 先起经营机 Compose 并按受控 runbook 创建空站点，再起临床机 Compose；autossh unit 健康后 Integration 才访问 ERP。
8. 用合成数据跑认证 / contract / 幂等 / 对账 / 降级与 Binary 重建恢复。真实患者导入属于 T-07，本切片禁止。

截至 2026-09-20：步骤 1–7 中 Swap/Docker、主机防火墙收口、主机侧镜像 digest、经营机 Compose、空站点与临床机 Compose 已执行（未开 80/443）。主机 env 与 digest 未回传仓库。DNS 仍须另授。本 README 仍是物料清单，不是 T-06 完成。

## 本地自检（不 SSH）

Dex 登录模板由本目录 `dex-web/` 提供，临床机 Compose 以只读方式挂载到 `/srv/dex/web`，`dex.yaml.example` 的 `frontend.dir` 指向该目录。部署装配时须将模板目录与 Compose 一并交付；预览环境模板不是生产挂载路径。此处仅校验物料，不代表生产 Dex 页面已实机验证。

```text
corepack pnpm test:production-platform
corepack pnpm validate:deployment-security
node infra/docker/production/validate-production-bom.mjs \
  --clinical-env /etc/clinic-os/clinical.env \
  --operations-env /etc/clinic-os/operations.env
```

该命令除检查仓库物料外，还会拒绝运行环境文件中的可变应用镜像引用；`PROD_INTEGRATION_IMAGE` 与 `PROD_ERPNEXT_IMAGE` 必须为完整的 `@sha256:` digest 引用。只检查仓库目录时可省略两个参数，但这不能替代装配前的运行环境校验。

这些检查只证明：双机目录、组件拆分、禁止 lab 运行物、required-variable 形状、autossh 单一路径、Dex/TOTP 接线、Binary 持久卷、回环端口与仓库占位文件符合软件契约。它们不证明镜像已发布、Compose 已装配、数据库/身份已启动、自愈已验证，也不改 DNS。主机重装、Swap、Docker、8104 持久转发、主机键核验与主机防火墙收口以 2026-09-20 实机交接为准，不由本命令单独证明。
