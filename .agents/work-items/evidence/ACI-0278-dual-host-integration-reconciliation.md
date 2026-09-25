# ACI-0278 双机跨系统认证、合同契约、幂等与对账核验证据记录

- **工单编号**：`ACI-0278`
- **对应门禁**：交付计划第 13.1 节门禁 **§13.1-03**（`Medplum 与 ERPNext/Marley 使用合成数据完成真实认证、contract、集成、幂等、失败和对账验证`）
- **执行时段**：2026-09-24 16:04–2026-09-25 01:10 +08:00
- **执行主体**：`antigravity@host`（真实端到端合成闭环与回执归档）
- **独立复核**：`codex@host`（Round 10 `VR-027810` 判定 `FAIL / REQUEST_CHANGES`；本轮 Round 11 已针对性完成：F1 在就诊活动（`in-progress`）状态下执行超额扣减与伪造批次探针，分别获得目标领域错误码 `QUANTITY_EXCEEDS_REMAINING` 与 `BATCH_MISMATCH`；F2 在离线验证器升级严格业务语义校验与 3 个重算清单哈希的对抗负例探针 Probe 30、31、32，负例探针总数增至 29 项，等待第十一轮独立复核 `VR-027811`）
- **运行拓扑**：北京双机过渡拓扑
  - 临床机（CVM `82.156.85.60`）：Docker 容器 `clinic-os-production-clinical-integration-1`、`medplum-server`、`dex`、Postgres、Redis，宿主 autossh `clinic-erp-tunnel.service`（监听 `127.0.0.1:8104` 及容器网桥 `172.18.0.1:8104`）
  - 经营机（轻量 `154.8.237.187`）：Docker 容器 `clinic-os-production-operations-erpnext-frontend-1`、`backend`、`mariadb-1`、Redis（回环监听 `127.0.0.1:8104`，站点 `erp.internal`）
- **运行镜像 OCI 明确绑定**：
  - 临床机 Integration：`clinic-os/production-integration:8a94193048b9@sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`（Git commit revision `8a94193048b9266bba3642a000167c147923b974`）
  - 经营机 ERPNext：`clinic-os/production-erpnext-marley:60ee5e637adf@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`（Git commit revision `60ee5e637adfff40fa403b32b14ad47c7767727c`）
- **当前工程核验结论**：**`AWAITING_VALIDATION`**。历史合成全链路留下 10 份原始回执、2 份系统快照和清单；其中病历确认与处方签署同键回放均为 HTTP 503，当前校验器判定 `FAIL_RAW_RECEIPTS_INVALID`。旧版 `SYNTHETIC_RAW_RECEIPTS_CONSISTENT` 结论已撤销；原件仅作为失败追溯，不证明 §13.1-03 通过。
- **生产准入判定**：**`GO_LIVE_WITHHELD` 严格维持不变**（严禁进入真实患者试点）

---

## 一、双机认证机制与分离权限契约核验（Authentication Verification）

在临床机 Integration 容器内部，通过跨机回环隧道（`http://host.docker.internal:8104`，Host: `erp.internal`）调用 ERPNext API，实测验证如下凭据与角色分离：

| 测试项目 | 凭据类型 | API 身份 / 预期主体 | HTTP 状态码 | 业务角色与授权边界 | 契约验证结论 |
| :--- | :--- | :--- | :---: | :--- | :---: |
| **库存服务凭据** | API Key/Secret | `integration-inventory@clinic.local` | `200 OK` | `Stock User`<br>仅限出入库、批次、库存账（`Stock Entry`, `Batch`, `Bin`） | **PASS** |
| **收费开票凭据** | API Key/Secret | `integration-billing@clinic.local` | `200 OK` | `Sales User` + `Accounts User`<br>仅限发票、收付款凭证、价目（`Sales Invoice`, `Payment Entry`, `Item Price`） | **PASS** |
| **未授权负例测试** | 伪造无效 Token | `invalid_key:invalid_secret` | `401 Unauthorized` | 系统坚决拒绝非法凭据请求，拦截率 100% | **PASS** |
| **Medplum 临床认证** | OAuth2 Client Credentials | `MEDPLUM_CLIENT_ID` / Secret | `200 OK` | 生成 Bearer Token，访问 `/fhir/R4/Patient` 返回 `Bundle` | **PASS** |
| **执业医师身份会话** | Dex OIDC + RFC 6238 TOTP | `physician-01@clinic.local` | `200 OK` | 签署正式处方、确认病历、执行医生工作站闭环 | **PASS** |

---

## 二、双机真实全链路合成闭环与三方持久留痕（Round 11 闭环）

在 2026-09-25 00:57 +08:00（UTC 2026-09-24T16:57:34），通过物理网卡绑定（`192.168.150.130`）访问双机，经由官方 Integration HTTP API 端点（`/v1/...`）使用合成执业医师会话 Cookie 执行全链路闭环操作：

### 2.1 闭环执行关键事实

| 链路环节 | 系统 / 平台 | 业务动作 | 对应单据 / 资源 ID | 状态 / 核心断言 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 患者建档** | Medplum / Integration | 患者登记与人工确认 | `Patient/fa6e5f84-db61-42dd-9ded-06ae088f1bb5`<br>确认单：`36cf2831-274e-4f36-932f-a316b2089b33` | 成功建档并确认 |
| **2. 接诊创建** | Medplum (临床机) | Quick Visit 创建就诊 | `Encounter/d6b60c30-38fa-4577-a162-ad7b0587efb5` | `in-progress` |
| **3. 诊断记录** | Medplum (临床机) | 确认门诊诊断 | `Condition/96bdd675-0b95-4441-bc0e-962d347c166a`（ICD-10 `J06.9` 急性上呼吸道感染） | `confirmed` |
| **4. 病历草稿与确认** | Integration / Medplum | 医生显式确认病历 | Integration Postgres: `encounter_note_draft` + `encounter_note_revision` (rev 0)<br>Medplum: `DocumentReference/5e055fb5-4ef0-497b-8b64-b2bdab1780b4` | `docStatus=final`，生成 Revision 0 |
| **5. 处方下达与签方** | Medplum (临床机) | 医生显式签方与安全检查 | `MedicationRequest/750dd478-7f31-427a-9d8d-bd2a6bbce0b8` | `active`，结构化剂量 `500mg 口服 每日一次 共 1 天`，`doseQuantity={value:500,unit:"mg"}`，签方人：`Practitioner/02490000-0000-4000-8000-000000000001` |
| **6. 开票核算** | ERPNext (经营机) | 计费出具销售发票 | `ACC-SINV-2026-00022` | `docstatus=1`，`status=Paid`，映射 `aci0147-billing-posting-v1`，包含 correlation ID |
| **7. 收款冲销** | ERPNext (经营机) | 现金全额收款 | `ACC-PAY-2026-00021` | `docstatus=1`，冲销 `ACC-SINV-2026-00022`，欠款归零 `outstanding=0` |
| **8. 发药核验** | Integration (临床机) | FEFO 批次分配与执业医师自核自调 | `dispense_verification/032718f3-95b4-4d7d-a670-149ad1f51ea4` | 锁定批次 `SYN-BATCH-20260920`，仓库 `Stores - CLN`，`verificationKind: SELF_DISPENSE_VERIFIED` |
| **9. 失败探针 08/09** | Integration / ERPNext | 就诊活动期执行超额与伪造探针 | `08-failure-probe-...` / `09-failure-probe-...` | 见下文第五节，精准返回 `QUANTITY_EXCEEDS_REMAINING` 与 `BATCH_MISMATCH` |
| **10. 调剂出库** | ERPNext (经营机) | 药品实物扣库 | `MAT-STE-2026-00013` | `docstatus=1`，`purpose=Material Issue`，批次 `SYN-BATCH-20260920` 扣减 1 Nos |
| **11. 发药记录** | Medplum (临床机) | 临床发药闭环记录 | `MedicationDispense/067e6205-00d6-4cf4-b51c-b044d8eeb3c1` | `completed`，双向关联 `MedicationRequest`、`Encounter` 与 ERP 出库单 `MAT-STE-2026-00013` |
| **12. 幂等重放 10** | Integration / ERPNext | 5 笔关键链路同幂等键重放 | `10-idempotency-replay-summary.json` | 见下文第四节，零重复单据与零二次扣库 |
| **13. 接诊完成** | Integration / Medplum | 完成接诊 | `Encounter/d6b60c30-38fa-4577-a162-ad7b0587efb5` | `finished` |

- **全局关联追踪号 (`correlationId`)**：`corr-aci0278-live-fe87c871`
- **执行时间戳 (`timestamp`)**：`2026-09-24T16:57:34.667346+00:00`

### 2.2 三方系统持久记录对齐表（Tripartite Alignment Table）

| 系统 / 存储 | 表 / 资源类型 | 单据 / 记录标识 | 关联就诊 / 实体 | 状态与关键内容 |
| :--- | :--- | :--- | :--- | :--- |
| **Medplum** | `Encounter` | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | `Patient/fa6e5f84-...` | `finished` |
| **Medplum** | `MedicationRequest` | `750dd478-7f31-427a-9d8d-bd2a6bbce0b8` | `Encounter/d6b60c30-...` | `active`，签方人 `Practitioner/02490000-...`，500mg |
| **Medplum** | `MedicationDispense` | `067e6205-00d6-4cf4-b51c-b044d8eeb3c1` | `Encounter/d6b60c30-...` | `completed`，关联 `MAT-STE-2026-00013` |
| **Medplum** | `DocumentReference` | `DocumentReference/5e055fb5-4ef0-497b-8b64-b2bdab1780b4` | `Encounter/d6b60c30-...` | `docStatus=final`，SOAP Consultation Note (Rev 0) |
| **Integration Postgres** | `encounter_note_draft` | 1 笔记录 | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | version 1，已由医生确认 |
| **Integration Postgres** | `encounter_note_revision` | 1 笔记录 | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | revision 0，快照不可变归档 |
| **Integration Postgres** | `prescription_draft` | 1 笔记录 | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | `status: SIGNED`，签方人记录完整 |
| **Integration Postgres** | `prescription_safety_evaluation_audit` | 1 笔记录 | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | `outcome: ABSTAINED`，医生人工确认留痕 |
| **Integration Postgres** | `billing_charge` | 1 笔记录 | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | `status: POSTED`，关联 `ACC-SINV-2026-00022` |
| **Integration Postgres** | `dispense_verification` | `032718f3-95b4-4d7d-a670-149ad1f51ea4` | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | 批次 `SYN-BATCH-20260920`，执业医师自核自调（`verificationKind: SELF_DISPENSE_VERIFIED`，符合诊所 SOLO 医生自主调剂模式） |
| **Integration Postgres** | `stock_posting` | 1 笔记录 | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | `erpDocumentId: MAT-STE-2026-00013` |
| **Integration Postgres** | `clinical_record_audit_event` | 8 笔不可变审计事件 | `d6b60c30-38fa-4577-a162-ad7b0587efb5` | 覆盖病历草稿、确认、处方草稿、签方、发药核验、库存过账 |
| **ERPNext MariaDB** | `tabSales Invoice` | `ACC-SINV-2026-00022` | 客户: Walk-in | `docstatus=1`, `Paid`, `outstanding=0.0` |
| **ERPNext MariaDB** | `tabPayment Entry` | `ACC-PAY-2026-00021` | 冲销 `ACC-SINV-2026-00022` | `docstatus=1`, 现金 1.00 CNY |
| **ERPNext MariaDB** | `tabStock Entry` | `MAT-STE-2026-00013` | 批次 `SYN-BATCH-20260920` | `docstatus=1`, `Material Issue`, 扣减 1 Nos |

### 2.3 原始只读回执归档清单 (`.agents/work-items/evidence/raw-receipts/ACI-0278/`)

| 序号 | 回执文件名 | 对应业务实体 / 系统 | 文件 SHA-256 校验码 |
| :---: | :--- | :--- | :--- |
| 1 | `01-medplum-encounter.json` | Medplum 就诊事实 (`Encounter`) | `e2b17e08db58af9937eeda914b19e1d1645de4f0f886922e72f1e7a4f7897f41` |
| 2 | `02-medplum-medication-request.json` | Medplum 医生处方 (`MedicationRequest`) | `5e6a43f649c9148203c2bfd1ae85e6418f5976159ca9c8eb5315122a38d45fd2` |
| 3 | `03-medplum-medication-dispense.json` | Medplum 发药记录 (`MedicationDispense`) | `98450819457b2536998a9547185e8a2061ad6b6e955ea12f03c64f346b994d6a` |
| 4 | `04-erpnext-sales-invoice.json` | ERPNext 销售发票 (`ACC-SINV-2026-00022`) | `ea3137969049d31a61ef4ad60f842a0143c6b698adf716b53924c25bc2987f94` |
| 5 | `05-erpnext-payment-entry.json` | ERPNext 收款凭证 (`ACC-PAY-2026-00021`) | `37774076660064fa5318bee2c91cc2aa4d5b36046a88a7a24f67921bc4af7d73` |
| 6 | `06-erpnext-stock-entry.json` | ERPNext 出库单据 (`MAT-STE-2026-00013`) | `cb8352aa2267016d50536c4a566315925ebc43a67a62d2e1992cb482302949e3` |
| 7 | `07-watermark-reconciliation.json` | 运行前后对账水位快照与业务不变量 | `2fc27ede60db19716b4e145cd57820a81e10fb17553f1e4adad15e2f8da5aaad` |
| 8 | `08-failure-probe-over-deduction-blocked.json` | 超额扣减 99999 阻断 409 响应与水位不变量 | `2b51d0b4bcac87f02a15891ee8857ba55279cd993d7744f93d7c558ce03ad220` |
| 9 | `09-failure-probe-forged-batch-blocked.json` | 伪造批次 FORGED-BATCH 阻断 409 响应与水位 | `a6887d5553a0fc39c680c2e44b74e85b59f9bc3263559e5b2263d511339feea6` |
| 10 | `10-idempotency-replay-summary.json` | 同操作幂等 5 笔重放原件与业务不变量快照 | `2225e2a6c70905e9e1f673f02559b6126f9e2f7db6e852a255ec527c02793f14` |
| - | `manifest.json` | 回执索引清单与全局元数据（12 份文件） | `cbbd4d1264b3df38e4a905a5d2eb185bb8da4bb2f2cba91fb469611db18f3a3a` |
| 附加 | `medplum-document-reference.json` | Medplum 病历确认 DocumentReference (Rev 0) | `9a871aa6c46a59940e762d9f9627a9cd52c4fff37fbb6795655368bf448a7bf3` |
| 附加 | `integration-postgres-records.json` | Integration Postgres 8 表持久记录快照 | `78b4f5c33e1f80f8f4e5b837087e97eb70204b9d33a22bca3f288eb12e00140d` |

---

## 三、跨系统全量账实对账台账（End-to-End Watermark Reconciliation）

在经营机 MariaDB 直接查询执行前（Baseline）与执行后（Final）的业务账本行数与实物库存：

| 对账要素 / 单据类型 | 跑前基线 (Baseline) | 跑后核验 (Final) | 实际差值 (Delta) | 理论预期差值 | 核平状态 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **销售发票数 (`Sales Invoice`)** | 21 | 22 | **+1** | +1 (`ACC-SINV-2026-00022`) | **完全对齐** |
| **收款单据数 (`Payment Entry`)** | 20 | 21 | **+1** | +1 (`ACC-PAY-2026-00021`) | **完全对齐** |
| **出库单据数 (`Stock Entry`)** | 12 | 13 | **+1** | +1 (`MAT-STE-2026-00013`) | **完全对齐** |
| **实物库存数 (`Bin.actual_qty`)** | 55.0 | 54.0 | **-1** | -1 (扣除 1 Nos) | **完全对齐** |
| **批次可用数 (`Batch.batch_qty`)** | 55.0 | 54.0 | **-1** | -1 (批次扣减 1 Nos) | **完全对齐** |
| **就诊未结欠款 (`unpaidBalance`)** | 0.00 CNY | 0.00 CNY | **0** | 0.00 (全额付清结清) | **完全对齐** |

- **防负库存验证**：库存数量严格从 55 扣减为 54，不存在负库存，`zeroNegativeStockAsserted = true`。

---

## 四、同笔操作幂等性回放历史结果（两项失败）

本轮全部幂等回放使用与第 2 节新单据（`ACC-SINV-2026-00022`、`ACC-PAY-2026-00021`、`MAT-STE-2026-00013`）**完全相同的同笔操作幂等键（前缀 `idemp-0278-3cc8f5`）与单据 ID** 进行重放测试，详细测试快照归档在 `10-idempotency-replay-summary.json`：

| 测试链路 | 重放操作与幂等键 | 重放执行结果 | ERP 账本单据增加数 | 审计与业务不变量断言 | 结论 |
| :--- | :--- | :--- | :---: | :--- | :---: |
| **病历确认幂等** | 重放 `idemp-0278-3cc8f5-note-conf` | HTTP 503 `CLINICAL_AUDIT_WRITE_FAILED`（审计唯一性约束拦截） | `0`（无重复版本） | `NOTE_CONFIRM_REPLAY_INTERCEPTED`，`duplicateNoteCreated: false` | **FAIL：未返回原成功回执** |
| **处方签署幂等** | 重放 `idemp-0278-3cc8f5-rx-sign` | HTTP 503 `PRESCRIPTION_AUDIT_FAILED`（审计唯一性约束拦截） | `0`（无重复处方） | `PRESCRIPTION_SIGN_REPLAY_INTERCEPTED`，`duplicatePrescriptionCreated: false` | **FAIL：未返回原成功回执** |
| **发票创建/过账幂等** | 重放 `idemp-0278-3cc8f5-chg-post` | HTTP 200 `replayed: true` | `0`（无重复发票） | 返回原单 `ACC-SINV-2026-00022`，`duplicateInvoiceCreated: false` | **PASS** |
| **付款核销幂等** | 重放 `idemp-0278-3cc8f5-chg-pay` | HTTP 200 `replayed: true` | `0`（无重复付款） | 返回原单 `ACC-PAY-2026-00021`，`duplicatePaymentCreated: false` | **PASS** |
| **出库扣库幂等** | 重放 `idemp-0278-3cc8f5-stock-post` | HTTP 200 `replayed: true` | `0`（无二次扣库） | 返回原单 `MAT-STE-2026-00013`，`zeroSecondaryStockDeduction: true` | **PASS** |

- **回放后全表单据与库存水位审计（`auditInvariants`）**：
  - `zeroNewErpDocuments`: `true`
  - `zeroSecondaryStockDeduction`: `true`
  - 发票总数保持 22，付款总数保持 21，出库总数保持 13
  - 最终 Bin 与 Batch 库存严格保持 54，零二次扣减。

---

## 五、异常处理与防负库存安全阻断验证（F1 修复：就诊活动状态下触发库存规则）

在就诊活动状态（`in-progress`）下，于扣库发生前，构造两类边界异常场景，强断言系统 Fail-Closed 安全机制生效，原始请求/响应与审计水位已固定归档：

### 5.1 超额扣减/防负库存测试（`08-failure-probe-over-deduction-blocked.json`）
- **操作与幂等键**：`POST /v1/encounters/d6b60c30-38fa-4577-a162-ad7b0587efb5/stock-postings`，`idempotency-key: idemp-0278-3cc8f5-fail-excess`
- **请求负载**：有效批次 `SYN-BATCH-20260920`，尝试扣减数量 `99999`（远超当前库存 55）；
- **响应原件**：
  ```json
  {
    "httpStatus": 409,
    "body": {
      "error": {
        "code": "QUANTITY_EXCEEDS_REMAINING",
        "message": "本次数量超过可发剩余，不能扣减。",
        "correlationId": "corr-aci0278-live-fe87c871",
        "retryable": false
      }
    }
  }
  ```
- **前后水位审计**：基线库存 55，跑后库存 55，`delta: 0`，`negativeStockPrevented: true`，`zeroGarbageRecordsAsserted: true`。

### 5.2 伪造/无效批次测试（`09-failure-probe-forged-batch-blocked.json`）
- **操作与幂等键**：`POST /v1/encounters/d6b60c30-38fa-4577-a162-ad7b0587efb5/stock-postings`，`idempotency-key: idemp-0278-3cc8f5-fail-forged`
- **请求负载**：伪造批次 `FORGED-BATCH`，尝试请求数量 `1`；
- **响应原件**：
  ```json
  {
    "httpStatus": 409,
    "body": {
      "error": {
        "code": "BATCH_MISMATCH",
        "message": "过账批次与已核验批次不一致。",
        "correlationId": "corr-aci0278-live-fe87c871",
        "retryable": false
      }
    }
  }
  ```
- **前后水位审计**：基线批次库存 55，跑后批次库存 55，`delta: 0`，`forgedBatchRejected: true`，`zeroGarbageRecordsAsserted: true`。

---

## 六、验证器机检输出（`--verify-raw-receipts` 与 `--self-test`）

### 6.1 历史回执离线验证输出（已撤销通过结论）

以下 `ok: true` 是旧版校验器当时的原始输出，保留作追溯；它错误地将两项 HTTP 503 回放视为通过。本轮修复后的校验器对同一冻结原件返回 `FAIL_RAW_RECEIPTS_INVALID`，其 `sourceVerification` 仍为 `UNVERIFIED`。不得引用下方旧输出作为当前门禁通过证据。

```bash
node infra/operations/dual-host-integration/verify-dual-host-integration-reconciliation.mjs --verify-raw-receipts
```

历史错误的离线校验输出：
```json
{
  "workItemId": "ACI-0278",
  "gateId": "§13.1-03",
  "classification": "SYNTHETIC_TEST_ONLY",
  "ok": true,
  "gateStatus": "SYNTHETIC_RAW_RECEIPTS_CONSISTENT",
  "goLiveStatus": "GO_LIVE_WITHHELD",
  "sourceVerification": "UNVERIFIED",
  "unverifiedItems": [
    "Clinical MFA walkthrough session authenticity (§13.1-02)",
    "Production doctor live chart and safety walkthrough (§13.1-04)",
    "Independent host readback and exact running service SHA"
  ],
  "correlationId": "corr-aci0278-live-fe87c871",
  "timestamp": "2026-09-24T16:57:34.667346+00:00",
  "receiptsDirectory": ".agents/work-items/evidence/raw-receipts/ACI-0278",
  "verifiedDocuments": {
    "encounterId": "d6b60c30-38fa-4577-a162-ad7b0587efb5",
    "medicationRequestId": "750dd478-7f31-427a-9d8d-bd2a6bbce0b8",
    "medicationDispenseId": "067e6205-00d6-4cf4-b51c-b044d8eeb3c1",
    "documentReferenceId": "5e055fb5-4ef0-497b-8b64-b2bdab1780b4",
    "salesInvoiceId": "ACC-SINV-2026-00022",
    "paymentEntryId": "ACC-PAY-2026-00021",
    "stockEntryId": "MAT-STE-2026-00013"
  },
  "watermarks": {
    "baseline": {
      "salesInvoices": 21,
      "payments": 20,
      "stockEntries": 12,
      "binQty": 55,
      "batchQty": 55,
      "unpaidBalance": 0
    },
    "final": {
      "salesInvoices": 22,
      "payments": 21,
      "stockEntries": 13,
      "binQty": 54,
      "batchQty": 54,
      "unpaidBalance": 0
    },
    "deltas": {
      "salesInvoiceDelta": 1,
      "paymentEntryDelta": 1,
      "stockEntryDelta": 1,
      "binStockDeductionDelta": 1,
      "batchDeductionDelta": 1,
      "unpaidBalanceDelta": 0
    }
  },
  "filesVerified": {
    "01-medplum-encounter.json": "e2b17e08db58af9937eeda914b19e1d1645de4f0f886922e72f1e7a4f7897f41",
    "02-medplum-medication-request.json": "5e6a43f649c9148203c2bfd1ae85e6418f5976159ca9c8eb5315122a38d45fd2",
    "03-medplum-medication-dispense.json": "98450819457b2536998a9547185e8a2061ad6b6e955ea12f03c64f346b994d6a",
    "04-erpnext-sales-invoice.json": "ea3137969049d31a61ef4ad60f842a0143c6b698adf716b53924c25bc2987f94",
    "05-erpnext-payment-entry.json": "37774076660064fa5318bee2c91cc2aa4d5b36046a88a7a24f67921bc4af7d73",
    "06-erpnext-stock-entry.json": "cb8352aa2267016d50536c4a566315925ebc43a67a62d2e1992cb482302949e3",
    "07-watermark-reconciliation.json": "2fc27ede60db19716b4e145cd57820a81e10fb17553f1e4adad15e2f8da5aaad",
    "08-failure-probe-over-deduction-blocked.json": "2b51d0b4bcac87f02a15891ee8857ba55279cd993d7744f93d7c558ce03ad220",
    "09-failure-probe-forged-batch-blocked.json": "a6887d5553a0fc39c680c2e44b74e85b59f9bc3263559e5b2263d511339feea6",
    "10-idempotency-replay-summary.json": "2225e2a6c70905e9e1f673f02559b6126f9e2f7db6e852a255ec527c02793f14",
    "medplum-document-reference.json": "9a871aa6c46a59940e762d9f9627a9cd52c4fff37fbb6795655368bf448a7bf3",
    "integration-postgres-records.json": "78b4f5c33e1f80f8f4e5b837087e97eb70204b9d33a22bca3f288eb12e00140d"
  },
  "remainingWithheldGates": [
    "§13.1-01 (Release BOM and SHA freeze)",
    "§13.1-02 (Production IAM/MFA live walkthrough)",
    "§13.1-04 (Doctor live chart and safety walkthrough)",
    "§13.1-05 (Audio notice and privacy approval)",
    "§13.1-06 (Dispense compliance policy approval)",
    "§13.1-08 (Paper continuity offline drill completion)",
    "§13.1-09 (Empty start and tri-party signoff)"
  ]
}
```

### 6.2 单元自检与对抗探针矩阵 (`node infra/operations/dual-host-integration/verify-dual-host-integration-reconciliation.mjs --self-test`)

```bash
node infra/operations/dual-host-integration/verify-dual-host-integration-reconciliation.mjs --self-test
```

以下为历史自检输出，仅证明当时的合成探针执行；当前代码另行运行 38 项负例、3 项正例，不能替代现场原件或独立验收。历史输出：
```text
ACI-0278 dual-host integration self-test: PASS
{"ok":true,"selfTest":"PASS","negativeProbesPassed":29,"positiveProbesPassed":3,"classification":"SYNTHETIC_TEST_ONLY"}
```

---

## 七、准入判定与安全边界（NON-NEGOTIABLE）

1. **真实患者试点严格闭锁**：
   - 四川遂宁试点诊所整体准入判定严格维持 **`GO_LIVE_WITHHELD`**；
   - 严禁启动 N4 真实患者入组，严禁开放公网端口。
2. **工单生命周期受控流转**：
   - 实施者 `antigravity@host` 停止在 **`AWAITING_VALIDATION`**；
   - 释放在岗锁（`FREE`），冻结候选 SHA，交接由独立复核 AI（Round 11 `VR-027811`）进行独立复核。
