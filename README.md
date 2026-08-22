# AI Clinic OS

AI Clinic OS 面向 1 名医生，或 1 名医生 + 1 名护士的小诊所。本仓库当前完成了工程基础与第一条 Patient 垂直切片：Doctor Web 可执行患者搜索、人工确认、最小建档、直接 Encounter 与当前接诊病历草稿恢复；Integration 通过独立 Medplum 适配层执行带诊所范围与幂等保护的 FHIR 操作。

> 当前状态：工程骨架，不可用于真实诊疗，也不要录入真实患者数据。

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

## 当前切片

- Medplum `v5.1.29`、Frappe `v16.31.0`、ERPNext `v16.32.0`、Marley `v16.5.1` 源码/API 契约锁定；
- Patient Search：tenant/clinic scope、脱敏候选、禁止自动确认；
- Minimal Patient Registration：FHIR conditional create + 幂等标签；
- Quick Visit：无需 Appointment 的直接 Encounter；
- Manual Note Draft Recovery：仅临床角色可在当前 Encounter、tenant/clinic 范围内恢复草稿；读取留存最小化审计事件，保存继续使用版本并发控制；
- PostgreSQL `integration_id_mapping` 迁移和仓储；
- Medplum 未配置或不可用时，readiness 与 Doctor Web 写入门禁保持关闭。

当前版本锁只证明源码声明和 API 契约相容，不代表第三方运行时已部署。下一切片是构建并验证 Medplum 与 ERPNext/Marley 的独立运行环境，随后跑通 Patient 跨系统最小镜像。系统不会建立第二套患者或库存主数据库。

## 文档

- [AI Clinic OS 诊所可交付计划（12–16 周）](./AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md)
- [总体开发计划入口](./docs/00-MASTER-DEVELOPMENT-PLAN.md)
- [工程文档索引](./docs/README.md)
- [仓库协作规则](./AGENTS.md)
- [长期任务交接记录](./AI-HANDOFF.md)
