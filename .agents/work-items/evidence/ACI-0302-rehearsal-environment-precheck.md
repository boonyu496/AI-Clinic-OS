# ACI-0302 隔离演练环境预检

- 执行身份：`cursor@host`
- 时间：2026-10-01 23:25 +08:00
- 工单结论：`BLOCKED`
- 上线门禁：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持有效
- 证据上限：既有自检为 `TESTED`。本次不是整套上线演练通过，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。

## 基线

共享工作树当前检出是 `448832a642e1a525ec05d127fc2e6e2ce490fef9`，分支 `codex/aci-0300-r1-repair`。该提交是冻结候选 `176202dc48be031f05405d14a8af5c766d2964d4`（分支 `codex/aci-0301-r1-repair`）的祖先。工作树有大量既有未跟踪文件，因此没有切换或检出候选提交。

镜像回执用 `git show 176202dc:.agents/work-items/evidence/ACI-0301-R1/image-digest-receipts.json` 读取。回执原始字节 SHA-256 为 `2d1c19c3f6018eb74b2ba051592a0afe4fd718546bf5399453636cd73f657483`。回执内 `go_live` 为 `GO_LIVE_WITHHELD`。签名密钥是一次性本地公钥，私钥未入库，不是生产签名，也不是仓库签名。

两份生产 Compose 在当前检出与候选提交之间没有差异。物料清册有差异，本次没有改写任何一份清册。

| 文件 | SHA-256 | 内容 |
| --- | --- | --- |
| 当前检出 `docs/governance/FULL-SYSTEM-G2-RELEASE-CANDIDATE-BOM.md` | `b7a538c17b3f82bf2d5f2f773189d21aeb0079172afa736b8454f2f219ab4692` | 7 个名称，digest 仍为 `WITHHELD`，含 doctor-web 与 caddy |
| 候选 `176202dc` 的同一路径 | `843396f0edab5ff7361b7814cabba36a98972b127aec1c7a3e56e49f12ddd7b7` | `NOT_FROZEN`；16 个 Compose 服务、8 类镜像；写明 doctor-web 与 caddy 未冻结 |

## 镜像对照

Ed25519 验签 8/8 通过。本机 `docker image inspect` 的镜像 ID 与回执 8/8 一致。镜像没有推送到注册表。对照明细在 [image-signature-inspect.json](./ACI-0302/image-signature-inspect.json)。

| 角色 | 引用 | 结果 |
| --- | --- | --- |
| integration-postgres | `postgres:17-alpine` | 签名与本机 ID 一致 |
| medplum-postgres | `postgres:16-alpine` | 签名与本机 ID 一致 |
| redis | `redis:7-alpine` | 签名与本机 ID 一致 |
| medplum-server | `medplum/medplum-server:5.1.29` | 签名与本机 ID 一致 |
| dex | `dexidp/dex:v2.41.1` | 签名与本机 ID 一致 |
| integration | `clinic-os/production-integration:67d836f7bf94` | 签名与本机 ID 一致；本地镜像 ID，未推送 |
| mariadb | `mariadb:11.8` | 签名与本机 ID 一致 |
| erpnext | `clinic-os/production-erpnext-marley:60ee5e637adf` | 签名与本机 ID 一致；本地镜像 ID，未推送 |

## 装配预检

对 [compose.clinical.yml](../../../infra/docker/production/compose.clinical.yml) 与 [compose.operations.yml](../../../infra/docker/production/compose.operations.yml) 只执行了 `docker compose config`。没有 `compose up`，没有登录 `82.156.85.60` 或 `154.8.237.187`，没有改 DNS，没有监听公网 80/443。

干跑插值使用占位符，输出里的占位符已抹掉。发布端口只有：

- `127.0.0.1:5556` → dex
- `127.0.0.1:3001` → integration
- `127.0.0.1:8104` → erpnext frontend

`node infra/docker/production/validate-production-bom.mjs` 结果为软件目录 PASS。没有提供主机 env，因此没有做运行时密钥核对。

## 已运行的固定自检

原始日志在 [logs](./ACI-0302/logs)。这些命令的通过不关闭第 4 节整套演练。

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `corepack pnpm test:p0-rehearsal` | 0 | PASS。等级 `TESTED`，明确不声称真实 Medplum、真实 ERPNext 或 E2E |
| `corepack pnpm test:recovery-drill` | 0 | PASS。只覆盖加密往返和阈值算术，没有实测备份恢复时间 |
| `corepack pnpm test:go-live-decision` | 0 | PASS。`blockedCount` 为 12，生产仍关闭 |
| `corepack pnpm audit:dependencies` | 0 | PASS（`--audit-level=high`）。同一扫描报告 4 个 moderate |
| 临床安全固定回归 `clinical-safety-regression.suite.test.ts` | 0 | PASS。1 个文件、5 个进程内测试 |

## 演练方案第 4 节

五项都是 `NOT_RUN`。机器可读矩阵在 [rehearsal-receipt.json](./ACI-0302/rehearsal-receipt.json)。

1. SOLO/MICRO 全链路：没有启动生产等价栈，也没有现场角色走查。
2. 临床安全负例的现场演练：进程内 5 项测试通过，没有对已装配服务重放负例。
3. 权限、身份与单端口：没有做在线越权探针。Compose 干跑只证明定义里的发布端口是回环地址。
4. 库存、财务、RPO/RTO 与回退：没有 FEFO、日结或双机恢复实测。
5. 高峰、打印机、扫码枪与现场无障碍：本次没有这些现场条件。

## 未做的事

没有连接真实患者数据，没有 `git push`，没有推送镜像，没有把本次结果写成验收通过。
