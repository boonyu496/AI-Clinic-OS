# T-01 生产员工身份规划（ACI-0248 / 北京临床机 Dex）

状态：`DRAFT / HOST_SYNTHETIC_PHYSICIAN_PROVISIONED / GO_LIVE_WITHHELD`
复用 ACI-0198 生产 Dex 模板约束：OIDC Authorization Code + PKCE、HTTPS issuer、服务器校验 TOTP。实验室 `staticPasswords` 与合成医生口令 **不得**拷入本规划。真实邮箱、手机号、口令、TOTP 种子 **MUST NOT** 入库。

2026-09-20 所有者授权后，临床机已开通合成医师 `physician-01@clinic.local` 与已确认 TOTP。明文口令与 TOTP 种子只在主机 `/root/aci0249-synthetic-physician-login.txt`（0600）。仓库 Dex 示例仍无 `staticPasswords`。这不是 live 真实员工，不是浏览器 P0 E2E，不是 `PRODUCTION-READY`。

## 1. IdP 拓扑

| 项         | 规划值                                                                          | 现状          |
| ---------- | ------------------------------------------------------------------------------- | ------------- |
| Issuer     | `https://clinic.boonai.cn/dex`                                                  | DNS WITHHELD  |
| 运行位置   | 临床机 Compose `dex` 服务                                                       | 未装配        |
| 存储       | 临床机 `integration-postgres` 内独立 Dex 数据库/角色；TLS verify-full + 固定 CA | 占位符        |
| Client     | 公共 PKCE 客户端 `ai-clinic-doctor-web`                                         | 无真实 secret |
| MFA        | 首次生产登录必须服务器校验 TOTP；SMS 不得作为唯一 MFA                           | 软件已有门禁  |
| 实验室 Dex | 禁止复用 `dex.integration-lab.yaml`                                             | 已分文件      |

长期成都 VPC Dex 模板仍在 `infra/docker/dex.production.yaml.example`。D-02-B 过渡把同一份约束落到临床机 `dex.yaml.example`，issuer 不变。未改 DNS 前不要对公网签发该 issuer。

Compose 必须注入 `DEX_POSTGRES_DATABASE/USER/PASSWORD/HOST` 与 `DEX_OIDC_CLIENT_ID`；初始化脚本只创建隔离数据库和最小登录角色。PostgreSQL 服务器证书 SAN 必须包含 `integration-postgres`，Dex 用固定 CA 做 `verify-full`。Integration 的 `MFA_ENCRYPTION_KEY_HEX` 为空时 TOTP 建立失败关闭，真实值只能存在于主机 secret 管理路径。

## 2. 员工名册（占位，非真实账号）

D-01：1 名医生 + 可选 1 名护士；SOLO 时医生可兼任管理员，但护士 **不得**获得医师资格。

| 岗位占位        | 角色          | 资格                                   | TOTP | 账号占位                    |
| --------------- | ------------- | -------------------------------------- | ---- | --------------------------- |
| physician-01    | PHYSICIAN     | 本诊所执业资格须 `verifyQualification` | 必填 | `physician-01@clinic.local` |
| nurse-01        | NURSE（可选） | 不得授予 PHYSICIAN                     | 必填 | `nurse-01@clinic.local`     |
| clinic-admin-01 | CLINIC_ADMIN  | 可与医师同一自然人兼任                 | 必填 | `admin-01@clinic.local`     |

### 2.1 平台管理账号（PLATFORM_ADMIN）规格与受控装配规范（CONF-05 规范，实机运行待验证）

根据 ADR-031 / ADR-039 与发布范围账本 CONF-05 规范要求，平台管理员为系统级超级管理角色，具有独立的身份与安全边界（当前完成本地契约自检，实机运行时装配仍处于 REAL_RUNTIME_UNVERIFIED 状态，待现场装配验证）：

| 属性                  | 规划要求与安全基线                                                                                                                                    |
| :-------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **专有角色**          | `PLATFORM_ADMIN`（不占用诊所医生或护士配额）                                                                                                          |
| **临床权限隔离**      | **强行阻断**：严禁授予 `PHYSICIAN` 或 `NURSE` 资格；访问患者检索/病历等临床接口 100% 拒绝返回 403 `CLINICAL_ACCESS_FORBIDDEN`                         |
| **核心管理职责**      | 租户与主诊所开通（`POST /v1/platform-admin/tenants`）、外部系统绑定核验（Medplum Org / ERP Company）、诊所激活/暂停/恢复、外部 Provider 密钥安全托管  |
| **Provider 密钥托管** | 科大讯飞 ASR、国内 DeepSeek LLM 密钥经 `providerSecretCustody`（AES-256-GCM 封装）加密持久化；密钥严禁明文入表或进入普通控制台日志                    |
| **装配执行规范**      | 使用受控初始化装配脚本 `provision-platform-admin.sh`；口令与密钥材料仅在宿主机通过安全环境变量注入或生成至 0600 本地临时凭证文件，严禁提交至 Git 仓库 |
| **Dex OIDC/MFA 契约** | 必须由 Dex 发行带 `sub` 声明的合规 JWT，经 Integration `/v1/staff-identity/sessions` 解析验证 `workspaceRole === "PLATFORM_ADMIN"`                    |

开通顺序（人类在生产 IdP 执行，本工单不执行）：

1. 空库起步后开通诊所 tenant/clinic。
2. 创建 Dex 用户（无静态口令文件入库）。
3. 绑定角色与资格；护士禁止医师动作。
4. 员工首次登录完成 TOTP 登记；仅“已绑定”标记不能代替当次校验。
5. 会话撤销与账号禁用走现有 Integration 契约。

## 3. 密钥轮换

沿用 `CREDENTIAL_ROTATE`：只登记 Medplum client、ERP API、Dex OIDC、Postgres 角色的**版本号**。请求体与本文件都不得携带密钥材料。轮换后旧版本进入 `ROTATING` → `REVOKED` → `DESTROYED`。源码与普通日志禁止作为密钥来源。

云控制台子账号虚拟 MFA 与员工应用 TOTP 分开保管。恢复码只留离线，不进 git。

## 4. 失败关闭

- 实验室 static password 出现在生产 Dex 配置 → 拒绝
- 真实 secretValue 写入装配记录 → `SECRET_MATERIAL_FORBIDDEN`
- MFA 关闭或仅 SMS → 拒绝
- 护士被授予 PHYSICIAN → 拒绝（既有授权规则，本规划不放宽）
