# ACI-0166 实施者自证（非独立复核）

- 工单：装配 ERP 批次 Reader 与 durable 发药核验仓储
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0166-erp-batch-dispense`
- 实施提交：`6792bce0ccba4a85180f823359d75b7398c47789`
- 基线：`delivery/dlv00-clean-baseline@e95dd687dc013bfff72b647fff210e671e38278a`
- 时间：2026-09-10 +08:00

## 已证明

- 诊所映射缺失时不装配批次 Reader / 发药核验仓储。
- 请求 tenant/clinic 与映射不一致时不发起 ERP 读取。
- REST Reader 只投影映射库位批次；其他库位数量忽略。
- `Batch.disabled` 映射为 `QUARANTINED`；响应中不出现发明的 `RECALLED`。
- 数量拒绝无法精确表示的浮点值。
- Postgres 发药核验查询带 tenant_id + clinic_id + encounter_id + patient_id。
- 迁移 `0023_create_dispense_verification.sql` 纳入编号检查。
- 定向单测 45 passed；Integration `tsc --noEmit` PASS。

## 未证明

- 云上 Integration 容器重建与迁移 0023
- live ERP HTTP 发药核验
- 处方草稿生产仓储（既有 DEVELOPMENT_CLINICAL_WRITES 门禁）
- push origin / `clinic.boonai.cn` DNS
- 独立复核

## 不是

- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 不是第二套库存账；批次余额仍只在 ERPNext
