# ACI-0168 实施者自证（非独立复核）

- 工单：装配 durable 患者确认回执
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0168-durable-patient-confirmation`
- 实施提交：`3c01b656e466d61a2d099b31eb986be826c5570b`
- 基线：`delivery/dlv00-clean-baseline@e8cf96aee1c59319f8ee38a719238759d26fcc6f`
- 时间：2026-09-11 +08:00

## 已证明

- 无 `DATABASE_URL` 时 `resolvePatientConfirmationRuntime` 保持未配置。
- 有数据库时装配 `PostgresPatientConfirmationGate` 与 `PostgresPatientConfirmationAuditRepository`。
- 同一范围签发请求重放返回同一回执；幂等键只以 SHA-256 入库。
- 跨租户查找失败关闭且不泄露其他租户回执；跨主体/跨患者 `FORBIDDEN`。
- 五分钟过期后绑定失败关闭。
- 同一回执绑定另一 Encounter 幂等键 `ALREADY_BOUND`；相同键可重放。
- `/health/ready` 的 `patientConfirmation` 在门与审计齐全时为 `configured`。
- 迁移 `0024_create_patient_confirmation_receipt.sql` 纳入编号检查。
- 定向单测 49 passed（含 encounters/app/gate）；patients 2 passed；Integration `tsc --noEmit` PASS。

## 未证明

- 云上 Integration 容器重建与迁移 0024
- 真实 Medplum Quick Visit E2E
- 签名 JWT 回执
- push origin / `clinic.boonai.cn` DNS
- 独立复核

## 不是

- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 不是第二套 Patient 事实；确认回执只是短期工作流门禁
