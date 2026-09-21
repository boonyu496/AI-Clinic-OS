# ACI-0252 合成诊所生命周期对齐非实施者独立复核报告

- 报告编号：`VR-025201`
- 工单编号：`ACI-0252`
- 实施主体：`cursor@host`（非复核者）
- 独立复核主体：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 时间：2026-09-21 07:55 GMT+8
- 部署基线 SHA：`44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`
- 仓库 HEAD SHA：`01fbf3bf6e61189aa83c7b2c5c240ee3aecd6382`
- 验证模式：`INTEGRATION / RUNTIME_INSPECTION`（真实临床机/经营机实机穿透核验）
- 证据等级：`REAL_DATABASE_AND_EXTERNAL_SYSTEM_INDEPENDENT_VERIFIED`（非 Mock，直连云端双机）
- **裁决结论：`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

---

## 0. 执行摘要

独立复核主体 `antigravity@host`（非实施者 `cursor@host`）严格遵循 `AGENTS.md` 宪法、`MULTI-AI-COLLABORATION-PROTOCOL.md` 及 `INDEPENDENT-REVIEW-PROTOCOL.md` 规范，对 ACI-0252 工单及其在现网环境中的实施结果执行了全链路、穿透式独立实机复核与对抗性负例探针测试。

复核确认：

1. **生命周期对齐事实**：在临床测试主机（`82.156.85.60`）Postgres 数据库中，`platform_tenant_registry` 与 `platform_clinic_registry` 已补齐 `CLN-PROD-001 / CLN-MAIN-001` 记录。诊所状态为 `ACTIVE`（`status_version=4`，`is_primary=true`），`binding_provenance` 为 `PLATFORM_VERIFIED`，绑定外部引用 `Organization/bcd953ee-f406-4785-b494-713756ea94f1` 与 ERP 公司 `Clinic`。
2. **生命周期审计完整**：`platform_clinic_lifecycle_audit_event` 记录了完整的 4 个状态跃迁事件（`TENANT_PRIMARY_CLINIC_CREATED` → `CLINIC_EXTERNAL_BINDINGS_RECORDED` → `CLINIC_EXTERNAL_BINDINGS_VERIFIED` → `CLINIC_ACTIVATE`），操作主体角色均为 `PLATFORM_ADMIN`，关联标识一致。
3. **外部系统引用确存**：Medplum 中 `Organization/bcd953ee-f406-4785-b494-713756ea94f1` 真实存在且有效（标识符匹配 `CLN-MAIN-001`）；经营机（`154.8.237.187`）ERPNext `erp.internal` 站点中 `Company` DocType 确存名为 `Clinic` 的公司记录。
4. **合成医师不变量零篡改**：`identity_user`（`02490000-...-0001`）、`identity_clinic_membership`、`identity_role_assignment`（`DOCTOR`）、`identity_qualification_projection`（`PHYSICIAN`）以及 `staff_mfa_totp`（`CONFIRMED`）均保持绑定 `CLN-PROD-001 / CLN-MAIN-001`，未发生任何改绑、重置或提权。
5. **对抗性门禁探针通过（Fail-Closed）**：
   - 未激活/未知诊所探针：`POST /v1/patients` 携带 `x-clinic-id: cln-unknown-001` 返回 **`HTTP 423 Locked`**（`CLINIC_NOT_OPERATIONAL`），运营门禁在鉴权前严格失败关闭。
   - 已激活作用域探针：同一请求携带 `x-clinic-id: CLN-MAIN-001` 无认证返回 **`HTTP 401 Unauthorized`**（`AUTHENTICATION_REQUIRED`），表明运营门禁已正常放行已激活诊所至认证层，未泄露内部错误，未创建 Patient。
   - 零患者写入验证：Medplum 中 Patient 与 Encounter 资源数量保持为 5，时间戳均为历史测试遗留，本轮零新增。
6. **治理与静态门禁**：四项受控脚本（`check-work-items`、`check-handoffs`、`check-governance`、`check-sensitive-logs`）、Prettier 格式检查及 `git diff --check` 全部 PASS；无凭据泄露。

技术独立复核结论为 **`PASS`**。工单状态推进至 `VALIDATED_CANDIDATE`，移交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁裁决。**不是** `E2E-VERIFIED`、**不是** `PRODUCTION-READY`，结论保持 `GO_LIVE_WITHHELD`。

---

## 1. 独立运行分层检查汇总表

| 检查项             | 检查命令 / 取证方式                                            | 结果     | 关键独立证据与事实                                                                              |
| :----------------- | :------------------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------- |
| **工单定义检查**   | `node .agents/scripts/check-work-items.mjs`                    | **PASS** | `CONSTRUCTION_WORK_ITEMS=PASS`；主客体分离合规                                                  |
| **交接链连续性**   | `node .agents/scripts/check-handoffs.mjs`                      | **PASS** | `HANDOFF_CONTINUITY=PASS`（tasks=125）                                                          |
| **Agent 治理**     | `node .agents/scripts/check-governance.mjs`                    | **PASS** | `AGENT_GOVERNANCE_CONSTRUCTION=PASS`（agents=13）                                               |
| **敏感日志扫描**   | `node .agents/scripts/check-sensitive-logs.mjs`                | **PASS** | `SENSITIVE_LOG_SCAN=PASS`；无口令/私钥/TOTP 泄露                                                |
| **Prettier 格式**  | `npx prettier --check <all-aci0252-files>`                     | **PASS** | 全部受影响文件格式一致                                                                          |
| **Git 空白标记**   | `git diff --check`                                             | **PASS** | 退出码 0，无空白符或冲突标记                                                                    |
| **租户注册实机**   | Postgres `SELECT * FROM platform_tenant_registry`              | **PASS** | `CLN-PROD-001`，`ACTIVE`，`status_version=2`                                                    |
| **诊所注册实机**   | Postgres `SELECT * FROM platform_clinic_registry`              | **PASS** | `CLN-MAIN-001`，`ACTIVE`，`status_version=4`，`PLATFORM_VERIFIED`                               |
| **生命周期审计**   | Postgres `SELECT * FROM platform_clinic_lifecycle_audit_event` | **PASS** | 4 条顺序审计记录完整，角色均为 `PLATFORM_ADMIN`                                                 |
| **Medplum 机构**   | Medplum `SELECT * FROM "Organization"`                         | **PASS** | `Organization/bcd953ee-f406-4785-b494-713756ea94f1` 确存                                        |
| **ERP 公司实体**   | ERPNext `frappe.get_all('Company')`                            | **PASS** | `[{'name': 'Clinic', 'company_name': 'Clinic'}]` 确存                                           |
| **医师不变量**     | Postgres `SELECT * FROM identity_*` & `staff_mfa_totp`         | **PASS** | `02490000-...-0001`、`CLN-PROD-001 / CLN-MAIN-001`、`DOCTOR`、`PHYSICIAN`、`CONFIRMED` 保持未动 |
| **未知诊所门禁**   | `curl POST /v1/patients -H 'x-clinic-id: cln-unknown-001'`     | **PASS** | **HTTP 423** `CLINIC_NOT_OPERATIONAL`（Fail-Closed 生效）                                       |
| **已激活诊所门禁** | `curl POST /v1/patients -H 'x-clinic-id: CLN-MAIN-001'`        | **PASS** | **HTTP 401** `AUTHENTICATION_REQUIRED`（放行至认证层拒绝）                                      |
| **零临床事实产生** | Medplum `SELECT count(*) FROM "Patient"` / `"Encounter"`       | **PASS** | 患者与就诊记录数量均为 5，时间戳均为历史数据，零污染                                            |
| **服务运行健康**   | `curl http://127.0.0.1:3001/health/live` & `/ready`            | **PASS** | 均为 HTTP 200；7 项就绪检查全部 ok / configured                                                 |

---

## 2. 详细核验事实与数据比对

### 2.1 数据库生命周期表真实性核验

- **租户表**（`platform_tenant_registry`）：
  - `tenant_id`: `CLN-PROD-001`
  - `status`: `ACTIVE`，`status_version`: `2`
  - `created_by`: `cursor@host`，`correlation_id`: `corr-aci0252-clinic-lifecycle`
- **诊所表**（`platform_clinic_registry`）：
  - `tenant_id`: `CLN-PROD-001`，`clinic_id`: `CLN-MAIN-001`
  - `is_primary`: `true`，`timezone`: `Asia/Shanghai`
  - `status`: `ACTIVE`，`status_version`: `4`
  - `binding_provenance`: `PLATFORM_VERIFIED`
  - `medplum_organization_ref`: `Organization/bcd953ee-f406-4785-b494-713756ea94f1`
  - `erp_company_ref`: `Clinic`
  - `bindings_verified_at`: `2026-09-20 15:40:36.943788+00`
- **生命周期审计事件表**（`platform_clinic_lifecycle_audit_event`）：
  1. `TENANT_PRIMARY_CLINIC_CREATED`（to: `PENDING_CONFIGURATION`）
  2. `CLINIC_EXTERNAL_BINDINGS_RECORDED`（subject: `external-bindings`）
  3. `CLINIC_EXTERNAL_BINDINGS_VERIFIED`（subject: `c44843c2...`）
  4. `CLINIC_ACTIVATE`（from: `PENDING_CONFIGURATION` -> to: `ACTIVE`）
     所有事件 actor_role 严格约束为 `PLATFORM_ADMIN`，无权限越界。

### 2.2 外部系统对应事实

- **Medplum Organization**：
  - 资源存在：`bcd953ee-f406-4785-b494-713756ea94f1`
  - 名称：`Synthetic clinic CLN-MAIN-001`
  - 标识符：`system: https://clinic.boonai.cn/clinic-id`，`value: CLN-MAIN-001`
  - `PractitionerRole` 资源总数为 0，既有引用 `PractitionerRole/02490000-0000-4000-8000-000000000010` 仍为 404，符合未创建声明。
- **ERPNext 经营机**：
  - 容器 `clinic-os-production-operations-erpnext-backend-1` 运行正常，8104 跨机隧道 `frappe.ping` 返回 `pong`。
  - 站点 `erp.internal` 确有公司 `Clinic`（`company_name: Clinic`）。

### 2.3 医师不变量与零患者副作用

- `identity_user`：`02490000-0000-4000-8000-000000000001`，`ACTIVE`，issuer 为 `https://clinic.boonai.cn/dex`。
- `identity_clinic_membership`：绑定 `CLN-PROD-001 / CLN-MAIN-001`，`ACTIVE`。
- `identity_role_assignment`：角色为 `DOCTOR`，`ACTIVE`。
- `identity_qualification_projection`：资格为 `PHYSICIAN`，`ACTIVE`。
- `staff_mfa_totp`：状态为 `CONFIRMED`，`confirmed_at: 2026-09-20 09:47:10.214169+00`，未被篡改。
- Patient 与 Encounter 资源在 Medplum 中无新增（保持历史 5 条，时间戳为 2026-09-20 06:06～06:28 UTC）。

### 2.4 对抗性请求探针验证

- **探针 1（非法/未知诊所）**：
  ```http
  POST /v1/patients
  x-tenant-id: cln-unknown-001
  x-clinic-id: cln-unknown-001
  idempotency-key: probe-unknown
  ```
  响应：**`HTTP 423 Locked`**
  ```json
  {
    "error": {
      "code": "CLINIC_NOT_OPERATIONAL",
      "message": "诊所尚未完成外部系统绑定与激活，业务写入已阻断。",
      "correlationId": "...",
      "retryable": false
    }
  }
  ```
- **探针 2（已激活合法诊所，但无认证凭据）**：
  ```http
  POST /v1/patients
  x-tenant-id: CLN-PROD-001
  x-clinic-id: CLN-MAIN-001
  idempotency-key: probe-activated
  ```
  响应：**`HTTP 401 Unauthorized`**
  ```json
  {
    "error": {
      "code": "AUTHENTICATION_REQUIRED",
      "message": "需要有效身份认证。",
      "correlationId": "...",
      "retryable": false
    }
  }
  ```
  证明运营门禁能够准确识别已激活诊所，并将其安全移交给身份认证模块，由认证模块实现无凭据阻断，未发生意外写入。

---

## 3. 未验证边界与剩余风险说明

1. **浏览器 P0 接诊未完成（UNVERIFIED）**：
   本工单（ACI-0252）仅负责合成作用域的生命周期记录对齐，未获得项目所有者关于恢复浏览器 P0 走查的授权，因此未进行浏览器端真实接诊操作。
2. **ERP UUID 映射与医师作用域差异（REMAINING_RISK）**：
   临床主机环境变量 `/etc/clinic-os/clinical.env` 中的 `CLINIC_ERP_TENANT_ID`（`7542a2df-3c37-4dd9-87ef-b5b350074b04`）与 `CLINIC_ERP_CLINIC_ID`（`ce7c181d-fa77-4e5a-bc13-6bb9a1830f94`）仍为旧 UUID，与医师作用域字符串 `CLN-PROD-001 / CLN-MAIN-001` 不一致。此项在后续收费与发药跨系统映射时可能触发阻断，属于已知未授权变更范围。
3. **Medplum 中 PractitionerRole 资源缺失**：
   `PractitionerRole/02490000-0000-4000-8000-000000000010` 目前仍返回 404，后续涉及需要临床平台医生角色的 FHIR 写入时需受控创建。
4. **网络安全与发布边界限制**：
   公网 DNS 保持未解析状态；公网 80/443 端口保持 DROP / HTTP 000；禁止 push；禁止用于真实患者数据。
5. **结论受限**：
   本次独立复核通过仅证明生命周期对齐事实成立，**不是** `E2E-VERIFIED`、**不是** `PRODUCTION-READY`，结论保持 **`GO_LIVE_WITHHELD`**。

---

## 4. 裁决结论与下一步建议

- **裁决结论**：**`PASS`**
- **工单流转状态**：`VALIDATED_CANDIDATE / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`
- **下一步动作**：
  1. 移交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁复审与最终验收。
  2. 所有者审阅通过后，可另行授权通过回环/SSH 隧道恢复 ACI-0251 阻断的 N3 浏览器登录后 P0 接诊走查。
  3. 严禁实施者自我验收，严禁未经授权执行浏览器 P0 重试或 push。
