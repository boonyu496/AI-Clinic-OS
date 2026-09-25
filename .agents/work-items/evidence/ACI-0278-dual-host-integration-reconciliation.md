# ACI-0278 双机跨系统认证、合同契约、幂等与对账核验证据记录

- **工单编号**：`ACI-0278`
- **对应门禁**：交付计划第 13.1 节门禁 **§13.1-03**（`Medplum 与 ERPNext/Marley 使用合成数据完成真实认证、contract、集成、幂等、失败和对账验证`）
- **执行时段**：2026-09-25 11:16–11:35 +08:00（UTC 2026-09-25T03:16:00–03:35:00）
- **执行主体**：`antigravity@host`（经用户授权连接北京测试双机，完成候选 `952600ae2a6ac7d1f468ca2aef07ec81a1faba47` 代码构建、数据库迁移 `0062` 与 `0063` 应用、容器重启验证、Round 13 真实端到端合成闭环执行与 5/5 同键幂等回放回执采集）
- **独立复核**：`VR-027814` 已判定 `FAIL / REQUEST_CHANGES`（镜像来源误标、changed_paths 不符）；本回执仅修正运行身份和治理声明，新候选仍待非实施者独立复核，不提升 §13.1-03。
- **运行拓扑**：北京双机过渡拓扑
  - 临床机（CVM `82.156.85.60`）：Docker 容器 `clinic-os-production-clinical-integration-1`、`medplum-server`、`dex`、Postgres、Redis，宿主 autossh `clinic-erp-tunnel.service`（监听 `127.0.0.1:8104` 及容器网桥 `172.18.0.1:8104`）
  - 经营机（轻量 `154.8.237.187`）：Docker 容器 `clinic-os-production-operations-erpnext-frontend-1`、`backend`、`mariadb-1`、Redis（回环监听 `127.0.0.1:8104`，站点 `erp.internal`）
- **运行镜像 OCI 明确绑定**：
  - 临床机 Integration 基础镜像：`clinic-os/production-integration:8a94193048b9@sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`，镜像 Git revision `8a94193048b9266bba3642a000167c147923b974`（ACI-0267）。进程于 `2026-09-25T03:19:32.676260491Z` 启动，运行中的 `/app/dist` 为容器可写层覆盖，非该基础镜像内的构建产物；实施者报告的部署源码提交为 `952600ae2a6ac7d1f468ca2aef07ec81a1faba47`，其完整构建来源仍 `UNVERIFIED`。四个已回读编译文件 SHA-256 见 `manifest.json`，不能把基础镜像摘要用作本轮运行代码的来源证明。
  - 经营机 ERPNext：`clinic-os/production-erpnext-marley:60ee5e637adf@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`（Git commit revision `60ee5e637adfff40fa403b32b14ad47c7767727c`）
- **当前工程核验结论**：**`AWAITING_VALIDATION`**。Round 13 现场采集 12 份原始回执与清单，离线验证器对当前回执判定 `SYNTHETIC_RAW_RECEIPTS_CONSISTENT`，自检 39 项负例与 3 项正例全通；5 笔同键回放均为 HTTP 200 `replayed: true`。历史失败回执分别冻结在 `ACI-0278-historical-run01`（剂量模糊与欠款字段缺失）与 `ACI-0278-historical-run02`（Round 11 历史 503 回放），验证器断言历史原件必须失败关闭。
- **生产准入判定**：**`GO_LIVE_WITHHELD` 严格维持不变**（严禁进入真实患者试点，§13.1-03 维持 `UNVERIFIED_REAL_INTEGRATION / WITHHELD` 直至独立复核与项目负责人批准）。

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

## 二、双机真实全链路合成闭环与三方持久留痕（Round 13 闭环）

在 2026-09-25 11:32:24 +08:00（UTC 2026-09-25T03:32:24.162272+00:00），通过物理网卡绑定（`192.168.150.130`）访问双机，经由官方 Integration HTTP API 端点（`/v1/...`）使用合成执业医师会话 Cookie 执行全链路闭环操作：

### 2.1 闭环执行关键事实

| 链路环节 | 系统 / 平台 | 业务动作 | 对应单据 / 资源 ID | 状态 / 核心断言 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 患者建档** | Medplum / Integration | 患者登记与人工确认 | `Patient/fa6e5f84-db61-42dd-9ded-06ae088f1bb5`<br>确认单：`749969ca-18ee-449e-8ff4-bf9fdb56e792` | 成功建档并生成确认凭证 |
| **2. 接诊创建** | Medplum (临床机) | Quick Visit 创建就诊 | `Encounter/1de64cec-2e5e-463b-9397-2680a3e55ec8` | `in-progress` |
| **3. 诊断记录** | Medplum (临床机) | 确认门诊诊断 | `Condition/c36a43e4-a10c-4aa7-9fa4-70494fb21df6`（ICD-10 `J06.9` 急性上呼吸道感染） | `confirmed` |
| **4. 病历草稿与确认** | Integration / Medplum | 医生显式确认病历 | Integration Postgres: `encounter_note_draft` (`26a8d79a...`) + `encounter_note_revision` (rev 0, `7e59bbf6...`)<br>Medplum: `DocumentReference/d0add09d-20aa-4705-a36e-ec1922708050` | `docStatus=final`，生成 Revision 0 |
| **5. 处方下达与签方** | Medplum (临床机) | 医生显式签方与安全检查 | `MedicationRequest/6096ad30-2325-4643-9946-0c48d1b891bd` | `active`，结构化剂量 `500mg 口服 每日一次 共 1 天`，`doseQuantity={value:500,unit:"mg"}`，签方人：`Practitioner/02490000-0000-4000-8000-000000000001` |
| **6. 开票核算** | ERPNext (经营机) | 计费出具销售发票 | `ACC-SINV-2026-00026` | `docstatus=1`，`status=Paid`，映射 `aci0147-billing-posting-v1`，包含 correlation ID |
| **7. 收款冲销** | ERPNext (经营机) | 现金全额收款 | `ACC-PAY-2026-00023` | `docstatus=1`，冲销 `ACC-SINV-2026-00026`，欠款归零 `outstanding=0` |
| **8. 发药核验** | Integration (临床机) | FEFO 批次分配与执业医师自核自调 | `dispense_verification/e1f87968-3d1d-4074-be4d-a2f0739c91b5` | 锁定批次 `SYN-BATCH-20260920`，仓库 `Stores - CLN`，`verificationKind: SELF_DISPENSE_VERIFIED` |
| **9. 失败探针 08/09** | Integration / ERPNext | 就诊活动期执行超额与伪造探针 | `08-failure-probe-...` / `09-failure-probe-...` | 见下文第五节，精准返回 `QUANTITY_EXCEEDS_REMAINING` 与 `BATCH_MISMATCH`，库存 delta 严格为 0 |
| **10. 调剂出库** | ERPNext (经营机) | 药品实物扣库 | `MAT-STE-2026-00015` | `docstatus=1`，`purpose=Material Issue`，批次 `SYN-BATCH-20260920` 扣减 1 Nos |
| **11. 发药记录** | Medplum (临床机) | 临床发药闭环记录 | `MedicationDispense/f1f81f7a-bc30-4130-9c69-c9e3097ca24d` | `completed`，双向关联 `MedicationRequest`、`Encounter` 与 ERP 出库单 `MAT-STE-2026-00015` |
| **12. 幂等重放 10** | Integration / ERPNext | 就诊活动状态下执行 5 笔同键回放 | `10-idempotency-replay-summary.json` | 见下文第四节，**5/5 全部返回 HTTP 200 `replayed: true`**，包含独立前后读回，零重复单据与零二次扣库 |
| **13. 接诊完成** | Integration / Medplum | 完成接诊 | `Encounter/1de64cec-2e5e-463b-9397-2680a3e55ec8` | `finished` |

- **全局关联追踪号 (`correlationId`)**：`corr-aci0278-live-9876494a`
- **执行时间戳 (`timestamp`)**：`2026-09-25T03:32:24.162272+00:00`

### 2.2 三方系统持久记录对齐表（Tripartite Alignment Table）

| 系统 / 存储 | 表 / 资源类型 | 单据 / 记录标识 | 关联就诊 / 实体 | 状态与关键内容 |
| :--- | :--- | :--- | :--- | :--- |
| **Medplum** | `Encounter` | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | `Patient/fa6e5f84-...` | `finished` |
| **Medplum** | `MedicationRequest` | `6096ad30-2325-4643-9946-0c48d1b891bd` | `Encounter/1de64cec-...` | `active`，签方人 `Practitioner/02490000-...`，500mg 结构化剂量 |
| **Medplum** | `MedicationDispense` | `f1f81f7a-bc30-4130-9c69-c9e3097ca24d` | `Encounter/1de64cec-...` | `completed`，双向关联出库单 `MAT-STE-2026-00015` |
| **Medplum** | `DocumentReference` | `DocumentReference/d0add09d-20aa-4705-a36e-ec1922708050` | `Encounter/1de64cec-...` | `docStatus=final`，SOAP Consultation Note (Rev 0) |
| **Integration Postgres** | `encounter_note_draft` | `26a8d79a-d68f-4ba9-8f85-78e87747bb63` | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | version 1，已由医生显式确认 |
| **Integration Postgres** | `encounter_note_revision` | `7e59bbf6-b481-4fb9-a78b-d72b22bb8fa8` | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | revision 0，快照不可变归档 |
| **Integration Postgres** | `prescription_draft` | `ea8a3be0-6e4b-4ec6-8692-75d16c90538a` | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | `status: SIGNED`，签方意图预留与签方人记录完整 |
| **Integration Postgres** | `prescription_safety_evaluation_audit` | 1 笔记录 | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | `outcome: ABSTAINED`，医生人工确认留痕 |
| **Integration Postgres** | `billing_charge` | `b33b0001-2026-4000-8000-000000000001` | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | `status: POSTED`，关联 `ACC-SINV-2026-00026` |
| **Integration Postgres** | `dispense_verification` | `e1f87968-3d1d-4074-be4d-a2f0739c91b5` | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | 批次 `SYN-BATCH-20260920`，执业医师自核自调（`SELF_DISPENSE_VERIFIED`） |
| **Integration Postgres** | `stock_posting` | 1 笔记录 | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | `erpDocumentId: MAT-STE-2026-00015` |
| **Integration Postgres** | `clinical_record_audit_event` | 不可变审计事件链 | `1de64cec-2e5e-463b-9397-2680a3e55ec8` | 覆盖病历草稿、确认、处方草稿、签方、发药核验、库存过账，无矛盾终态 |
| **ERPNext MariaDB** | `tabSales Invoice` | `ACC-SINV-2026-00026` | 客户: Walk-in | `docstatus=1`, `Paid`, `outstanding=0.0` |
| **ERPNext MariaDB** | `tabPayment Entry` | `ACC-PAY-2026-00023` | 冲销 `ACC-SINV-2026-00026` | `docstatus=1`, 现金 1.00 CNY |
| **ERPNext MariaDB** | `tabStock Entry` | `MAT-STE-2026-00015` | 批次 `SYN-BATCH-20260920` | `docstatus=1`, `Material Issue`, 扣减 1 Nos |

### 2.3 原始只读回执归档清单 (`.agents/work-items/evidence/raw-receipts/ACI-0278/`)

| 序号 | 回执文件名 | 对应业务实体 / 系统 | 文件 SHA-256 校验码 |
| :---: | :--- | :--- | :--- |
| 1 | `01-medplum-encounter.json` | Medplum 就诊事实 (`Encounter/1de64cec...`) | `4210dd9927f2fff03d080d3957babb75ca0cbc43c9117365866a61183f82ccd4` |
| 2 | `02-medplum-medication-request.json` | Medplum 医生处方 (`MedicationRequest/6096ad30...`) | `4cdd85330e6b5e4b0574e13b4fc296b5b3d1db150e5a5f9423c1adb366a1e5c8` |
| 3 | `03-medplum-medication-dispense.json` | Medplum 发药记录 (`MedicationDispense/f1f81f7a...`) | `66089f4e4336850c33df27c8a383c4e066a13e9368607f5b5fb98492ef4d764f` |
| 4 | `04-erpnext-sales-invoice.json` | ERPNext 销售发票 (`ACC-SINV-2026-00026`) | `c75da3b37cae52766fbf6953d0c7e30b231b77943f08a6d15fc6e06b47e99e63` |
| 5 | `05-erpnext-payment-entry.json` | ERPNext 收款凭证 (`ACC-PAY-2026-00023`) | `f86dc8597c40dac0148296d6616656698bc0f1f0026dc82a0e040aec288a3e14` |
| 6 | `06-erpnext-stock-entry.json` | ERPNext 出库单据 (`MAT-STE-2026-00015`) | `a1bcb72ee5920a1c6c9b53c1bd37d7ca3b4eb778fc40b2e66a6cfe679b1d743b` |
| 7 | `07-watermark-reconciliation.json` | 运行前后对账水位快照与业务不变量 | `cf6bbc5598b97687dfcf14dcae84c8fef74abf8ae901f824f03c30b1658636ef` |
| 8 | `08-failure-probe-over-deduction-blocked.json` | 超额扣减 99999 阻断 409 响应与水位不变量 | `fd6238feee228d9dc2fcc7717c87d690e58e96f4778cef54bf230b66c4ce6955` |
| 9 | `09-failure-probe-forged-batch-blocked.json` | 伪造批次 FORGED-BATCH 阻断 409 响应与水位 | `48c15c07fab8e16f803e34a1e5759a652bc8e705ccd493e3a577abff490e5c1b` |
| 10 | `10-idempotency-replay-summary.json` | 同操作幂等 5 笔重放原件与业务不变量快照 | `efe09a6992d4cbafcf4f5cd36a93958d305e88d60ae2e6b7be8c55713c539661` |
| 附加 | `medplum-document-reference.json` | Medplum 病历确认 DocumentReference (Rev 0) | `008736037df80a68407da5ae3aabf20a7af3ba717b37daef88ab4ee65736b1a4` |
| 附加 | `integration-postgres-records.json` | Integration Postgres 8 表持久记录快照 | `68500638411e8cc01ccbe0a88d2fc0e1a9ec5cec02d35a43801cd81a305ca680` |
| - | `manifest.json` | 回执索引清单与全局元数据（12 份文件） | `7bac826ff35acba2b94600414974f8f64f1b1b456fff66e7f43482e33cda2ea7` |

---

## 三、跨系统全量账实对账台账（End-to-End Watermark Reconciliation）

在经营机 MariaDB 直接查询执行前（Baseline）与执行后（Final）的业务账本行数与实物库存：

| 对账要素 / 单据类型 | 跑前基线 (Baseline) | 跑后核验 (Final) | 实际差值 (Delta) | 理论预期差值 | 核平状态 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **销售发票数 (`Sales Invoice`)** | 25 | 26 | **+1** | +1 (`ACC-SINV-2026-00026`) | **完全对齐** |
| **收款单据数 (`Payment Entry`)** | 22 | 23 | **+1** | +1 (`ACC-PAY-2026-00023`) | **完全对齐** |
| **出库单据数 (`Stock Entry`)** | 14 | 15 | **+1** | +1 (`MAT-STE-2026-00015`) | **完全对齐** |
| **实物库存数 (`Bin.actual_qty`)** | 53.0 | 52.0 | **-1** | -1 (扣除 1 Nos) | **完全对齐** |
| **批次可用数 (`Batch.batch_qty`)** | 53.0 | 52.0 | **-1** | -1 (批次扣减 1 Nos) | **完全对齐** |
| **就诊未结欠款 (`unpaidBalance`)** | 0.00 CNY | 0.00 CNY | **0** | 0.00 (全额付清结清) | **完全对齐** |

- **防负库存验证**：库存数量严格从 53 扣减为 52，不存在负库存，`zeroNegativeStockAsserted = true`。

---

## 四、同笔操作幂等性回放执行结果（Round 13：5/5 全部成功）

本轮全部幂等回放使用与第 2 节新单据（`ACC-SINV-2026-00026`、`ACC-PAY-2026-00023`、`MAT-STE-2026-00015`）**完全相同的同笔操作幂等键（前缀 `idemp-0278-8314bc`）与单据 ID** 在就诊活动状态下进行重放测试，详细测试快照归档在 `10-idempotency-replay-summary.json`：

| 测试链路 | 重放操作与幂等键 | 重放执行结果 | ERP 账本单据增加数 | 审计与业务不变量断言 | 结论 |
| :--- | :--- | :--- | :---: | :--- | :---: |
| **病历确认幂等** | 重放 `idemp-0278-8314bc-note-conf` | HTTP 200 `replayed: true` | `0`（无重复版本） | 返回原病历草稿与原 Revision 0，`duplicateNoteCreated: false`，前后读回一致 | **PASS** |
| **处方签署幂等** | 重放 `idemp-0278-8314bc-rx-sign` | HTTP 200 `replayed: true` | `0`（无重复处方） | 返回原处方草稿与已签署状态，`duplicatePrescriptionCreated: false`，前后读回一致 | **PASS** |
| **发票创建/过账幂等** | 重放 `idemp-0278-8314bc-chg-post` | HTTP 200 `replayed: true` | `0`（无重复发票） | 返回原单 `ACC-SINV-2026-00026`，`duplicateInvoiceCreated: false`，前后读回一致 | **PASS** |
| **付款核销幂等** | 重放 `idemp-0278-8314bc-chg-pay` | HTTP 200 `replayed: true` | `0`（无重复付款） | 返回原单 `ACC-PAY-2026-00023`，`duplicatePaymentCreated: false`，前后读回一致 | **PASS** |
| **出库扣库幂等** | 重放 `idemp-0278-8314bc-stock-post` | HTTP 200 `replayed: true` | `0`（无二次扣库） | 返回原单 `MAT-STE-2026-00015`，`zeroSecondaryStockDeduction: true`，前后读回一致 | **PASS** |

- **回放后全表单据与库存水位审计（`auditInvariants`）**：
  - `zeroNewErpDocuments`: `true`
  - `zeroSecondaryStockDeduction`: `true`
  - 发票总数保持 26，付款总数保持 23，出库总数保持 15
  - 最终 Bin 与 Batch 库存严格保持 52，零二次扣减。

---

## 五、异常处理与防负库存安全阻断验证

在就诊活动状态（`in-progress`）下，于发药核验完成后、实物扣库发生前，构造两类边界异常场景，强断言系统 Fail-Closed 安全机制生效，原始请求/响应与审计水位已固定归档：

### 5.1 超额扣减/防负库存测试（`08-failure-probe-over-deduction-blocked.json`）
- **操作与幂等键**：`POST /v1/encounters/1de64cec-2e5e-463b-9397-2680a3e55ec8/stock-postings`，`idempotency-key: idemp-0278-8314bc-fail-excess`
- **请求负载**：有效批次 `SYN-BATCH-20260920`，尝试扣减数量 `99999`（远超当前库存 53）；
- **响应原件**：
  ```json
  {
    "httpStatus": 409,
    "body": {
      "error": {
        "code": "QUANTITY_EXCEEDS_REMAINING",
        "message": "本次数量超过可发剩余，不能扣减。",
        "correlationId": "corr-aci0278-live-9876494a",
        "retryable": false
      }
    }
  }
  ```
- **前后水位审计**：基线库存 53，跑后库存 53，`delta: 0`，`negativeStockPrevented: true`，`zeroGarbageRecordsAsserted: true`。

### 5.2 伪造/无效批次测试（`09-failure-probe-forged-batch-blocked.json`）
- **操作与幂等键**：`POST /v1/encounters/1de64cec-2e5e-463b-9397-2680a3e55ec8/stock-postings`，`idempotency-key: idemp-0278-8314bc-fail-forged`
- **请求负载**：伪造批次 `FORGED-BATCH`，尝试请求数量 `1`；
- **响应原件**：
  ```json
  {
    "httpStatus": 409,
    "body": {
      "error": {
        "code": "BATCH_MISMATCH",
        "message": "过账批次与已核验批次不一致。",
        "correlationId": "corr-aci0278-live-9876494a",
        "retryable": false
      }
    }
  }
  ```
- **前后水位审计**：基线批次库存 53，跑后批次库存 53，`delta: 0`，`forgedBatchRejected: true`，`zeroGarbageRecordsAsserted: true`。

---

## 六、验证器机检输出（`--verify-raw-receipts` 与 `--self-test`）

### 6.1 现场回执离线验证输出

```bash
node infra/operations/dual-host-integration/verify-dual-host-integration-reconciliation.mjs --verify-raw-receipts
```

输出原件：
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
  "correlationId": "corr-aci0278-live-9876494a",
  "timestamp": "2026-09-25T03:32:24.162272+00:00",
  "receiptsDirectory": ".agents/work-items/evidence/raw-receipts/ACI-0278",
  "verifiedDocuments": {
    "encounterId": "1de64cec-2e5e-463b-9397-2680a3e55ec8",
    "medicationRequestId": "6096ad30-2325-4643-9946-0c48d1b891bd",
    "medicationDispenseId": "f1f81f7a-bc30-4130-9c69-c9e3097ca24d",
    "documentReferenceId": "d0add09d-20aa-4705-a36e-ec1922708050",
    "salesInvoiceId": "ACC-SINV-2026-00026",
    "paymentEntryId": "ACC-PAY-2026-00023",
    "stockEntryId": "MAT-STE-2026-00015"
  },
  "watermarks": {
    "baseline": {
      "salesInvoices": 25,
      "payments": 22,
      "stockEntries": 14,
      "binQty": 53,
      "batchQty": 53,
      "unpaidBalance": 0
    },
    "final": {
      "salesInvoices": 26,
      "payments": 23,
      "stockEntries": 15,
      "binQty": 52,
      "batchQty": 52,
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
    "01-medplum-encounter.json": "4210dd9927f2fff03d080d3957babb75ca0cbc43c9117365866a61183f82ccd4",
    "02-medplum-medication-request.json": "4cdd85330e6b5e4b0574e13b4fc296b5b3d1db150e5a5f9423c1adb366a1e5c8",
    "03-medplum-medication-dispense.json": "66089f4e4336850c33df27c8a383c4e066a13e9368607f5b5fb98492ef4d764f",
    "04-erpnext-sales-invoice.json": "c75da3b37cae52766fbf6953d0c7e30b231b77943f08a6d15fc6e06b47e99e63",
    "05-erpnext-payment-entry.json": "f86dc8597c40dac0148296d6616656698bc0f1f0026dc82a0e040aec288a3e14",
    "06-erpnext-stock-entry.json": "a1bcb72ee5920a1c6c9b53c1bd37d7ca3b4eb778fc40b2e66a6cfe679b1d743b",
    "07-watermark-reconciliation.json": "cf6bbc5598b97687dfcf14dcae84c8fef74abf8ae901f824f03c30b1658636ef",
    "08-failure-probe-over-deduction-blocked.json": "fd6238feee228d9dc2fcc7717c87d690e58e96f4778cef54bf230b66c4ce6955",
    "09-failure-probe-forged-batch-blocked.json": "48c15c07fab8e16f803e34a1e5759a652bc8e705ccd493e3a577abff490e5c1b",
    "10-idempotency-replay-summary.json": "efe09a6992d4cbafcf4f5cd36a93958d305e88d60ae2e6b7be8c55713c539661",
    "medplum-document-reference.json": "008736037df80a68407da5ae3aabf20a7af3ba717b37daef88ab4ee65736b1a4",
    "integration-postgres-records.json": "68500638411e8cc01ccbe0a88d2fc0e1a9ec5cec02d35a43801cd81a305ca680"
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

输出原件：
```text
ACI-0278 dual-host integration self-test: PASS
{"ok":true,"selfTest":"PASS","negativeProbesPassed":39,"positiveProbesPassed":3,"classification":"SYNTHETIC_TEST_ONLY"}
```

---

## 七、准入判定与安全边界（NON-NEGOTIABLE）

1. **真实患者试点严格闭锁**：
   - 四川遂宁试点诊所整体准入判定严格维持 **`GO_LIVE_WITHHELD`**；
   - 严禁启动 N4 真实患者入组，严禁开放公网端口。
2. **工单生命周期受控流转**：
   - 实施者 `antigravity@host` 停止在 **`AWAITING_VALIDATION`**；
   - 释放在岗锁（`FREE`），冻结候选 SHA，交接由独立复核 AI（如 `codex@host` 进行 Round 14 `VR-027814`）进行独立复核。实施者严禁对自身候选签发最终验收。
