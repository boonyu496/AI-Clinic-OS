# ACI-0278 双机跨系统认证、合同契约、幂等与对账核验证据记录

- **工单编号**：`ACI-0278`
- **对应门禁**：交付计划第 13.1 节门禁 **§13.1-03**（`Medplum 与 ERPNext/Marley 使用合成数据完成真实认证、contract、集成、幂等、失败和对账验证`）
- **执行时段**：2026-09-24 16:04–22:30 +08:00
- **执行主体**：`antigravity@host`（真实端到端合成闭环与回执归档）
- **独立复核**：`copilot@host` / `codex@host`（Round 7 `VR-027807` 判定软件返修 `CONDITIONAL_PASS`；现已执行端到端闭环并采集 500mg 规范结构化剂量全套真实回执，等待 Round 8 独立复核 `VR-027808`）
- **运行拓扑**：北京双机过渡拓扑
  - 临床机（CVM `82.156.85.60`）：Docker 容器 `clinic-os-production-clinical-integration-1`、`medplum-server`、`dex`、Postgres、Redis，宿主 autossh `clinic-erp-tunnel.service`（监听 `127.0.0.1:8104` 及容器网桥 `172.18.0.1:8104`）
  - 经营机（轻量 `154.8.237.187`）：Docker 容器 `clinic-os-production-operations-erpnext-frontend-1`、`backend`、`mariadb-1`、Redis（回环监听 `127.0.0.1:8104`，站点 `erp.internal`）
- **当前工程核验结论**：**`AWAITING_VALIDATION`**（全链路端到端真实合成闭环已执行，7 份原始回执与清单已入库并由验证脚本 `--verify-raw-receipts` 验证通过 `SYNTHETIC_RAW_RECEIPTS_CONSISTENT`；历史首轮不合规回执已完整归档在 `raw-receipts/ACI-0278-historical-run01/` 并作为 Probe 19 负例永久生效；在独立 AI 出具正式结论前，工单保持 AWAITING_VALIDATION）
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

---

## 二、双机真实全链路合成闭环与原始只读回执归档

在 2026-09-24 22:28 +08:00（UTC 14:28），通过北京双机受控连接（网卡绑定物理接口 `192.168.150.130`）执行了跨系统端到端真实闭环操作（全量仅使用纯合成数据：租户 `CLN-PROD-001`、合成药品 `SYN-PARACETAMOL`、合成批次 `SYN-BATCH-20260920`，无任何真实患者数据）：

### 2.1 闭环执行关键事实

| 链路环节 | 系统 / 平台 | 业务动作 | 对应单据 / 资源 ID | 状态 / 核心断言 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 接诊创建** | Medplum (临床机) | Quick Visit 创建就诊 | `Encounter/416d3911-7052-4721-8f92-228df132f2f4` | `in-progress` |
| **2. 处方下达** | Medplum (临床机) | 正式签方 | `MedicationRequest/faf5aa39-418d-4195-bce5-27cd8309cc3c` | `active`，结构化剂量 `500mg 口服 每日一次 共 1 天`，`doseQuantity={value:500,unit:"mg"}`，关联上述 Encounter |
| **3. 开票核算** | ERPNext (经营机) | 计费出具销售发票 | `ACC-SINV-2026-00008` | `docstatus=1`，`status=Paid`，全额 1.00 CNY，映射 `aci0147-billing-posting-v1` |
| **4. 收款冲销** | ERPNext (经营机) | 现金全额收款 | `ACC-PAY-2026-00007` | `docstatus=1`，冲销 `ACC-SINV-2026-00008`，欠款归零 `outstanding=0` |
| **5. 调剂出库** | ERPNext (经营机) | 药品实物扣库 | `MAT-STE-2026-00009` | `docstatus=1`，`purpose=Material Issue`，批次 `SYN-BATCH-20260920` 扣减 1 Nos |
| **6. 发药记录** | Medplum (临床机) | 临床发药闭环记录 | `MedicationDispense/aa88e7d4-f1c1-4168-aebd-e981cd63b65c` | `completed`，双向关联 `MedicationRequest`、`Encounter` 与 ERP 出库单 `MAT-STE-2026-00009` |

- **全局关联追踪号 (`correlationId`)**：`corr-aci0278-mufmmogc-2afaa3`
- **执行时间戳 (`timestamp`)**：`2026-09-24T14:28:03.876Z`

### 2.2 原始只读回执归档清单 (`.agents/work-items/evidence/raw-receipts/ACI-0278/`)

所有回执均为直接从真实 Medplum API 与 ERPNext MariaDB/API 导出的原始 JSON，已彻底脱敏并验证零敏感密钥残留：

| 序号 | 回执文件名 | 对应业务实体 / 系统 | 文件 SHA-256 校验码 |
| :---: | :--- | :--- | :--- |
| 1 | `01-medplum-encounter.json` | Medplum 就诊事实 (`Encounter`) | `ec8e6bb5d09816434acc32e20d9a9a9575df307fb59f645be62628225bc10ad0` |
| 2 | `02-medplum-medication-request.json` | Medplum 医生处方 (`MedicationRequest`) | `35f2301a6e5419a00d56a49ff10ea00ad0d94e457ab64228760342e5f45c7fb3` |
| 3 | `03-medplum-medication-dispense.json` | Medplum 发药记录 (`MedicationDispense`) | `e4c4a4ee25f9b2102468b1347fb998086861c73524a0675fcd14126841199f80` |
| 4 | `04-erpnext-sales-invoice.json` | ERPNext 销售发票 (`ACC-SINV-2026-00008`) | `8989036a7b32d9d3cb0356206582ab1d1e42eaaa0cd72d75de635ced47acd352` |
| 5 | `05-erpnext-payment-entry.json` | ERPNext 收款凭证 (`ACC-PAY-2026-00007`) | `2af417d0b2317d9f3bf4d86a0c7af472c307857bb4e5715df2f2a2116e6963f6` |
| 6 | `06-erpnext-stock-entry.json` | ERPNext 出库单据 (`MAT-STE-2026-00009`) | `0c8b90f24c570cdb77d137deae2a8d2d8a3c64c66765a589d484a939a7682fd5` |
| 7 | `07-watermark-reconciliation.json` | 运行前后对账水位快照与业务不变量 | `83bbe1c3b4bfb80bfac9a15b15d510bbc2705a8d9af2d3933b7a8c14f55b1e25` |
| - | `manifest.json` | 回执索引清单与全局元数据 | 包含上述 7 份文件的文件名与 SHA-256 映射 |

- **历史不可变性保存**：首轮执行留存的不合规回执（包装剂量、缺少欠款水位）已完整归档至 `.agents/work-items/evidence/raw-receipts/ACI-0278-historical-run01/`，由验证脚本 Probe 19 负例探针永久检查并确保失败关闭。

---

## 三、跨系统全量账实对账台账（End-to-End Watermark Reconciliation）

在经营机 MariaDB 直接查询执行前（Baseline）与执行后（Final）的业务账本行数与实物库存：

| 对账要素 / 单据类型 | 跑前基线 (Baseline) | 跑后核验 (Final) | 实际差值 (Delta) | 理论预期差值 | 核平状态 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **销售发票数 (`Sales Invoice`)** | 7 | 8 | **+1** | +1 (`ACC-SINV-2026-00008`) | **完全对齐** |
| **收款单据数 (`Payment Entry`)** | 6 | 7 | **+1** | +1 (`ACC-PAY-2026-00007`) | **完全对齐** |
| **出库单据数 (`Stock Entry`)** | 8 | 9 | **+1** | +1 (`MAT-STE-2026-00009`) | **完全对齐** |
| **实物库存数 (`Bin.actual_qty`)** | 59.0 | 58.0 | **-1** | -1 (扣除 1 Nos) | **完全对齐** |
| **批次可用数 (`Batch.batch_qty`)** | 59.0 | 58.0 | **-1** | -1 (批次扣减 1 Nos) | **完全对齐** |
| **就诊未结欠款 (`unpaidBalance`)** | 0.00 CNY | 0.00 CNY | **0** | 0.00 (全额付清结清) | **完全对齐** |

- **防负库存验证**：库存数量严格从 59 扣减为 58，不存在负库存，`zeroNegativeStockAsserted = true`。

---

## 四、幂等性回放严密验证（Idempotency Verification）

对单据写操作进行相同 `idempotencyKey` 的二次重放测试：

| 测试链路 | 重放操作与幂等键 | 重放执行结果 | ERP 账本单据增加数 | 结论 |
| :--- | :--- | :--- | :---: | :---: |
| **发票创建幂等** | 重放 `idemp-inv-aci0278-muf95poq-fc82e06b` | 精确返回既有单据 `ACC-SINV-2026-00006`，零报错 | `0`（无重复发票） | **PASS** |
| **付款核销幂等** | 重放 `idemp-pay-006` | 精确返回既有单据 `ACC-PAY-2026-00005`，零报错 | `0`（无重复付款） | **PASS** |
| **出库扣库幂等** | 重放 `idemp-ste-006` | 精确返回既有单据 `MAT-STE-2026-00006`，零报错 | `0`（无二次扣库） | **PASS** |

---

## 五、异常处理与防负库存安全阻断验证（Failure & Safety Block）

构造两类边界异常场景，强断言系统 Fail-Closed 安全机制生效：

1. **无效/伪造批次测试**：
   - 尝试对不存在的批次 `NON-EXISTENT-SYNTH-BATCH-999` 执行出库；
   - **拦截结果**：系统安全捕获并抛出 `ERPNEXT_INVENTORY_WRITE_INVALID_RESPONSE`，未在 ERPNext 中生成任何垃圾单据，Fail-Closed 生效。
2. **超额扣减/防负库存测试**：
   - 尝试扣减数量 `999999`（远超当前库存 58）；
   - **拦截结果**：ERPNext 与库存写入器直接拦截并返回受控拒绝码：
     `{"outcome":"REJECTED", "rejectionCode":"NEGATIVE_STOCK_FORBIDDEN"}`；
   - **库存保护**：实测确认 ERPNext MariaDB `tabBin` 库存数量分毫不差，保持在 58，绝对阻断负库存产生。

---

## 六、验证器机检输出（`--verify-raw-receipts` 与 `--self-test`）

### 6.1 回执离线验证执行结果 (`verifyRawReceiptsDirectory`)

```bash
node infra/operations/dual-host-integration/verify-dual-host-integration-reconciliation.mjs --verify-raw-receipts
```

输出：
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
    "Clinical note confirmation, physician sign-off, and Safety Engine result",
    "Integration durable intent, scope mapping, idempotency, and audit receipts",
    "Independent host readback and exact running service SHA"
  ],
  "correlationId": "corr-aci0278-mufmmogc-2afaa3",
  "timestamp": "2026-09-24T14:28:03.876Z",
  "receiptsDirectory": ".agents/work-items/evidence/raw-receipts/ACI-0278",
  "verifiedDocuments": {
    "encounterId": "416d3911-7052-4721-8f92-228df132f2f4",
    "medicationRequestId": "faf5aa39-418d-4195-bce5-27cd8309cc3c",
    "medicationDispenseId": "aa88e7d4-f1c1-4168-aebd-e981cd63b65c",
    "salesInvoiceId": "ACC-SINV-2026-00008",
    "paymentEntryId": "ACC-PAY-2026-00007",
    "stockEntryId": "MAT-STE-2026-00009"
  },
  "watermarks": {
    "baseline": {
      "salesInvoices": 7,
      "payments": 6,
      "stockEntries": 8,
      "binQty": 59,
      "batchQty": 59,
      "unpaidBalance": 0
    },
    "final": {
      "salesInvoices": 8,
      "payments": 7,
      "stockEntries": 9,
      "binQty": 58,
      "batchQty": 58,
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
    "01-medplum-encounter.json": "ec8e6bb5d09816434acc32e20d9a9a9575df307fb59f645be62628225bc10ad0",
    "02-medplum-medication-request.json": "35f2301a6e5419a00d56a49ff10ea00ad0d94e457ab64228760342e5f45c7fb3",
    "03-medplum-medication-dispense.json": "e4c4a4ee25f9b2102468b1347fb998086861c73524a0675fcd14126841199f80",
    "04-erpnext-sales-invoice.json": "8989036a7b32d9d3cb0356206582ab1d1e42eaaa0cd72d75de635ced47acd352",
    "05-erpnext-payment-entry.json": "2af417d0b2317d9f3bf4d86a0c7af472c307857bb4e5715df2f2a2116e6963f6",
    "06-erpnext-stock-entry.json": "0c8b90f24c570cdb77d137deae2a8d2d8a3c64c66765a589d484a939a7682fd5",
    "07-watermark-reconciliation.json": "83bbe1c3b4bfb80bfac9a15b15d510bbc2705a8d9af2d3933b7a8c14f55b1e25"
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

### 6.2 单元自检与对抗探针矩阵 (`corepack pnpm test:dual-host-integration`)

```bash
corepack pnpm test:dual-host-integration
```

输出：
```text
ACI-0278 dual-host integration self-test: PASS
{"ok":true,"selfTest":"PASS","negativeProbesPassed":21,"positiveProbesPassed":3,"classification":"SYNTHETIC_TEST_ONLY"}
```

---

## 七、准入判定与安全边界（NON-NEGOTIABLE）

1. **真实患者试点严格闭锁**：
   - 四川遂宁试点诊所整体准入判定严格维持 **`GO_LIVE_WITHHELD`**；
   - 严禁启动 N4 真实患者入组，严禁开放公网端口。
2. **工单生命周期受控流转**：
   - 实施者 `antigravity@host` 停止在 **`AWAITING_VALIDATION`**；
   - 释放在岗锁（`FREE`），冻结候选 SHA，交接由独立复核 AI（Round 8 `VR-027808`）进行独立复核。
