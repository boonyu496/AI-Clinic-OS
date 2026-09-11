# ACI-0167 实施者自证（非独立复核）

- 工单：装配 durable 病历草稿与处方草稿仓储
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0167-clinical-write-stores`
- 实施提交：`991c567931107da1c506636b0c83b70fddf990ec`
- 基线：`delivery/dlv00-clean-baseline@1c17d54a740f440f249053dfa3f2a229fb996a55`
- 时间：2026-09-11 +08:00

## 已证明

- 无 `DATABASE_URL` 时 `resolveClinicalWriteRuntime` 保持未配置。
- 有数据库时装配 `PostgresEncounterNoteRepository`、`PostgresPrescriptionDraftRepository`、`LocalDrugCatalogProvider`、`LocalInventoryStatusProvider`。
- 该组成对象不含 `patientConfirmationGate` 或 `principalResolver`。
- `/health/ready` 的 `clinicalWriteStores` 在四仓储齐全时为 `configured`，缺任一项为 `unconfigured`。
- `DEVELOPMENT_CLINICAL_WRITES` 仍只接线内存患者确认门与固定开发身份；`production_verified` 不得组合该开关（既有 config 约束）。
- 定向单测：clinical-write-runtime + app + config 29 passed；clinical-notes/prescriptions/drug-catalog/inventory-status/runtime-resolver 54 passed；Integration `tsc --noEmit` PASS。

## 未证明

- 云上 Integration 容器重建
- 真实 Medplum 签方或发药
- 持久化/签名患者确认回执
- push origin / `clinic.boonai.cn` DNS
- 独立复核

## 不是

- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 不是第二套病历或处方事实源；正式事实仍在 Medplum
- 不是 durable 患者确认 ADR
