# ACI-0172 实施者自证（非独立复核）

- 工单：工作台展示本接诊已绑定的患者确认回执
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0172-identity-confirmation-display`
- 实施提交：`1072a694da931fcc82d11f012c2f7fddf09bc73c`
- 基线：ACI-0171 HEAD `34736bc502e687a01f492193a092e0238aedecc5`
- 时间：2026-09-11 +08:00

## 已证明

- 迁移 `0026` 为 `patient_confirmation_receipt` 增加可空 `encounter_id` 与租户/诊所唯一索引。
- Encounter 创建后尽最大努力 `attachBoundEncounter`；attach 失败仍返回 200 且创建 Encounter。
- 工作台 GET 在路由层覆盖 `identityConfirmation`：绑定存在为 `recorded`，门缺失或查找失败保持 `not-recorded`，不 503。
- 查找忽略 TTL；不返回回执 UUID、姓名、电话或备注。
- Doctor Web 按字段展示「已记录（本接诊）」或「未记录」，不再硬编码未记录。
- 定向/全量：`@ai-clinic/integration` 115 files / 753 tests PASS（10 files / 20 tests skipped）；Doctor Web 9 files / 60 tests PASS；Integration 与 Doctor Web `tsc --noEmit` PASS。
- 治理三检 PASS（handoffs tasks=45）；敏感日志扫描 PASS。
- 合成机：迁移 `0026_add_patient_confirmation_encounter_id.sql` 已写入 `integration_schema_migration`，列 `encounter_id` 存在。Integration `/health/ready` 仍为 `patientConfirmation=configured`、`todayBoard=configured`。
- 预览前端：`/opt/clinic-preview/current` → `cloud-test-aci0172`（资源 `index-DYes6jn0.js`）。未改 `clinic.boonai.cn`。
- 浏览器新 Quick Visit Encounter `411289ad-e9df-4476-82ee-d34b2df9de90`：徽章「身份确认记录：已记录（本接诊）」；任务行「已记录（本接诊）；确认回执不是 Patient 临床事实」。空过敏/病史仍是未建立已确认记录。密钥未入库。

## 未证明

- 独立复核（所有者要求与 ACI-0169/0170/0171 一并延后统一复核）
- 历史 `encounter_id IS NULL` 的旧接诊会继续显示未记录
- 正式病历签署 / 签方 / 收费发药浏览器闭环
- push origin / `clinic.boonai.cn` DNS

## 不是

- 不是把确认回执写成 Patient 临床事实
- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
