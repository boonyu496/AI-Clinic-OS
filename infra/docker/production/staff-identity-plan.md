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

## 5. ACI-0283 受控初始化与原操作恢复（R6-F02/F03/F05 返修）

本脚本仅初始化**新的专属平台身份**，不轮换、晋升或复活已存在的员工身份。重复运行先核对原操作审计回执，已提交则不重新签发口令；现有账号的轮换、版本更新、会话撤销与权限变更走现有员工生命周期合同。本规范不改变 ADR-039、MFA、临床权限隔离或最终审批门禁。

### 5.1 可信身份和前置条件

- 宿主机安装 Node.js、Python3 + bcrypt/PyYAML、OpenSSL、flock、Docker Compose/psql；从本次候选构建 Integration（`pnpm --filter @ai-clinic/integration build`），验证器固定取同仓库 `services/integration/dist/adapters/oidc/platform-admin-bootstrap-proof.js`，缺失即失败关闭。
- 操作者在受控 IdP 完成 Authorization Code + PKCE，取得该专属账号的短期 ID token。用宿主机专属用户拥有的普通 **0600** 文件注入 `PLATFORM_ADMIN_ID_TOKEN_FILE`，拒绝符号链接与超长文件；不把 JWT 放进命令行、Git、证据或普通日志。token 须由配置的 HTTPS issuer 签名，匹配 client/audience、有效期、准确 `sub`、目标邮箱及签名的 `email_verified=true`。
- `PLATFORM_ADMIN_SUBJECT` 必须取自上述已验证 token，不猜 Dex userID，不依赖 `PLATFORM_ADMIN_SUBJECT_VERIFIED` 或自造 JSON proof。生产代码不识别 TEST/PROBE/REVIEW 变量、特殊 sub 前缀及标记文件。MFA/TOTP 当次服务器验证仍是登录与会话合同要求，JWT 身份自检不能代替 MFA 实机验收。
- 新 IdP 账号尚未建立时，所有者授权的操作者可先用 `CONFIG_ONLY=true` 准备配置与受限凭据，随后受控重载 Dex 并完成真实登录取证；CONFIG_ONLY 不绑定数据库身份或授予权限。它使用独立 `config-only.json`，重复准备不换口令；后续运行仍须真实签名 token。已有 IdP 账号应由操作者明确确认是新的专属平台身份，禁止用员工账号绕过新身份要求。

### 5.2 持久状态、事务和重试

- 默认凭据路径为 `/var/lib/clinic-os/platform-admin-bootstrap/credentials`，状态目录为其父目录下 `.platform-admin-bootstrap-state`。状态目录必须由执行用户拥有且 **0700**，journal/备份/私有诊断为 **0600**；凭据、token、配置秘密及私有诊断均不归档入仓库。设置自定义路径时必须仍在受控主机秘密目录中。
- 每台管理同一 Dex/Integration 的宿主机使用**唯一、固定 STATE_DIRECTORY**。不得通过换目录、删除 journal 或换操作键绕过待恢复操作。宿主机 flock 串行化整个配置/数据库/恢复过程；数据库事务内 advisory lock 与唯一约束保护身份及审计写入。
- journal 在修改文件前原子落盘并 fsync，保存稳定 `operation_id`、绑定配置 hash、原件 hash/权限及阶段；不保存口令或 token。身份、membership、平台角色与同一操作 UUID 的审计事件在单一事务内提交。已有身份在变更 IdP 凭据前先只读拒绝，事务再次校验防止竞态；未来生效、过期、停用或临床身份不能被初始化脚本恢复。
- `COMMITTED`：正常提交或从数据库中原审计 UUID + actor/scope/correlation/resource hash 完整回执确认提交；保留新凭据，重复运行只读核对，不产生第二次身份/口令/审计。
- `ROLLED_BACK`：SQL 明确失败（psql ON_ERROR_STOP exit 3）且审计查询成功证明原事务未提交，或尚未开始 SQL；原文件和原运行配置全部恢复成功才报告该状态。可用相同参数、原 journal/操作键重新运行，不凭空创建新键。
- `OUTCOME_UNKNOWN` / `SQL_STARTED`：断线、超时、信号或审计不可查时不猜回滚；保留新凭据及备份，重跑仅核对原操作回执。查询仍不可用或不能证明提交则保持阻断；不能删材料或盲目重发。必要时由受控操作者核对数据库事务与原审计链，不把“查不到”单独当作明确失败。
- `NEEDS_RECOVERY`：原件复制、权限恢复或容器恢复失败，保留备份和私有诊断。修复宿主机/容器故障后用相同参数重跑，完成恢复并退出非零、落为 ROLLED_BACK；再一次运行才允许原操作重新尝试。PREPARED/FILES_WRITTEN/RELOAD_STARTED 中断也先恢复再退出，恢复调用使用 `--force-recreate --wait`，不吞掉失败。
- `BOOTSTRAP_BUSY`、绑定 hash 冲突、试图换 `BOOTSTRAP_OPERATION_ID` 或已提交但审计无法确认均失败关闭。每个 journal 只管理一个身份装配生命周期；需要另一专属账号时先由所有者受控归档已完成状态并明确新操作范围，不能覆盖未完成状态。

### 5.3 实施验证与尚未验证边界

本次测试使用本机隔离 PostgreSQL 16 数据库、真实 HTTPS/JWKS 和临时 RSA 签名合成 IdP。Compose 重启通过测试适配器模拟，不能宣称真实 Dex/PKCE/TOTP、真实容器恢复、Provider/KMS 或浏览器 E2E 已验证。独立复核须沿用 VR-028306/028307 的 R6-F01～F05 固定矩阵，依据原始证据决定关闭状态；实施方不签独立 PASS，AP-028301 仍待独立通过后交所有者。

本机合成事务验证器位于 `infra/operations/pre-pilot-gates/test-platform-admin-bootstrap.py`，参数 `--workspace <候选树> --postgres-root <隔离PG目录>`。它要求该目录内 `runtime/usr/lib/postgresql/16/bin`、仅本地 Unix socket 的 `socket`（55438）及专属测试角色 `clinic_int`；只在专属测试实例执行，创建/删除自己的合成数据库。验证器不负责启动或安装数据库，不接触云主机或真实身份数据。按 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 区分单测、真实数据库、模拟容器和实机证据。

### 5.4 平台管理员自身 MFA（AP-028301-E02）

`PLATFORM_ADMIN` 可通过既有 `/v1/staff-identity/mfa/totp/setup` 与 `/confirm` 为**自身**绑定/确认 TOTP；`MFA_TOTP_MANAGE` 使用已验证 principal 的 ID 和确切 membership scope，保留原授权、加密和审计检查，不接受调用者指定他人身份。本次补齐该角色在权限目录中的遗漏，API/数据库模型不变，不添加临床资格或临床动作权限。

同一平台身份、同一 scope 的 MFA 设置、确认、缺码/错码拒绝与正确码会话须作为一条证据链。医生 MFA 通过只证明医生链路。审计失败须失败关闭，跨 scope 仍禁止。代码/路由自测不能替代云端实测或独立复核；部署与 MFA 登记须按独立受控授权执行。
