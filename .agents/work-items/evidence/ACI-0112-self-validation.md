# ACI-0112 实施者自验记录

- 执行者：`codex@host`
- 时间：2026-09-05 00:26 GMT+8
- 基线：`delivery/dlv00-clean-baseline@36f439c7e37d36231c7bd655b1fae204b0bb551a`
- 声明级别：`IMPLEMENTED_CANDIDATE / SELF_TESTED / AWAITING_INDEPENDENT_REVIEW`
- 数据分类：`NO_PATIENT_DATA`

## 实际通过的检查

- ACI-0112 定向 integration：4 files、23 tests 全部通过（Node 24，`--testTimeout 15000`）。
- Doctor Web：1 file、16 tests 全部通过（Node 24，`--testTimeout 15000`）。
- integration 全量：36 files、189 tests 全部通过（Node 24，`--testTimeout 15000`）。
- 全仓 ESLint：通过。
- integration 与 Doctor Web TypeScript `--noEmit`：通过。
- workspace build：4/5 个包含 build script 的 workspace project 全部通过；Doctor Web Vite 产物生成成功。
- 治理三检：`check-governance.mjs`、`check-work-items.mjs`、`check-handoffs.mjs` 通过（最终状态写入后需再次复跑）。
- 2026-09-05 08:06 GMT+8 使用 Ajv 2020-12 + `ajv-formats` 对当前工件做完整 Schema 验证：`ACI-0112.json` 与 `agent-outputs/ACI-0112.json` 均为 `SCHEMA_PASS`；随后治理三检复跑通过（handoff tasks=9）。

所有 Node/pnpm 检查都在 `C:\Temp\ai-clinic-os-aci0112-validation` 的非权威验证副本中执行，原因是 VMware UNC 工作区直接启动 Node/pnpm 会触发路径解析异常；副本由当前共享工作树同步，并使用仓库锁定的 pnpm 11.16.0 与 Node 24.19.0。

## 安全负向覆盖

- 跨 tenant 回执阻断。
- 跨 actor 回执阻断。
- 跨 patient 回执阻断。
- 五分钟到期时失败关闭。
- 同一回执跨 Encounter 请求重放阻断；同一请求幂等重试允许。
- 缺失确认回执时返回 400，且不调用 Encounter 写入。
- Encounter 绑定审计失败时返回 typed 503，且不调用 Encounter 写入。
- 确认审计失败时返回 typed 503，且不向调用方返回回执。

## 未验证边界与已知基线问题

- 当前主机没有 `docker` 或 `psql`，因此未在真实 PostgreSQL 上执行 0008 迁移；仅由代码审查、迁移命名/顺序检查和仓储测试覆盖。此项仍需集成环境验证。
- 未连接真实 Medplum、真实 OIDC、真实审计数据库，也未执行浏览器 E2E 或生产部署；不得声明 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
- 全仓 `format:check` 被 49 个既有、任务外文件阻断；ACI-0112 的 TypeScript/JSON/Markdown 文件已单独由 Prettier 格式化，SQL 人工检查。
- `pnpm audit --prod --audit-level=high` 报告 10 个既有传递依赖漏洞（2 moderate、8 high，`fast-uri` 经 Fastify/AJV 链路）；本任务未变更依赖，未擅自升级。
- 风险等级为 HIGH；实施者自验不能替代其他 AI 的独立复审。
