# ACI-0249 非实施者独立预审与双机实机取证报告（未冻结工作树）

- 报告编号：`VR-024901`
- 工单编号：[`ACI-0249`](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/ACI-0249.json)
- 实施主体：`cursor@host`（非复核者）
- 独立复核主体：`antigravity@host`（独立第三方复核）
- 审批主体：`project_owner@ai-clinic-os`
- 时间：2026-09-20 18:15 GMT+8
- 被审基线：`7b42cd04e52ca215aed8ab0108b0c8e0965bf44b`（本地 `main` HEAD）
- 被审状态：工作树未提交候选（Uncommitted Working Tree）
- 证据等级：`LIVE_FORENSIC_VERIFIED_BUT_UNCOMMITTED`
- **裁决结论：`FAIL / REQUEST_CHANGES (PRE-FLIGHT / UNCOMMITTED_CANDIDATE)`**

---

## 0. 裁决原因与底线原则

依据《非实施者独立复核操作规范与标准流程》（`INDEPENDENT-REVIEW-PROTOCOL.md`）第 0.2 节与第 1.2 节：

> **固定被审对象**：复核只认 Git 提交树上的具体节点（exact Candidate SHA 与 Parent SHA）。不复核未固化的工作树，不复核模糊的分支 HEAD。严禁在脏的共享工作树直接切换分支或修改候选代码；不得由复核者代为提交候选。

当前工单 ACI-0249 候选变更保留在本地工作树中尚未进行本地 Git commit，缺失固定的 40 位 exact Candidate SHA。因此，按照宪法及协议门禁，**正式独立复核无法在隔离干净目录闭环，不得签发 `PASS / AWAITING_HUMAN_GATE`，工单保持 `AWAITING_VALIDATION / GO_LIVE_WITHHELD`**。

同时，复核者通过实机穿透取证，对实施者 `cursor@host` 声称的主机侧事实逐项进行了对抗性验证与审计，详见下文。

---

## 1. 实机独立穿透取证（已确认通过的真实事实）

复核者通过工作站独立物理路由与专用公私钥通道，对临床机（`82.156.85.60`）与经营机（`154.8.237.187`）进行了多维度实机取证：

### 1.1 临床机端口绑定与 Nginx 隔离（PASS）

- `ss -lntp` 实测核验：
  - `nginx` 仅监听 `127.0.0.1:80`、`127.0.0.1:443`、`127.0.0.1:8080`，以及内部 Docker 网桥 `172.17.0.1:443`、`172.18.0.1:443`；
  - **`0.0.0.0:80`、`0.0.0.0:443`、`0.0.0.0:8080` 及 IPv6 全网监听 `[::]:80/443` 完全不存在**；
  - 默认欢迎页已被彻底删除，当前仅激活 `/etc/nginx/sites-available/clinic-os-loopback`。
- 回环 TLS 证书 `/etc/clinic-os/loopback-tls/` 权限实测为 `0700`（所有者 root:root），私钥为 `0600`。

### 1.2 凭据防外泄与仓库无密码（PASS）

- 仓库 `infra/docker/production/dex.yaml.example` 实测确认：**无 `staticPasswords` 字段**，无明文密码，无 bcrypt hash，无 TOTP 种子。
- 临床机主机侧：明文口令与 TOTP 种子仅存在于 `/root/aci0249-synthetic-physician-login.txt`，权限严格收紧为 `-rw-------`（`0600`，root:root）。
- 生产环境 Dex 运行时通过模板挂载使用 `$DEX_*` 环境变量，仅在目标主机 `/etc/clinic-os/production/dex.yaml.example` 注入合成医师 bcrypt hash。

### 1.3 Postgres 身份领域事实唯一源（PASS）

独立直连 Integration 数据库（`clinic_integration`）查询证实：

- `identity_user`：用户 ID `02490000-0000-4000-8000-000000000001`，状态 `ACTIVE`，issuer 严格指向 `https://clinic.boonai.cn/dex`；
- `identity_clinic_membership`：租户严格限制为 `CLN-PROD-001`，诊所 `CLN-MAIN-001`，状态 `ACTIVE`；
- `identity_role_assignment`：角色为 `DOCTOR`，状态 `ACTIVE`；
- `identity_qualification_projection`：执业资格为 `PHYSICIAN`，关联 `PractitionerRole/02490000-0000-4000-8000-000000000010`；
- `staff_mfa_totp`：状态为 **`CONFIRMED`**，`secret_ciphertext`、`secret_iv`、`secret_auth_tag` 均由 AES-GCM 算法加密存储。

### 1.4 Integration 容器经 HTTPS 发现 Dex（PASS）

- 在 `clinic-os-production-clinical-integration-1` 容器内通过 Node.js HTTPS 请求 `https://clinic.boonai.cn/dex/.well-known/openid-configuration`，成功返回 `issuer: https://clinic.boonai.cn/dex`（200 OK）；
- 请求 `https://clinic.boonai.cn/dex/keys` 成功拉取签名公钥（keys count = 1）；
- `/health/live` 与 `/health/ready` 返回 200 OK，所有 7 项就绪子检查全部通过。

### 1.5 公网安全防线对抗性负例（PASS）

- 从工作站外部探测：
  - `82.156.85.60:80` -> HTTP 000（DROP）
  - `82.156.85.60:443` -> HTTP 000（DROP）
  - `82.156.85.60:8080` -> HTTP 000（DROP）
  - `82.156.85.60:3001` -> HTTP 000（DROP）
  - `82.156.85.60:5556` -> HTTP 000（DROP）
  - `154.8.237.187:80` -> HTTP 000（DROP）
  - `154.8.237.187:443` -> HTTP 000（DROP）
  - `154.8.237.187:8104` -> HTTP 000（DROP）
  - `154.8.237.187:3306` -> HTTP 000（DROP）
- 宝塔面板在两机均完全不存在。
- 生产域名 `clinic.boonai.cn` 未解析至双机 IP。

### 1.6 临床与经营事实唯一源未被污染（PASS）

- Medplum 数据库实测核查：`Patient` 表总计 5 条记录，100% 符合 `合成患者-*` 规则，真实患者数为 0。
- 经营机 MariaDB 账本水位实测核查：
  - `tabSales Invoice`：4（最新 `ACC-SINV-2026-00004`）
  - `tabPayment Entry`：3（最新 `ACC-PAY-2026-00003`）
  - `tabStock Entry`：4（最新 `MAT-STE-2026-00004`）
  - `tabBin`（Stores - CLN）：实际结存 `73.0`，在途仓为 `0.0`
  - 走查期间业务账本零漂移、零幽灵单据。

---

## 2. 一次性返修清单（阻断项）

### P1-1：缺失 exact Candidate SHA，正式独立复核前置门禁未满足

- **现象**：工单 ACI-0249 候选物料保留在工作树中未提交，HEAD 仍为基线 `7b42cd04`。
- **后果**：违反《独立复核协议》第 0.2 节关于被审对象不可变的要求，无法在干净隔离目录进行 SHA 固化验证。
- **最小修复边界**：由实施者或经项目所有者明确授权将 ACI-0249 候选物料提交到本地 Git（严禁 push），生成确定性的 40 位 Candidate SHA 与 Parent SHA。

### P1-2：仓库 Compose 模板与主机运行时 OIDC_AUDIENCE 存在配置漂移

- **现象**：临床机主机 `/etc/clinic-os/production/compose.clinical.yml` 中的 Integration 已调整为 `OIDC_AUDIENCE=ai-clinic-doctor-web`，而仓库候选物料中的 `infra/docker/production/compose.clinical.yml` 仍为 `ai-clinic-integration`。
- **后果**：未来若重新部署仓库物料，会导致 Doctor Web 签发的 JWT 无法通过 Integration 的 audience 校验。
- **最小修复边界**：在提交候选前，将仓库中 `infra/docker/production/compose.clinical.yml` 的 `OIDC_AUDIENCE` 同步更新为 `ai-clinic-doctor-web`。

---

## 3. 下一步行动建议

1. **项目所有者授权提交**：请项目所有者审核本预审报告，明确授权将 ACI-0249 候选物料及 OIDC_AUDIENCE 修正合入本地 Git（禁止 push），产生 exact Candidate SHA。
2. **正式隔离复核**：由独立复核者（`antigravity@host`）在临时干净工作目录检出该 Candidate SHA，运行全套 7 步独立复核协议，出具正式 `VR-024902 PASS / AWAITING_HUMAN_GATE` 报告。
3. **人类门禁审批**：项目所有者签署最终验收记录（`AP-024901`）。
