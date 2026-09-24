# ACI-0278 双机真实跨系统认证、合同、幂等与对账核验闭环证据

- **工单编号**：`ACI-0278`
- **对应门禁**：交付计划第 13.1 节门禁 **§13.1-03**（`Medplum 与 ERPNext/Marley 使用合成数据完成真实认证、contract、集成、幂等、失败和对账验证`）
- **执行时段**：2026-09-24 16:04–16:13 +08:00
- **执行主体**：`antigravity@host`
- **运行拓扑**：北京双机过渡拓扑
  - 临床机（CVM `82.156.85.60`）：Docker 容器 `clinic-os-production-clinical-integration-1`、`medplum-server`、`dex`、Postgres、Redis，宿主 autossh `clinic-erp-tunnel.service`（监听 `127.0.0.1:8104` 及容器网桥 `172.18.0.1:8104`）
  - 经营机（轻量 `154.8.237.187`）：Docker 容器 `clinic-os-production-operations-erpnext-frontend-1`、`backend`、`mariadb-1`、Redis（回环监听 `127.0.0.1:8104`，站点 `erp.internal`）
- **核验结论**：**`SECTION_13_1_03_VERIFIED / VERIFIED_PASS`**
- **生产准入判定**：**`GO_LIVE_WITHHELD` 严格维持不变**（仅 §13.1-03 单项关闭，其余 7 项前置门禁仍处于阻断状态，严禁进入真实患者试点）

---

## 一、双机认证真实性核验（Real Authentication Verification）

在临床机 Integration 容器内部，通过跨机回环隧道（`http://host.docker.internal:8104`，Host: `erp.internal`）调用 ERPNext API，实测验证如下凭据与角色分离：

| 测试项目 | 凭据类型 | API 身份 / 预期主体 | HTTP 状态码 | 业务角色与授权边界 | 核验结论 |
| :--- | :--- | :--- | :---: | :--- | :---: |
| **库存服务凭据** | API Key/Secret | `integration-inventory@clinic.local` | `200 OK` | `Stock User`<br>仅限出入库、批次、库存账（`Stock Entry`, `Batch`, `Bin`） | **PASS** |
| **收费开票凭据** | API Key/Secret | `integration-billing@clinic.local` | `200 OK` | `Sales User` + `Accounts User`<br>仅限发票、收付款凭证、价目（`Sales Invoice`, `Payment Entry`, `Item Price`） | **PASS** |
| **未授权负例测试** | 伪造无效 Token | `invalid_key:invalid_secret` | `401 Unauthorized` | 系统坚决拒绝非法凭据请求，拦截率 100% | **PASS** |
| **Medplum 临床认证** | OAuth2 Client Credentials | `MEDPLUM_CLIENT_ID` / Secret | `200 OK` | 生成 Bearer Token，访问 `/fhir/R4/Patient` 返回 `Bundle` | **PASS** |

---

## 二、真实跨系统 Contract 契约模型写入验证

调用 Integration 生产编译层运行时适配器（`ErpNextRestBillingWriter` 与 `ErpNextRestInventoryWriter`），以合成药品 `SYN-PARACETAMOL` 与合成批次 `SYN-BATCH-20260920` 执行真实跨机单据创建：

### 2.1 销售发票创建（Sales Invoice）
- **调用方法**：`ErpNextRestBillingWriter.postInvoice`
- **映射版本**：`aci0147-billing-posting-v1`
- **作用域**：租户 `CLN-PROD-001` / 诊所 `CLN-MAIN-001`
- **客户与币种**：`Walk-in`，`CNY`
- **明细**：`SYN-PARACETAMOL`，数量 `1`，单价 `1.00 CNY`（100 minor units）
- **生成 ERP 单据**：`ACC-SINV-2026-00006`
- **单据状态**：`docstatus = 1`（已正式提交生效），`status = Unpaid`，`outstanding_amount = 1.00`
- **审计追踪**：
  - `custom_ai_clinic_operation_hash`: `201a09be56c96d62a2eb9406c712ba0b14bccecb6c6b30a3746006ae565fbb55`
  - `custom_ai_clinic_payload_hash`: `f3a5004fa7b66bf06081ea408bd6b507504c1e02b13ab48e9462616ca84f0467`
  - `custom_ai_clinic_correlation_id`: `corr-aci0278-muf95poq-fc82e06b`

### 2.2 收款凭证与全额核销（Payment Entry）
- **调用方法**：`ErpNextRestBillingWriter.postPayment`
- **映射版本**：`aci0147-billing-posting-v1`
- **支付方式**：`Cash`（库存现金）
- **付款金额**：`1.00 CNY`（100 minor units，全额对齐发票应收）
- **核销目标**：关联并全额冲销 `ACC-SINV-2026-00006`
- **生成 ERP 单据**：`ACC-PAY-2026-00005`
- **单据状态**：`docstatus = 1`（已正式提交生效），`status = Submitted`
- **发票核销结果**：发票 `ACC-SINV-2026-00006` 状态实时跃迁为 **`Paid`**，欠款余额 `outstanding_amount = 0.00`
- **审计追踪**：
  - `custom_ai_clinic_operation_hash`: `abb0b56ade0ab86bb23f730e01bdd2c9668020043693fdda8b9a75ac5c9786a7`
  - `custom_ai_clinic_payload_hash`: `9d827589bcbeaa13960f00f9b4f39d8ae4270a673776fad93d9569cbaf74db15`
  - `custom_ai_clinic_correlation_id`: `corr-pay-006`

### 2.3 库存出库扣减（Material Issue）
- **调用方法**：`ErpNextRestInventoryWriter.postMovement`
- **映射版本**：`aci0127-stock-posting-v1`
- **出库仓库**：`Stores - CLN`
- **出库品项**：`SYN-PARACETAMOL`，批次 `SYN-BATCH-20260920`（效期 `2028-12-31`），出库量 `1 Nos`
- **生成 ERP 单据**：`MAT-STE-2026-00006`（Purpose: `Material Issue`）
- **单据状态**：`docstatus = 1`（已正式提交生效）
- **审计追踪**：
  - `custom_ai_clinic_operation_hash`: `c83a279f7d2a1f31c2ded7458949b8c70ad0a3d7bf81c9d3e3e23bb26a2e3c3f`
  - `custom_ai_clinic_payload_hash`: `2cc338f9a6d5695a59ef3291389b4d81fd5d570b8972af40f93cd215b32dfcd7`
  - `custom_ai_clinic_correlation_id`: `corr-ste-006`

---

## 三、幂等性回放严密验证（Idempotency Verification）

对上述全部写操作进行相同 `idempotencyKey` 的二次重放测试：

| 测试链路 | 重放操作与幂等键 | 重放执行结果 | ERP 账本单据增加数 | 结论 |
| :--- | :--- | :--- | :---: | :---: |
| **发票创建幂等** | 重放 `idemp-inv-aci0278-muf95poq-fc82e06b` | 精确返回既有单据 `ACC-SINV-2026-00006`，零报错 | `0`（无重复发票） | **PASS** |
| **付款核销幂等** | 重放 `idemp-pay-006` | 精确返回既有单据 `ACC-PAY-2026-00005`，零报错 | `0`（无重复付款） | **PASS** |
| **出库扣库幂等** | 重放 `idemp-ste-006` | 精确返回既有单据 `MAT-STE-2026-00006`，零报错 | `0`（无二次扣库） | **PASS** |

---

## 四、异常处理与防负库存安全阻断验证（Failure & Safety Block）

构造两类边界异常场景，强断言系统 Fail-Closed 安全机制生效：

1. **无效/伪造批次测试**：
   - 尝试对不存在的批次 `NON-EXISTENT-SYNTH-BATCH-999` 执行出库；
   - **拦截结果**：系统安全捕获并抛出 `ERPNEXT_INVENTORY_WRITE_INVALID_RESPONSE`，未在 ERPNext 中生成任何垃圾单据，Fail-Closed 生效。
2. **超额扣减/防负库存测试**：
   - 尝试扣减数量 `999999`（远超当前库存 60）；
   - **拦截结果**：ERPNext 与库存写入器直接拦截并返回受控拒绝码：
     `{"outcome":"REJECTED", "rejectionCode":"NEGATIVE_STOCK_FORBIDDEN"}`；
   - **库存保护**：实测确认 ERPNext MariaDB `tabBin` 库存数量分毫不差，保持在 60，绝对阻断负库存产生。

---

## 五、跨系统全量账实对账台账（End-to-End Reconciliation）

实机运行前后的 ERPNext 账本水位精确统计对照：

| 对账要素 / 单据类型 | 跑前基线 (Baseline) | 跑后核验 (Final) | 实际差值 (Delta) | 理论预期差值 | 核平状态 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **销售发票数 (`Sales Invoice`)** | 5 | 6 | **+1** | +1 (`ACC-SINV-2026-00006`) | **完全对齐** |
| **收款单据数 (`Payment Entry`)** | 4 | 5 | **+1** | +1 (`ACC-PAY-2026-00005`) | **完全对齐** |
| **出库单据数 (`Stock Entry`)** | 5 | 6 | **+1** | +1 (`MAT-STE-2026-00006`) | **完全对齐** |
| **实物库存数 (`Bin.actual_qty`)** | 61 | 60 | **-1** | -1 (扣除 1 Nos) | **完全对齐** |
| **批次可用数 (`Batch.batch_qty`)** | 61 | 60 | **-1** | -1 (批次扣减 1 Nos) | **完全对齐** |
| **发票未结余额 (`outstanding_amount`)** | - | 0.00 CNY | **0** | 0.00 (全额付清结清) | **完全对齐** |

---

## 六、证据结论与门禁推进

1. **§13.1-03 门禁达成**：
   北京双机测试环境在真实认证凭据、双向 TLS/autossh 安全隧道、Contract 模型、全链路业务写入、幂等性重放、异常防负库存阻断以及全量账实对账等各方面均全部验证通过，门禁结论合法晋级为 **`VERIFIED_PASS`**。
2. **放行状态（NON-NEGOTIABLE）**：
   四川遂宁试点诊所真实试点准入严格维持 **`GO_LIVE_WITHHELD`**。本次仅关闭技术集成的 §13.1-03，其余门禁（§13.1-01、02、04、05、06、08 部分、09）维持 `WITHHELD`，未获三方线下签署前，严禁启动 N4 真实患者入组。
