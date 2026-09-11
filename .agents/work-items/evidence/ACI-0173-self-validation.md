# ACI-0173 实施者自证（非独立复核）

- 工单：医生工作台显式确认正式病历
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0173-note-confirm`
- 实施提交：`0ec62be33f60c308475ebd6bec08ef77bece1302`
- 基线：ACI-0172 HEAD `5159ebce341d8fb1c07f6f61d3f33f5bb384f633`
- 时间：2026-09-11 +08:00

## 已证明

- Doctor Web `confirmEncounterNote` 对 `POST /v1/encounters/:id/note-confirm` 发送 `Idempotency-Key`。
- 「保存病历草稿」仍只 `PUT /note-draft`；未保存草稿点确认只报错，不发 `note-confirm`。
- 确认后标题「手工病历（已确认）」、徽章「已医生确认（正式病历）」、任务行「已医生确认（本接诊）」；保存/确认按钮隐藏，文本框只读。
- 任务行不再写「Blocked：尚未满足 FHIR、身份与不可变审计门槛」。
- 定向/全量：Doctor Web 9 files / 62 tests PASS；Doctor Web `tsc --noEmit` PASS。
- 预览前端：`/opt/clinic-preview/current` → `cloud-test-aci0173`（资源 `index-DXz0AiKH.js`）。保留 `cloud-test-aci0172` 与 `cloud-test-c1d6dd5`。未改 `clinic.boonai.cn`。
- 浏览器新 Quick Visit Encounter `9b254f6f-941f-4e2b-97db-95ae0c1db7e6`：保存草稿后显式确认成功；空过敏/病史仍是未建立已确认记录。密钥未入库。

## 未证明

- 独立复核（所有者要求与 ACI-0169 至 ACI-0172 一并延后统一复核）
- 病历补正 / 作废
- 签方 / 收费发药浏览器闭环
- push origin / `clinic.boonai.cn` DNS

## 不是

- 不是把保存当作正式病历确认
- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
