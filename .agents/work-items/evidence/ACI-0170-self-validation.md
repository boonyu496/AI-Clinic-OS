# ACI-0170 实施者自证（非独立复核）

- 工单：装配 durable 今日任务板
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0170-today-board-runtime`
- 实施提交：`7c76f208d0165d1d6a47cc7a0199629b71bd80a1`
- 基线：ACI-0169 HEAD `a7aef45ba149d861cfafa7dc8582739b2d175139`
- 时间：2026-09-11 +08:00

## 已证明

- 无 `DATABASE_URL` 时 `resolveTodayBoardRuntime` 保持未配置。
- 有数据库时装配 Postgres 投影仓储、只读组装器与 append-only 读审计。
- `/health/ready` 的 `todayBoard` 在组成齐全时为 `configured`，否则 `unconfigured`。
- Quick Visit 创建 Encounter 后投影 `WAITING_INTAKE`；投影 upsert 失败仍返回 Encounter。
- 读审计与投影不含病历正文、金额或库存数量。
- 迁移 `0025_create_ops_today_task_board_audit.sql` 纳入编号检查。
- 定向 47 passed；全量 `@ai-clinic/integration` 113 files / 743 tests PASS；`tsc --noEmit` PASS。
- 治理三检 PASS（work-items / handoffs tasks=43 / agent-governance）；敏感日志扫描 PASS。
- 合成临床测试机仅重建 Integration；Dex/Medplum/Postgres 未 recreate。迁移 0025 已应用。
- 公网 `/api/health/ready`：`todayBoard=configured`（其余六项仍为 ok/configured）。
- 浏览器今日概览六桶均为「0 项」，不再是「暂不可用」。
- 合成 Quick Visit 新建 Encounter 后，投影表有 1 条 `WAITING_INTAKE` / `OPEN`。密钥未入库。

## 未证明

- 独立复核（所有者要求与 ACI-0169 一并延后统一复核）
- 收费/发药浏览器闭环
- 病历签署 / 签方后关闭对应任务桶
- 首页在 Encounter 后自动刷新任务板（当前 hook 仅在挂载时读取）
- push origin / `clinic.boonai.cn` DNS

## 不是

- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 不是第二套 Encounter / 病历 / 经营账本
