# ACI-0278 双机跨系统认证、合同契约、幂等与对账核验证据记录

- **工单编号**：`ACI-0278`
- **对应门禁**：交付计划第 13.1 节门禁 **§13.1-03**（`Medplum 与 ERPNext/Marley 使用合成数据完成真实认证、contract、集成、幂等、失败和对账验证`）
- **执行时段**：2026-09-24 16:04–17:35 +08:00
- **执行主体**：`antigravity@host`
- **独立复核**：`codex@host`（`VR-027801`，判定 `FAIL / REQUEST_CHANGES`；受控返修已对齐）
- **运行拓扑**：北京双机过渡拓扑
  - 临床机（CVM `82.156.85.60`）：Docker 容器 `clinic-os-production-clinical-integration-1`、`medplum-server`、`dex`、Postgres、Redis，宿主 autossh `clinic-erp-tunnel.service`（监听 `127.0.0.1:8104` 及容器网桥 `172.18.0.1:8104`）
  - 经营机（轻量 `154.8.237.187`）：Docker 容器 `clinic-os-production-operations-erpnext-frontend-1`、`backend`、`mariadb-1`、Redis（回环监听 `127.0.0.1:8104`，站点 `erp.internal`）
- **当前工程核验结论**：**`UNVERIFIED_REAL_INTEGRATION / WITHHELD`**（按独立复核 VR-027801 要求，在取得包含 Medplum 接诊/签方到经营收费扣库的完整端到端只读流水回执前，本门禁恢复并维持 `WITHHELD`）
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

## 二、真实跨系统 Contract 契约模型写入验证

调用 Integration 生产编译层运行时适配器（`ErpNextRestBillingWriter` 与 `ErpNextRestInventoryWriter`），以合成药品 `SYN-PARACETAMOL` 与合成批次 `SYN-BATCH-20260920` 执行跨机单据创建：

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

对上述写操作进行相同 `idempotencyKey` 的二次重放测试：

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

ERPNext 账本水位统计对照（由验证脚本动态计算差值与业务不变量断言）：

| 对账要素 / 单据类型 | 跑前基线 (Baseline) | 跑后核验 (Final) | 实际差值 (Delta) | 理论预期差值 | 核平状态 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **销售发票数 (`Sales Invoice`)** | 5 | 6 | **+1** | +1 (`ACC-SINV-2026-00006`) | **完全对齐** |
| **收款单据数 (`Payment Entry`)** | 4 | 5 | **+1** | +1 (`ACC-PAY-2026-00005`) | **完全对齐** |
| **出库单据数 (`Stock Entry`)** | 5 | 6 | **+1** | +1 (`MAT-STE-2026-00006`) | **完全对齐** |
| **实物库存数 (`Bin.actual_qty`)** | 61 | 60 | **-1** | -1 (扣除 1 Nos) | **完全对齐** |
| **批次可用数 (`Batch.batch_qty`)** | 61 | 60 | **-1** | -1 (批次扣减 1 Nos) | **完全对齐** |
| **发票未结余额 (`outstanding_amount`)** | - | 0.00 CNY | **0** | 0.00 (全额付清结清) | **完全对齐** |

---

## 六、VR-027801 至 VR-027804 复核响应与待补全链路边界

依据独立复核 `VR-027801`、`VR-027802`、`VR-027803` 与 `VR-027804` 的审查意见，实施者完成如下受控修正与边界澄清：

1. **验证工具深层加固与负例硬化（F1）**：
   - 验证脚本 `infra/operations/dual-host-integration/verify-dual-host-integration-reconciliation.mjs` 彻底杜绝伪造状态提升，严禁覆盖调用方未提供或显式失败的项；
   - 强断言水位必须为非负整数（`Number.isInteger(v) && v >= 0`），绝对阻断负库存；
   - 强断言单据必须具备合法官方单据 ID（`ACC-SINV-*`, `ACC-PAY-*`, `MAT-STE-*`）与对应映射版本；
   - 强断言 `auditTrailAligned === true` 以及调用方绑定的 `correlationId` 和 `timestamp`；
   - **修正经营机拓扑字段绑定**：经营机拓扑严格校验 `SECTION_13_1_03_CONTRACT.topology.operationsHost`（`"154.8.237.187"`），强断言 `erp.host` 必须为非空字符串且必须等于 `operationsHost`，缺失或不符均予以拒绝；
   - **阻断全零及假哈希**：严禁全零哈希（`"0".repeat(64)`）或相同字符组成的假哈希，检测到立即阻断；
   - **彻底移除 VERIFIED_PASS 分支**：由于脚本为离线校验工具且当前未入库经独立复验的完整真实多系统原始只读回执，脚本对一切有效输入严格只输出 **`SYNTHETIC_RECONCILIATION_PASS`**（分类为 `SYNTHETIC_TEST_ONLY`，维持 `GO_LIVE_WITHHELD`），彻底杜绝调用方凭自报或手填字段提升为真实通过；
   - `--self-test` 内置 14 组对抗负例探针（含全零哈希/缺 ERP host 等 VR-027804 探针）与 2 组正例探针，断言正确配置 ERP host 时绝不产生 `VERIFIED_PASS`；
   - 脚本 CLI 入口在输出未通过时强制以退出码 1 退出。
2. **治理自哈希与引用哈希严格对齐（G1）**：
   - 严格采用仓库规范（`verify-candidate-integrity.mjs`）：`delete copy.integrity_sha256;` 后进行紧凑无缩进 `JSON.stringify(copy)` UTF-8 SHA-256 计算根自哈希；
   - 保持 4 处文件引用原始字节哈希 100% 匹配。
3. **签署包全篇状态彻底统一为 WITHHELD（F2）**：
   - 整份签署包标题、表格、签署总述与 `docs/26` 逐字对齐，明确声明 §13.1-01～§13.1-06（含 §13.1-03）及 §13.1-09 均处于 `WITHHELD`；
   - 当前已冻结证据验证了 ERPNext 单据写入契约与 Token 获取，但**未包含**由 Medplum `Encounter` 创建、病历确认（`Composition`/`DocumentReference`）、正式签方（`MedicationRequest`）到 Integration 业务映射与发药核验的真实跨系统全量链路原始日志与查询回执；
   - 因此，**§13.1-03 在准入文件（docs/26 与 SECTION-13-1）中严格维持 `UNVERIFIED_REAL_INTEGRATION / WITHHELD`**，不虚报、不早报。
4. **准入判定（NON-NEGOTIABLE）**：
   - 四川遂宁试点诊所整体准入判定严格维持 **`GO_LIVE_WITHHELD`**。严禁启动 N4 真实患者入组。
