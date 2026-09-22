# 全仓环境变量与配置模板审计报告（Environment Templates Audit Report）

- 工单关联：`ACI-0265`
- 审计主体：`antigravity@host`
- 审计时间：2026-09-22 23:36 +08:00
- 审计范围：7 份已入库环境模板 + 1 份 .gitignore 前端生产构建配置文件
- 审计结果：**PASS（零敏感凭据泄漏，全模板隔离合规）**

---

## 一、审计对象清单

### 1. 已入库环境模板（7 份）

| 序号 | 模板文件路径 | 目标场景 | 敏感信息保护状态 | 关键安全特性 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `.env.example` | 本地单机开发/全量基线 | ✅ 合规（占位/空值） | 显式警告“Never reuse these credentials”，所有生产密钥变量留空 |
| 2 | `infra/docker/production/clinical.env.example` | 生产环境临床主机 Compose 模板 | ✅ 合规（留空需生成） | 要求在主机使用 `openssl rand -hex 32` 生成，严禁入库 |
| 3 | `infra/docker/production/operations.env.example` | 生产环境运营主机 Frappe 模板 | ✅ 合规（留空） | 数据库/Redis 密码均为空占位，镜像需按 sha256 钉扎 |
| 4 | `infra/docker/production/tunnel.env.example` | 生产跨机持久 SSH 隧道模板 | ✅ 合规（占位） | 仅包含主机内部 IP/域名指引，无秘钥字段 |
| 5 | `infra/docker/cloud-test.env.example` | 北京合成云测试主机模板 | ✅ 合规（留空需生成） | 服务端包裹密钥留空，ERP 分离角色 API 密钥留空 |
| 6 | `infra/docker/integration-lab.env.example` | 本地集成实验室容器模板 | ✅ 合规（本地占位） | 使用统一 `change-me-local-only-*` 占位，显式禁止跨环境复用 |
| 7 | `infra/docker/erpnext-lab.env.example` | 本地 ERPNext 实验室容器模板 | ✅ 合规（本地占位） | 使用统一 `change-me-local-only-*` 占位，显式禁止跨环境复用 |

### 2. .gitignore 排除的前端构建配置文件（1 份补充覆盖）

| 序号 | 配置文件路径 | 目标场景 | 敏感信息保护状态 | 关键安全特性 |
| :--- | :--- | :--- | :--- | :--- |
| 8 | `apps/doctor-web/.env.production` | 医生端前端生产构建配置（被 `.env.*` 忽略） | ✅ 合规（无秘钥） | 仅包含 Public OIDC 端点，无 client secret，符合 PKCE 规范 |

---

## 二、专项审查维度与结果

### 1. 凭据与私钥泄漏排查（Zero Leakage Check）
- **核查规则**：检查各模板是否存在真实 JWT Secret、API Key、数据库正式口令或 SSH/TLS 私钥。
- **核查结果**：**PASS**。全仓模板中所有可能涉及密码、私钥、Token 的字段（如 `CLINIC_POSTGRES_PASSWORD`, `DEEPSEEK_API_KEY`, `MFA_ENCRYPTION_KEY_HEX`, `ERPNEXT_API_SECRET`）均为**空值**或显式标记为 **`change-me-local-only*`** 本地占位符。

### 2. 前后端变量边界与公私钥隔离（Public vs Private Boundary）
- **核查规则**：`VITE_*` 环境变量会被 Vite 打包进静态前端 JS bundle，严禁出现服务端凭据。
- **核查结果**：**PASS**。
  - `apps/doctor-web/.env.production` 及 `.env.example` 中的 `VITE_*` 变量仅包含 OIDC Issuer、Client ID、授权端点与重定向 URI；
  - 医生端采用 OIDC Authorization Code Flow + PKCE 模式，前端无 Client Secret，满足 OAuth 2.1 / OIDC 核心安全规范。

### 3. 生产与测试环境命名与作用域对齐
- **核查规则**：核对生产 Compose 模板与开发环境关键变量名是否语义对齐。
- **核查结果**：**PASS**。
  - 临床机 Compose 映射至 Integration 服务的变量完全对应（`PROD_PUBLIC_ORIGIN`, `PROD_OIDC_ISSUER`, `DEX_POSTGRES_*`, `MEDPLUM_*`, `ERPNEXT_*`）；
  - 作用域参数（`CLINIC_ERP_TENANT_ID`, `CLINIC_ERP_CLINIC_ID`）在生产模板中显式保留，防止跨诊所数据混淆。

---

## 三、治理结论

7 份已入库环境模板与 1 份 gitignore 前端构建文件均符合仓库《安全与隐私宪章》要求，注释规范、占位安全、边界清晰，具备向生产环境安全复制配置的前置条件。
