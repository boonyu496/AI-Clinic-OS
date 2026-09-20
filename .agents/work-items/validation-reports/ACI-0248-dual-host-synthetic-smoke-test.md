# ACI-0248 北京双机受控合成就诊闭环冒烟测试报告

- 报告编号：`VR-024806`
- 工单编号：`ACI-0248`
- 实施与复核身份：`antigravity@host`
- 审批人：`project_owner@ai-clinic-os`
- 验证模式：`LIVE_DUAL_HOST_E2E_SYNTHETIC_SMOKE_TEST`
- 交付与分支基线：SHA `3f3fa00e988eebe67439075383e0d70d77a300ce`
- 验证时间：2026-09-20 14:30 GMT+8
- 状态结论：`DUAL_HOST_SYNTHETIC_SMOKE_TEST_PASSED / GO_LIVE_WITHHELD`

---

## 1. 测试背景与安全红线

根据项目所有者明确授权（“确认开始双机合成就诊冒烟测试”），在腾讯云北京双机纯净装配环境（临床机 `82.156.85.60`、经营机 `154.8.237.187`）开展 P0 业务全流程受控合成就诊端到端闭环实机冒烟测试。

### 核心安全与合规红线遵守情况

1. **数据隔离（NON-NEGOTIABLE）**：本次测试所有产生的数据均严格带有合成前缀（`SYN-`、`syn-`、`合成患者`），严格禁止录入、读取任何真实患者或医护个人敏感信息；
2. **网络边界（NON-NEGOTIABLE）**：绝不解析任何公网 DNS（`clinic.boonai.cn` 未解析），主机防火墙严禁开放 80/443 端口，所有跨机通信严格限定于 `127.0.0.1:8104` 及内部 docker bridge 网关之受控 autossh 隧道；
3. **版本控制边界**：严禁 `git push` 远程仓库，测试所用临时脚本仅在本地与运行容器内流转，未将私钥、明文密码等检入版本控制；
4. **准入定性**：本次测试证明双机网络隧道、Medplum 临床网关、ERPNext 进销存开票发药过账链条在受控合成数据下技术闭环。**这绝非 PRODUCTION-READY，绝非 T-06 验收完成，结论严格保持 GO_LIVE_WITHHELD**。

---

## 2. 联调关键技术纠偏与通道贯通

在执行端到端合成冒烟测试过程中，排查并解决了以下阻断性技术瓶颈：

1. **ERPNext API Secret 序列化纠偏**：
   - 现场排查发现此前初始化脚本返回的密钥结构被错误转义为字典字符串，已安全修复为真实密钥值并同步更新至主机 `/etc/clinic-os/clinical.env` 与 `/etc/clinic-os/erpnext-mapping.env`；
   - 经实测验证，以生成的 Token 请求 ERPNext REST API 成功返回 HTTP 200。
2. **Docker 容器至宿主机 8104 跨机隧道桥接通道贯通**：
   - 临床机 Integration 容器运行在 Docker bridge 网段 `172.18.0.0/16`，通过 `host.docker.internal:8104` 访问宿主机；
   - 宿主机 `clinic-os-firewall` 插入了 `-A CLINIC-OS-INPUT -i br-+ -j ACCEPT`，并更新 `clinic-erp-tunnel.service` 实现了双绑定监听（`-L 127.0.0.1:8104:127.0.0.1:8104 -L 172.18.0.1:8104:127.0.0.1:8104 -L 172.17.0.1:8104:127.0.0.1:8104`），彻底消除了 `ECONNREFUSED`，容器内部 curl `frappe.ping` 成功返回 `{"message":"pong"}`。
3. **ERPNext `Stock Entry` 自定义审计与幂等哈希字段补齐**：
   - 发现 ERPNext 空站点初始脚本仅针对 `Sales Invoice` 和 `Payment Entry` 建立了 `custom_ai_clinic_*` 字段，遗漏了 `Stock Entry`，导致发药扣库存过账报错 `DataError: Field not permitted in query: custom_ai_clinic_operation_hash`；
   - 经在经营机执行 Frappe 原生 `create_custom_fields` 及 MariaDB 唯一索引创建脚本，成功补齐 `Stock Entry` 对应的操作哈希、租户隔离、载荷哈希等 6 项字段，并建立唯一键。
4. **Encounter 完成接口调用入参契约对齐**：
   - 修复了测试调用中 `completeEncounter` 需以结构体 `CompleteEncounterInput` 传参的规范，确保 `context`、`encounterId`、`patientId`、`completedAt`、`idempotencyReference` 严密无缝对齐。

---

## 3. P0 业务闭环 7 大步骤实测证据

冒烟测试用例运行标识：`runId: b79e7fac`，`correlationId: corr-smoke-b79e7fac`，租户作用域：`tenantId: CLN-PROD-001`，`clinicId: CLN-MAIN-001`。

### Step 1: 基础设施与网关联通检查（01_INFRA_READY）

- Medplum Gateway: `OK`（Token 获取正常，系统就绪检查通过）
- ERPNext Runtime: `RESOLVED`（Site: `erp.internal`，BaseUrl: `http://host.docker.internal:8104`，Company: `Clinic`，Warehouse: `Stores - CLN`）
- 结果：**PASS**

### Step 2: 患者挂号与直接接诊（02_QUICK_VISIT_STARTED）

- 合成患者创建：`patientId: 94e7c093-0c51-4941-927e-fd8c86a1b5d2`，姓名：`合成患者-b79e7fac`
- 直接接诊（Quick Visit）启动：`encounterId: 5c14bf50-6c23-4b88-904d-7fbfa3197e9b`，`status: in-progress`
- 关键验证：`appointmentRequired: false`（无需预约，满足门诊核心 P0 路径）
- 结果：**PASS**

### Step 3: 门诊病历录入与医生显式确认（03_NOTE_CONFIRMED）

- SOAP 病历文档：`documentReferenceId: 5dba497b-911a-4d20-a558-96a0f2e1c3de`
- 状态：`status: current`，`docStatus: final`
- 关键验证：病历经显式确认归档，符合临床安全要求
- 结果：**PASS**

### Step 4: 处方签署与 FHIR 同步（04_PRESCRIPTION_SIGNED）

- 处方同步：开具合成对乙酰氨基酚片 500mg（9 片），生成 FHIR `MedicationRequest: edd46f81-c9c5-485b-9f4c-f63d4a010fff`
- 关键验证：执行相同幂等键（`idem-rx-b79e7fac`）重放验证，返回完全相同 ID，证明处方幂等性成立
- 结果：**PASS**

### Step 5: 跨机 8104 隧道结算与开票（05_BILLING_AND_PAYMENT_POSTED）

- 销售发票创建并提交：`invoiceDocumentId: ACC-SINV-2026-00004`，总额：`90.00 CNY`（9000 minor），状态：`docstatus: 1`
- 收款凭单创建并提交：`paymentDocumentId: ACC-PAY-2026-00003`，实收：`90.00 CNY`，状态：`docstatus: 1`
- 结清状态查验：`outstandingMinor: 0`，ERPNext 原生状态标记为 `Paid`
- 关键验证：执行发票幂等重放验证，返回相同发票号，幂等性成立
- 结果：**PASS**

### Step 6: 跨机 8104 隧道发药与扣减库存（06_STOCK_POSTING_DEDUCTED）

- 出库凭单创建并提交：`stockEntryDocumentId: MAT-STE-2026-00004`（`Material Issue`），扣减数量：`9.0 Nos`
- 扣减库房：严格确认为实体药房 `Stores - CLN`，未触碰在途仓（`Goods In Transit - CLN` 为 0）
- 批号管理：正确指定并扣减批号 `SYN-BATCH-20260920`
- 关键验证：出库单幂等重放验证通过，返回相同凭单号；MariaDB 账簿核查确认实际发生扣减
- 结果：**PASS**

### Step 7: 就诊闭环完成（07_ENCOUNTER_FINISHED）

- Encounter 更新：`encounterId: 5c14bf50-6c23-4b88-904d-7fbfa3197e9b`，最终状态：`status: finished`
- 结束时间戳记录：`endedAt: 2026-09-20T06:28:31.636Z`
- 结果：**PASS**

---

## 4. 经营机账实核对证据（MariaDB 实机复核）

在经营机（`154.8.237.187`）容器内对 MariaDB 账本执行直接实测核验：

1. **库存台账（Bin & Stock Ledger Entry）**：
   - 库房：`Stores - CLN`
   - 物料：`SYN-PARACETAMOL`
   - 期初入库：`MAT-STE-2026-00001`（+100.0 Nos，结存 100.0）
   - 调试测试：`MAT-STE-2026-00002`（-9.0 Nos，结存 91.0）
   - 异常复测：`MAT-STE-2026-00003`（-9.0 Nos，结存 82.0）
   - 完整冒烟测试：`MAT-STE-2026-00004`（-9.0 Nos，结存 73.0）
   - 在途仓（`Goods In Transit - CLN`）实际库存：`0.0`
2. **发票与收款台账（Sales Invoice & Payment Entry）**：
   - 发票：`ACC-SINV-2026-00004`，`docstatus: 1`，`status: 'Paid'`，`grand_total: 90.0`，`outstanding_amount: 0.0`
   - 收款：`ACC-PAY-2026-00003`，`docstatus: 1`，`paid_amount: 90.0`，明确关联并核销发票 `ACC-SINV-2026-00004`

---

## 5. 剩余风险与结论

1. **结论**：双机网络通道、跨机 8104 隧道、临床 Medplum 网关与经营 ERPNext 进销存开票全流程在合成测试数据下**完全跑通并获得真实证据支持**。
2. **剩余风险**：
   - `GO_LIVE_WITHHELD`：未经所有者单独书面授权，严禁开放公网端口或上线；
   - `SELF_HEAL_UNVERIFIED`：跨机隧道断线自动重连与自愈演练尚未执行；
   - `NO_PUBLIC_DNS_OR_PORTS_80_443`：生产域名与公网 80/443 保持阻断；
   - `MARLEY_DESK_ASSETS_UNBUILT`：Marley 前端资源尚未在容器内执行 `bench build`（不影响 REST API 调用）；
   - `2C4G_OOM_RISK`：双机均为 2 核约 4G 小机型，高并发下需注意资源防护。
