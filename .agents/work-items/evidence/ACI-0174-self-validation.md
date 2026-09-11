# ACI-0174 实施者自证（非独立复核）

- 工单：医生工作台展示处方签方状态
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0174-prescription-sign`
- 实施提交：`2a36555e892a16252299cbe27468284d9e06bc19`（UI `144eed1935f7ca3589e25eb5160bffa698d8ada2`）
- 基线：ACI-0173 HEAD `59df8e7eda914568b2387561a7f4ef85447789da`
- 时间：2026-09-11 +08:00

## 已证明

- 工作台任务行读取既有处方草稿状态：无草稿「尚未保存可签署的处方草稿」，已保存「草稿未签署；保存不会签方」，已签署「已医生签署（本接诊）」。
- 「保存处方草稿」只 `PUT /prescription-draft`，不得 `POST /prescription-sign`。加载已签署草稿也不会再 POST 签方。
- 显式「签署正式处方」才 `POST /prescription-sign`，幂等键匹配 `/^rx-sign:/`。
- 云上首次保存因 Postgres `CASE` 参数类型推断失败（`$9` text vs character、`$10` text vs varchar）。仓储改为在应用层计算 `original_ai_snapshot_hash` 后再插入。只重建 Integration，未重建 Dex/Medplum。
- 定向/全量：Doctor Web 9 files / 64 tests PASS；Doctor Web `tsc --noEmit` PASS。
- 预览前端：`/opt/clinic-preview/current` → `cloud-test-aci0174`（资源 `index-Dc4r_3UW.js`）。保留 `cloud-test-aci0173`、`cloud-test-aci0172` 与 `cloud-test-c1d6dd5`。未改 `clinic.boonai.cn`。
- 浏览器新 Quick Visit Encounter `68ca3439-e8ef-440a-8072-5dfe1cd8f3d4`：PARACETAMOL 500 mg 保存草稿后任务行为「草稿未签署；保存不会签方」；安全检查因过敏未建立弃答；填写「已知晓检查未完成」后显式签署，徽章「已签署正式处方」，任务行「已医生签署（本接诊）」。空过敏/病史仍是未建立已确认记录。密钥未入库。

## 未证明

- 独立复核（所有者要求与 ACI-0169 至 ACI-0173 一并延后统一复核）
- 诊断确认工作台
- 收费/发药任务行接线
- push origin / `clinic.boonai.cn` DNS

## 不是

- 不是把保存当作正式签方
- 不是把空过敏写成无过敏
- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
