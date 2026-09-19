# 北京双机纯净生产装配物料（ACI-0248 / D-02-B）

状态：`DRAFT / SYNTHETIC_BOM_ONLY / LIVE_ASSEMBLY_WITHHELD`  
证据上限：`TESTED`（本地物料与失败关闭断言）。**不是** `INTEGRATION-VERIFIED`、**不是** `E2E-VERIFIED`、**不是** `PRODUCTION-READY`、**不是** T-06 完成。

本目录是 D-02-B 初期过渡的**两套独立 Docker Compose 物料草案**：临床机与经营机。生产域名 `clinic.boonai.cn` 的 DNS 仍锁闭。真实密钥、云主机密码、私钥、员工口令与 TOTP 种子 **MUST NOT** 入库。本工单 **未授权** SSH、重装、push、deploy 或改 DNS。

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

## 推荐装配顺序（人类在控制台执行；本仓库不得代做）

1. 所有者在腾讯云控制台重装两台主机为 Debian 12（不恢复快照、不保留数据盘脏库）。
2. 用工作站私钥登录，确认无宝塔、无旧 Docker 卷、无测试库。
3. 按 `host-prep-clean-reinstall.md` 安装 Docker CE、配置 Swap、配置防火墙。
4. 由发布流水线产出 production 专用 Integration 和 ERPNext/Marley 镜像，记录 SBOM/签名并把不可变 digest 写入主机本地 env；禁止从 lab Dockerfile 现场构建。
5. 在临床机生成 PostgreSQL 内部 CA/服务器证书，证书 SAN 包含 `integration-postgres`；私钥只放主机 secret 目录。
6. 在主机本地复制 `clinical.env.example` / `operations.env.example` 为未跟踪的 `.env`，填入必需变量（**不要**拷回仓库）；任一必需值为空时不得启动。
7. 先起经营机 Compose 并按受控 runbook 创建空站点，再起临床机 Compose；autossh unit 健康后 Integration 才访问 ERP。
8. 用合成数据跑认证 / contract / 幂等 / 对账 / 降级与 Binary 重建恢复。真实患者导入属于 T-07，本切片禁止。

未获另行授权前，不要执行上述步骤。本 README 只是物料清单。

## 本地自检（不 SSH）

```text
corepack pnpm test:production-platform
corepack pnpm validate:deployment-security
node infra/docker/production/validate-production-bom.mjs \
  --clinical-env /etc/clinic-os/clinical.env \
  --operations-env /etc/clinic-os/operations.env
```

该命令除检查仓库物料外，还会拒绝运行环境文件中的可变应用镜像引用；`PROD_INTEGRATION_IMAGE` 与 `PROD_ERPNEXT_IMAGE` 必须为完整的 `@sha256:` digest 引用。只检查仓库目录时可省略两个参数，但这不能替代装配前的运行环境校验。

这些检查只证明：双机目录、组件拆分、禁止 lab 运行物、required-variable 形状、autossh 单一路径、Dex/TOTP 接线、Binary 持久卷、回环端口与仓库占位文件符合软件契约。它们不证明镜像已发布、主机已重装、数据库/身份/隧道已启动，也不改 DNS。
