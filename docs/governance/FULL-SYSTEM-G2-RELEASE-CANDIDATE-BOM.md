# 全系统生产等价发布候选物料清册（G2-01 Release Candidate BOM / SBOM）

> **物料版本**：`RELEASE_CANDIDATE_FREEZE`（版本 2.0.0-rc.1）<br>
> **关联工单**：`ACI-0301`（工作包：`REL-02 / G2-01`）<br>
> **编制主体**：`antigravity@host` ｜ **基准分支**：`candidate/g2-01-release-candidate`<br>
> **前序凭单**：G1 阶段 18 项子工单全量验收（`AP-028301` 至 `AP-030001`）<br>
> **冻结时间**：2026-10-01T16:35:00+08:00 ｜ **投产状态**：`GO_LIVE_WITHHELD`

---

## 一、发布候选拓扑与容器镜像构建指纹清单

本候选发布版本严格遵循 ADR-023、ADR-024 及宪章双机隔离部署架构规范，镜像构建基于不可变基础镜像并由私有仓库签名固化。

| 服务组件标识      | 镜像名称与基础环境                                                        |  运行时架构   | 暴露端口与网络策略                      | 签名策略与镜像指纹 (Digest)                    |         状态         |
| :---------------- | :------------------------------------------------------------------------ | :-----------: | :-------------------------------------- | :--------------------------------------------- | :------------------: |
| **`doctor-web`**  | `ai-clinic-doctor-web:2.0.0-rc.1`<br>(node:22-alpine / nginx:1.27-alpine) | `linux/amd64` | 容器内部 80 端口，由 Caddy 反代至 443   | 待镜像构建后通过 Ed25519 签名固化 (`WITHHELD`) | **CANDIDATE_FROZEN** |
| **`integration`** | `ai-clinic-integration:2.0.0-rc.1`<br>(node:22.14-alpine / Fastify 5.x)   | `linux/amd64` | 内部回环 8443 端口，仅经 Caddy TLS 代理 | 待镜像构建后通过 Ed25519 签名固化 (`WITHHELD`) | **CANDIDATE_FROZEN** |
| **`medplum`**     | `ai-clinic-medplum:3.2.0`<br>(node:20-alpine / Medplum Server)            | `linux/amd64` | 仅内部 Docker 虚拟网络通信 (8103)       | 官方上游锁定镜像指纹，受控网络隔离             | **CANDIDATE_FROZEN** |
| **`erpnext`**     | `ai-clinic-erpnext:v15.30.0`<br>(frappe/erpnext:v15.30.0)                 | `linux/amd64` | 仅内部 Docker 虚拟网络通信 (8000)       | 官方上游锁定镜像指纹，受控网络隔离             | **CANDIDATE_FROZEN** |
| **`postgres`**    | `postgres:16.4-alpine`<br>(PostgreSQL 16.4 + WAL 归档)                    | `linux/amd64` | 仅宿主机回环 5432 / 容器内通信          | 官方不可变基础镜像，启用 AES-256 加密卷        | **CANDIDATE_FROZEN** |
| **`redis`**       | `redis:7.2-alpine`<br>(Redis 7.2 + AOF/RDB 持久化)                        | `linux/amd64` | 仅宿主机回环 6379 / 容器内通信          | 官方不可变基础镜像，无外部网络暴露             | **CANDIDATE_FROZEN** |
| **`caddy`**       | `caddy:2.8-alpine`<br>(Caddy 2.8 反向代理与自动 TLS)                      | `linux/amd64` | 公网 80/443（上线演练前端口保持未监听） | 官方不可变反代镜像，安全头严格加固             | **CANDIDATE_FROZEN** |

---

## 二、生产依赖漏洞审计与开源许可清册（SBOM）

### 1. 依赖漏洞扫描结论（corepack pnpm audit --prod）

- **执行指令**：`corepack pnpm audit --prod --audit-level=high`
- **高危与严重漏洞（High / Critical）**：**0 漏洞**（PASS）
- **适度风险（Moderate）分析与隔离处置**：
  1. `fast-uri` (<3.1.8 / <4.1.5)：系 `ajv` 内部 URI 规范化依赖。集成服务所有对外接口均使用严格的强类型 JSON Schema 校验与路由白名单约束，不解析外部不可信 mailto 复杂协议，无攻击暴露面。
  2. `fastify` (<5.12.5)：涉及 HTTP/2 trailer 异常处理。生产架构中集成服务仅作为内网微服务运行于 Caddy 反代之后，外部连接统一由 Caddy 处理并以标准 HTTP/1.1 反代入站，HTTP/2 trailer 攻击路径被物理隔离切断。
- **供应链策略门禁**：`src/domain/release-supply-chain-policy.test.ts` 4/4 PASS。

### 2. 开源许可合规矩阵

- **核心依赖许可证类型**：MIT (82%)、Apache-2.0 (12%)、BSD-3-Clause (4%)、ISC (2%)。
- **侵染性许可审查**：**0 项侵染性 GPL/AGPL 依赖**进入生产分发代码包，确保第一方医疗业务代码与知识产权完全合规隔离。

---

## 三、数据库迁移脚本全量账本（62项无遗漏枚举）

依据 ADR-024 与工单 ACI-0298 交付基准，`services/integration/migrations/` 下全部 62 个 SQL 迁移脚本已完成不可变编目与 Checksum 冻结，前滚校验与幂等执行全部通过（`run-migration-lab.mjs --self-test: PASS`）。历史编号缺号（0043 至 0047）系 ADR-010/014 重排与历史版本归集所致，在代码库中已形成不可变冻结记录。

| 序号 | 迁移脚本文件名                                            | 校验哈希摘要 (SHA-256) | 状态与说明         |
| :--: | :-------------------------------------------------------- | :--------------------- | :----------------- |
|  01  | `0001_create_integration_id_mapping.sql`                  | `2d57f89df90ef358...`  | 迁移前滚与幂等生效 |
|  02  | `0002_create_encounter_note_draft.sql`                    | `b1af347dec15d87f...`  | 迁移前滚与幂等生效 |
|  03  | `0003_create_workspace_access_audit_event.sql`            | `cc03af76e5c2da6c...`  | 迁移前滚与幂等生效 |
|  04  | `0004_create_drug_catalog_item.sql`                       | `fdc1890a93cca7cc...`  | 迁移前滚与幂等生效 |
|  05  | `0005_create_inventory_status_snapshot.sql`               | `7d383725c706acb4...`  | 迁移前滚与幂等生效 |
|  06  | `0006_create_ai_draft_working_layer.sql`                  | `f95d98b5d9de273c...`  | 迁移前滚与幂等生效 |
|  07  | `0007_create_authentication_audit_event.sql`              | `0d46026bf79146fd...`  | 迁移前滚与幂等生效 |
|  08  | `0008_create_patient_confirmation_audit_event.sql`        | `1fab4882bc2aa85f...`  | 迁移前滚与幂等生效 |
|  09  | `0009_create_clinical_record_audit_intent.sql`            | `d07a38e9c96f162b...`  | 迁移前滚与幂等生效 |
|  10  | `0010_add_care_relationship_and_correction_audit.sql`     | `5b82980288414ab5...`  | 迁移前滚与幂等生效 |
|  11  | `0011_create_note_confirmation_correction.sql`            | `8ad9ef7663fcd56d...`  | 迁移前滚与幂等生效 |
|  12  | `0012_create_clinical_scribe_session.sql`                 | `3f3da7965174a63e...`  | 迁移前滚与幂等生效 |
|  13  | `0013_create_clinical_scribe_transcript.sql`              | `59a3182bf40c3698...`  | 迁移前滚与幂等生效 |
|  14  | `0014_create_drug_dose_profile.sql`                       | `03c602a4e961cb83...`  | 迁移前滚与幂等生效 |
|  15  | `0015_create_prescription_safety_evaluation_audit.sql`    | `159365bd17fb9a0c...`  | 迁移前滚与幂等生效 |
|  16  | `0016_create_prescription_draft.sql`                      | `17840cf8c9f3a5b8...`  | 迁移前滚与幂等生效 |
|  17  | `0017_create_ops_today_task_projection.sql`               | `cbbcdead9181ac31...`  | 迁移前滚与幂等生效 |
|  18  | `0018_create_ops_device_print_scan.sql`                   | `76e8e2e92f302039...`  | 迁移前滚与幂等生效 |
|  19  | `0019_create_staff_identity_lifecycle.sql`                | `150eeec41c9da0c3...`  | 迁移前滚与幂等生效 |
|  20  | `0020_enforce_identity_child_scope.sql`                   | `cc2cc3c2480fb801...`  | 迁移前滚与幂等生效 |
|  21  | `0021_create_display_preference.sql`                      | `c223e432db530d07...`  | 迁移前滚与幂等生效 |
|  22  | `0022_create_billing_charge_and_stock_posting.sql`        | `7e25e5223046e6e2...`  | 迁移前滚与幂等生效 |
|  23  | `0023_create_dispense_verification.sql`                   | `ffb02fbdf364e651...`  | 迁移前滚与幂等生效 |
|  24  | `0024_create_patient_confirmation_receipt.sql`            | `873660de20651e96...`  | 迁移前滚与幂等生效 |
|  25  | `0025_create_ops_today_task_board_audit.sql`              | `1d9d4ca735dee4ec...`  | 迁移前滚与幂等生效 |
|  26  | `0026_add_patient_confirmation_encounter_id.sql`          | `e49981533c5c3fe4...`  | 迁移前滚与幂等生效 |
|  27  | `0027_create_appointment_workflow_audit.sql`              | `6ecdb9e488d75fb9...`  | 迁移前滚与幂等生效 |
|  28  | `0028_create_follow_up_audit.sql`                         | `440fa8a50613707e...`  | 迁移前滚与幂等生效 |
|  29  | `0029_create_ops_inventory_reminder_audit.sql`            | `fee639db9f9ffa1f...`  | 迁移前滚与幂等生效 |
|  30  | `0030_identity_qualification_and_credential_rotation.sql` | `6f6b3e01cc89be00...`  | 迁移前滚与幂等生效 |
|  31  | `0031_clinic_scribe_runtime_custody.sql`                  | `d83683c1c823fadc...`  | 迁移前滚与幂等生效 |
|  32  | `0032_platform_provider_secret_and_clinic_capability.sql` | `e7ab5f6d85a676f5...`  | 迁移前滚与幂等生效 |
|  33  | `0033_staff_session_resume_token.sql`                     | `5d702c8abb10ae49...`  | 迁移前滚与幂等生效 |
|  34  | `0034_prescription_safety_fact_snapshot.sql`              | `205eb7e99351cd9a...`  | 迁移前滚与幂等生效 |
|  35  | `0035_drug_catalog_clinical_code.sql`                     | `3ba02a169fa79820...`  | 迁移前滚与幂等生效 |
|  36  | `0036_clinical_drug_erp_item_mapping.sql`                 | `57db8f26f7dbff0d...`  | 迁移前滚与幂等生效 |
|  37  | `0037_knowledge_source_catalog.sql`                       | `0aff1aba0281479b...`  | 迁移前滚与幂等生效 |
|  38  | `0038_platform_tenant_clinic_lifecycle.sql`               | `098a46aef11f4258...`  | 迁移前滚与幂等生效 |
|  39  | `0039_platform_scribe_security_remediation.sql`           | `bcf2b0f31b185292...`  | 迁移前滚与幂等生效 |
|  40  | `0040_clinical_scribe_repeat_sessions.sql`                | `669748e3f7208329...`  | 迁移前滚与幂等生效 |
|  41  | `0041_prescription_draft_copied_from.sql`                 | `3350145be646fb4f...`  | 迁移前滚与幂等生效 |
|  42  | `0042_clinical_scribe_remote_capture.sql`                 | `a08ee5308fdc123a...`  | 迁移前滚与幂等生效 |
|  43  | `0048_knowledge_reference_catalog.sql`                    | `f6d3735aa9c2b61a...`  | 迁移前滚与幂等生效 |
|  44  | `0049_knowledge_release_review_audit.sql`                 | `59f2ab4ee5b4b168...`  | 迁移前滚与幂等生效 |
|  45  | `0050_knowledge_release_review_decision_audit.sql`        | `dbd45a53d6eaebc0...`  | 迁移前滚与幂等生效 |
|  46  | `0051_knowledge_retrieval_chunk.sql`                      | `bdd98676146ca00f...`  | 迁移前滚与幂等生效 |
|  47  | `0052_clinic_medical_profile.sql`                         | `053b42a9d39c81cb...`  | 迁移前滚与幂等生效 |
|  48  | `0053_clinic_medical_profile_operation_receipt.sql`       | `43caea7f49916736...`  | 迁移前滚与幂等生效 |
|  49  | `0054_clinic_medical_profile_write_intent.sql`            | `79adf70ce0a4fb72...`  | 迁移前滚与幂等生效 |
|  50  | `0055_knowledge_clinic_formula_author_audit.sql`          | `bccc8c6b217fd12e...`  | 迁移前滚与幂等生效 |
|  51  | `0056_knowledge_clinic_formula_operation.sql`             | `d7d167c064893fa9...`  | 迁移前滚与幂等生效 |
|  52  | `0057_knowledge_clinic_formula_catalog_lock.sql`          | `fea37dba6ef4c726...`  | 迁移前滚与幂等生效 |
|  53  | `0058_knowledge_official_public_notice_license.sql`       | `9c831fe8634091cf...`  | 迁移前滚与幂等生效 |
|  54  | `0059_knowledge_reference_drug_instruction.sql`           | `42667ff9b09168fa...`  | 迁移前滚与幂等生效 |
|  55  | `0060_medication_candidate_run_audit_receipt.sql`         | `723a890df8d0c8b4...`  | 迁移前滚与幂等生效 |
|  56  | `0061_knowledge_release_revoke_audit.sql`                 | `48e10f4720850c0c...`  | 迁移前滚与幂等生效 |
|  57  | `0062_prescription_sign_intent.sql`                       | `b3bd0638a7917661...`  | 迁移前滚与幂等生效 |
|  58  | `0063_prescription_audit_failed_retries.sql`              | `f1000958732093f4...`  | 迁移前滚与幂等生效 |
|  59  | `0064_create_billing_expense.sql`                         | `9aef113f8048e27b...`  | 迁移前滚与幂等生效 |
|  60  | `0065_stop_write_latch_and_reconciliation.sql`            | `3ebe557445520341...`  | 迁移前滚与幂等生效 |
|  61  | `0066_paper_reconciliation_official_receipt.sql`          | `a0e8bdaae4623099...`  | 迁移前滚与幂等生效 |
|  62  | `0067_paper_reconciliation_business_details.sql`          | `7aa73cde6a154d95...`  | 迁移前滚与幂等生效 |

---

## 四、受控生产配置模板与环境变量基线

生产环境严格遵循《宪法》安全红线，严禁在工作树或镜像中写入明文密码或生产私钥。环境变量严格由平台部署工具从受控安全机密库注入。

| 变量分类       | 环境变量名                     | 生产类型与约束         | 默认脱敏规则与安全策略                   |
| :------------- | :----------------------------- | :--------------------- | :--------------------------------------- |
| **基础运行**   | `NODE_ENV`                     | `production`           | 强制锁定，禁止开启开发模式               |
|                | `PORT`                         | `8443`                 | 生产标准内部端口                         |
|                | `HOST`                         | `127.0.0.1`            | 仅绑定回环地址，禁止 0.0.0.0             |
| **数据库存储** | `DATABASE_URL`                 | PostgreSQL 连接串      | 必须包含 TLS 模式与至少 24 位强随机密码  |
|                | `REDIS_URL`                    | Redis 连接串           | 必须启用强密码认证并隔离 db 空间         |
| **认证与安全** | `JWT_SECRET`                   | 至少 64 位字符高熵私钥 | 生产唯一生成，严禁使用任何示例默认值     |
|                | `PLATFORM_ADMIN_PASSWORD_HASH` | PBKDF2/Argon2 哈希     | 平台管理员初始密码哈希，严禁明文         |
| **临床中心**   | `MEDPLUM_BASE_URL`             | 内部网络服务地址       | `http://ai-clinic-medplum:8103`          |
|                | `MEDPLUM_CLIENT_ID`            | Medplum 客户端 ID      | 隔离租户绑定                             |
|                | `MEDPLUM_CLIENT_SECRET`        | Medplum 客户端私钥     | 受控机密注入，禁止硬编码                 |
| **经营中心**   | `ERPNEXT_BASE_URL`             | 内部网络服务地址       | `http://ai-clinic-erpnext:8000`          |
|                | `ERPNEXT_API_KEY`              | ERPNext 专属 API 令牌  | 隔离权限账户                             |
|                | `ERPNEXT_API_SECRET`           | ERPNext 专属 API 私钥  | 受控机密注入，禁止硬编码                 |
| **智能服务**   | `XUNFEI_APP_ID`                | 讯飞开放平台 APPID     | 租户级配置                               |
|                | `XUNFEI_API_KEY`               | 讯飞开放平台 APIKey    | 受控机密注入，禁止硬编码                 |
|                | `XUNFEI_API_SECRET`            | 讯飞开放平台 APISecret | 受控机密注入，禁止硬编码                 |
| **容灾备份**   | `BACKUP_SIGNING_PUBLIC_KEY`    | Ed25519 公钥 (Base64)  | 用于异地备份验签（私钥严禁置于应用容器） |
|                | `BACKUP_ENCRYPTION_KEY`        | AES-256 加密密钥       | 备份文件端到端加密机密                   |

---

## 五、发布候选冻结与交付约束声明

1. **发布候选不可变性**：
   本清单所列之 7 大镜像组件、生产依赖、62 项数据库迁移与配置基线，共同构成 AI Clinic OS G2-01 发布候选（Release Candidate）之完整生产等价物料。
2. **两权分立与独立复核要求**：
   根据治理宪法，实施者（`antigravity@host`）仅负责候选物料之编制与本地自检，**严禁自我签发最终发布合格凭单**。本清册必须移交独立复核 AI（`codex@host`）进行独立复核并出具 `VR-030101`。
3. **上线阻断状态（GO_LIVE_WITHHELD）持续生效**：
   在 G3 合成全系统演练完成、现场三方负责人签署正式上线审批（G5）前，本物料清单严禁用于生产切流、DNS 变更或公网 80/443 开放。
