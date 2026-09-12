# AI Clinic OS

AI Clinic OS 面向 1 名医生，或 1 名医生 + 1 名护士的小诊所。当前本地交付基线已具备合成数据下的 P0 主路径软件切片：患者人工确认/建档、Quick Visit、Encounter、病历与诊断确认、确定性 Safety Engine、医生签方、收费、发药、库存过账、打印、完成就诊与随访。

> 当前状态：`SYNTHETIC-CANDIDATE / NOT CONTROLLED-PILOT-READY / NOT PRODUCTION-READY`。合成云 P0 E2E 有独立复核证据，但生产身份、真实平台/设备、监控备份、人类决策和第 13 节试点/上线签字未完成。不可用于真实诊疗，也不要录入真实患者数据。

## 多 AI 协作（开工前必读）

本项目由多个 AI 工具轮流开发（`copilot@host`、`codex@host`、`codex@vm`、`antigravity@host`），**共用同一份工作树，一次只有一个 AI 在岗**。任何 AI 开始工作前，按以下顺序读取并遵守：

1. [`AGENTS.md`](./AGENTS.md) — 仓库宪法（NON-NEGOTIABLE 规则、数据归属、临床安全、审计）。
2. [`docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md`](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md) — 多 AI 轮流开发总纲（在岗锁、防脱轨、开发/审查分级、交接规范、归档规范）。
3. [`AI-ONDUTY.md`](./AI-ONDUTY.md) — 在岗锁：状态 `FREE` 才能开工，`ACTIVE` 且非本身份则只读或停止。
4. [`AI-HANDOFF.md`](./AI-HANDOFF.md) 最后一条 — 承接上一个 AI 的进度。

工具专属入口指针：VS Code Copilot 读 [`.github/copilot-instructions.md`](./.github/copilot-instructions.md)；Cline 读 [`.clinerules/`](./.clinerules/)；Codex/Antigravity 读 `AGENTS.md`。这些文件只指向上面的规范源，不重复定义规则。

## 快速开始

要求：Node.js 22.12+（22 LTS）或 24+、pnpm 11、Docker Desktop（可选，用于基础依赖）。

```powershell
pnpm install
Copy-Item .env.example .env
pnpm dev
```

- Doctor Web: `http://localhost:5173`
- Integration health: `http://localhost:3001/health/live`
- Integration readiness: `http://localhost:3001/health/ready`

启动本地数据依赖：

```powershell
docker compose --env-file .env -f infra/docker/compose.dev.yml up -d
pnpm --filter @ai-clinic/integration run db:migrate
```

完整工程验证：

```powershell
pnpm verify
```

## 当前证据边界

- Medplum `v5.1.29`、Frappe `v16.31.0`、ERPNext `v16.32.0`、Marley `v16.5.1` 源码/API 契约锁定；
- 临床事实只归 Medplum/FHIR，经营/库存事实只归 ERPNext/Marley；
- Patient Search 保持 tenant/clinic scope、脱敏候选与人工确认；Quick Visit 不依赖 Appointment；
- AI 内容保持草稿，正式病历和处方需要医生显式确认，Safety Engine 不能被 feature flag 绕过；
- 高风险临床写入使用 durable intent/outcome 与同一幂等键恢复；审计不可写时失败关闭；
- 合成云 ACI-0180 Headless P0 E2E 3/3 与跨系统对账通过，但这不是生产平台或真实诊所验收；
- 真实录音/ASR、生产 OIDC、真实数据迁移、真实设备、受控试点和生产切流继续锁闭。

当前主线是治理账本与交付基线收口、人类 D-01～D-07 决策和生产前可靠性，不是新增患者端或继续堆 P0 功能。详细状态与执行顺序见项目进度与未完成执行清单。

## 文档

- [AI Clinic OS 诊所可交付计划（12–16 周）](./AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md)
- [总体开发计划入口](./docs/00-MASTER-DEVELOPMENT-PLAN.md)
- [工程文档索引](./docs/README.md)
- [项目进度与未完成执行清单](./docs/governance/PROJECT-PROGRESS-AND-REMAINING-WORK.md)
- [仓库协作规则](./AGENTS.md)
- [多 AI 轮流开发总纲](./docs/governance/MULTI-AI-COLLABORATION-PROTOCOL.md)
- [在岗锁（当前在岗 AI）](./AI-ONDUTY.md)
- [交接协议细则](./docs/governance/HANDOFF-PROTOCOL.md)
- [长期任务交接记录](./AI-HANDOFF.md)
