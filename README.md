# AI Clinic OS

AI Clinic OS 面向 1 名医生，或 1 名医生 + 1 名护士的小诊所。当前完成了工程基础与第一条 Patient 垂直切片：患者搜索、人工确认、最小建档、无需预约的直接 Encounter，以及当前接诊病历草稿恢复。

> 当前状态：工程骨架，不可用于真实诊疗，也不要录入真实患者数据。

## 架构与术语

数据流：**Doctor Web → Integration →（Medplum ｜ ERPNext/Marley）**。

- **Doctor Web**（`apps/doctor-web`）：医生前端，不持有平台特权凭据，不在前端编码临床/库存/权限规则。
- **Integration**（`services/integration`）：BFF / 适配层，负责租户与诊所范围校验、幂等、跨系统 ID 映射与审计；**不持有患者或库存主数据**。Medplum 与 ERPNext 只经它通信。
- **Medplum**：FHIR 服务器，临床事实（患者、就诊、诊断、处方等）的唯一数据归属。
- **ERPNext + Marley**：ERP 及其上的诊所/健康应用（`earthians/marley`），计费与库存事实的唯一数据归属。

## 多 AI 协作（开工前必读）

本项目由多个 AI 工具轮流开发，共用同一个 Git repository，但共享根只作控制树；业务与治理改动使用 clean exact-SHA worktree。任何时刻只有一个 AI 在岗。开始工作前按以下顺序读取并遵守：

1. [`AGENTS.md`](./AGENTS.md) — 仓库宪法（NON-NEGOTIABLE 规则、数据归属、临床安全、审计）。
2. [`docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md) — 多 AI 轮流开发总纲（在岗锁、防脱轨、开发/审查分级、交接规范、归档规范）。
3. [`AI-ONDUTY.md`](./AI-ONDUTY.md) — 在岗锁：状态 `FREE` 才能开工，`ACTIVE` 且非本身份则只读或停止。锁疑似失效（上一个 AI 崩溃未释放）时的接管规则见[总纲第 2.1 节](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md)。
4. [`AI-HANDOFF.md`](./AI-HANDOFF.md) 最后一条 — 承接上一个 AI 的进度。

工具专属入口指针：VS Code Copilot 读 [`.github/copilot-instructions.md`](./.github/copilot-instructions.md)；Cline 读 [`.clinerules/`](./.clinerules/)；Codex/Antigravity 读 `AGENTS.md`。这些文件只指向上面的规范源，不重复定义规则。

## 快速开始

要求：Node.js 22.12+（22 LTS）或 24+、pnpm 11（版本以 [`package.json`](./package.json) 的 `engines` / `packageManager` 为准）。PostgreSQL 为必需依赖——用下面的 Docker 起本地实例，或已有外部 PostgreSQL 时在 `.env` 配置 `DATABASE_URL` 后跳过 Docker。

```powershell
# 1. 安装依赖
pnpm install

# 2. 准备环境变量（Windows PowerShell）
Copy-Item .env.example .env
#   Linux/macOS：cp .env.example .env
#   .env 中 MEDPLUM_* 三项保持为空即可（尚无本地 Medplum 运行时）

# 3. 启动本地数据依赖（PostgreSQL / Redis / MinIO）
docker compose --env-file .env -f infra/docker/compose.dev.yml up -d

# 4. 执行数据库迁移
pnpm --filter @ai-clinic/integration run db:migrate

# 5. 启动开发环境
pnpm dev
```

- Doctor Web: `http://localhost:5173`
- Integration health: `http://localhost:3001/health/live`
- Integration readiness: `http://localhost:3001/health/ready`

**预期行为（非故障）**：未配置 Medplum 时 `/health/live` 返回 200、`/health/ready` 返回 503、Doctor Web 显示写入已禁用——这是设计上的门禁，不是坏了。配置并跑通本地 Medplum 后 readiness 才会转为就绪。

完整工程验证：

```powershell
pnpm verify
```

`pnpm verify` 先执行共享根守卫（shared-root），再执行治理校验（agent-governance / work-items / handoffs）、依赖审计（`pnpm audit`）、`format:check`、`lint`、`typecheck`、`test`、`build`。共享根在 `FREE` 时必须 clean；`ACTIVE` 时只允许 `AI-ONDUTY.md` 暂时 dirty。

## 当前切片

**第三方版本契约**（源码/API 契约锁定，详见 [`third-party-reference/versions.yaml`](./third-party-reference/versions.yaml)）：Medplum `v5.1.29`、Frappe `v16.31.0`、ERPNext `v16.32.0`、Marley `v16.5.1`。仅证明源码声明与 API 契约相容，**不代表第三方运行时已部署**（`runtime_validated: false`）。

**已实现能力**：

- Patient Search：候选检索、脱敏、禁止自动确认；
- Minimal Patient Registration：FHIR conditional create + 幂等标签；
- Quick Visit：无需 Appointment 的直接 Encounter；
- Manual Note Draft Recovery：当前 Encounter 内的病历草稿恢复与保存；
- 跨系统 ID 映射：PostgreSQL `integration_id_mapping` 迁移与仓储。

**架构原则**（体现在上述能力中）：

- 所有业务数据带 `tenant_id` + `clinic_id`，服务端强制隔离——即便单诊所也不例外，隔离逻辑不在前端，也为后续托管/多诊所预留；
- 患者匹配只返回候选，需人工确认，禁止自动合并；
- 仅临床角色可在 tenant/clinic 范围内操作草稿，敏感读取留存最小化审计事件，保存走版本并发控制；
- `integration_id_mapping` 仅存 Medplum ↔ ERPNext 的 ID 对照与幂等键，**不落患者/库存业务字段**——系统不建立第二套患者或库存主数据库；
- Medplum 未配置或不可用时，readiness 与 Doctor Web 写入门禁保持关闭。

**下一步**：构建并验证 Medplum 与 ERPNext/Marley 的独立运行环境，随后跑通 Patient 跨系统最小镜像。可领取任务见 [`AI-ONDUTY.md`](./AI-ONDUTY.md) 与 [`docs/governance/NEXT-TASK-ROADMAP.md`](./docs/governance/NEXT-TASK-ROADMAP.md)。

## 仓库结构

```
apps/doctor-web/        医生前端
services/integration/   BFF / 适配层（范围校验、幂等、ID 映射、审计）
packages/               共享 UI 与设计令牌
infra/docker/           本地数据依赖（PostgreSQL / Redis / MinIO）
docs/                   工程与治理文档
AGENTS.md / AI-*.md     协作规范与在岗锁 / 交接记录
```

## 文档

- [AI Clinic OS 诊所可交付计划（12–16 周）](./AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md)
- [总体开发计划入口](./docs/00-MASTER-DEVELOPMENT-PLAN.md)
- [工程文档索引](./docs/README.md)
- [仓库协作规则](./AGENTS.md)
- [多 AI 轮流开发总纲](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md)
- [在岗锁（当前在岗 AI）](./AI-ONDUTY.md)
- [交接协议细则](./docs/governance/HANDOFF-PROTOCOL.md)
- [长期任务交接记录](./AI-HANDOFF.md)
