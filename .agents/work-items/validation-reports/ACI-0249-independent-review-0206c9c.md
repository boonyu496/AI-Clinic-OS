# ACI-0249 候选提交（0206c9c）非实施者七步法隔离独立复核报告

- 报告编号：`VR-024902`
- 工单编号：[`ACI-0249`](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/ACI-0249.json)
- 实施主体：`cursor@host`（非复核者）
- 独立复核主体：`antigravity@host`（独立第三方复核）
- 审批主体：`project_owner@ai-clinic-os`
- 时间：2026-09-20 18:50 GMT+8
- 候选提交 SHA：`0206c9ce3864e37191483d7e37d41ae91243aab3`
- 父提交 SHA：`7b42cd04e52ca215aed8ab0108b0c8e0965bf44b`
- 隔离复核目录：`C:\Temp\clinic-aci0249-review-0206c9c`
- 证据等级：`EXACT_SHA_ISOLATED_CHECKOUT_AND_LIVE_FORENSIC_VERIFIED`
- **裁决结论：`FAIL / REQUEST_CHANGES`**

---

## 0. 裁决依据与前置核查

依据《非实施者独立复核操作规范与标准流程》（`INDEPENDENT-REVIEW-PROTOCOL.md`）七步法：

1. **隔离检出（PASS）**：在独立工作区 `C:\Temp\clinic-aci0249-review-0206c9c` 成功检出 detached HEAD `0206c9ce3864e37191483d7e37d41ae91243aab3`，验证 `git log -1 --pretty=format:"%P"` 为 `7b42cd04e52ca215aed8ab0108b0c8e0965bf44b`。
2. **前序阻断关闭（PASS）**：VR-024901 指出的前序阻断项已闭环：
   - P1-1（exact SHA）：已由实施者本地 commit `0206c9ce` 闭环；
   - P1-2（OIDC_AUDIENCE 漂移）：仓库 `infra/docker/production/compose.clinical.yml` 已同步为 `ai-clinic-doctor-web`，与主机运行时完全一致。
3. **差异代码规范检查（FAIL）**：
   - 运行 `git diff --check 7b42cd04..HEAD` 失败，在 3 个新建证据 Markdown 文件中发现 **10 处行尾空格（trailing whitespace）**；
   - 运行 Prettier 代码样式检查，发现 2 个文件存在格式排版告警。
   - 依据宪法与协议要求，**代码/文档格式与空白符门禁不妥协**，坚决判定 `FAIL / REQUEST_CHANGES`，不带病放行进入人类验收。

---

## 1. 独立运行分层测试与实机取证结果（PASS 项）

复核者在隔离环境中独立执行分层检查，并结合双机实测进行了对抗性取证：

| 检查项                 | 命令与取证目标                                           | 结果     | 关键事实 / 证据                                                                                                                                     |
| :--------------------- | :------------------------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| **工单与治理检查**     | `check-work-items`, `check-handoffs`, `check-governance` | **PASS** | `CONSTRUCTION_WORK_ITEMS=PASS`, `HANDOFF_CONTINUITY=PASS`（tasks=122）, `AGENT_GOVERNANCE_CONSTRUCTION=PASS`                                        |
| **BOM 目录校验**       | `validate-production-bom.mjs`                            | **PASS** | `ACI-0248 production BOM: PASS (software catalog only)`                                                                                             |
| **生产平台自动化测试** | `test:production-platform` (Vitest)                      | **PASS** | 2 files / 18 tests 100% 全部通过                                                                                                                    |
| **端口绑定实机核验**   | 临床机 `ss -lntp`                                        | **PASS** | Nginx 仅监听 `127.0.0.1:80/443/8080` 及容器网桥 `172.17.0.1/172.18.0.1:443`；`0.0.0.0:80/443` 完全不存在                                            |
| **仓库无凭据泄漏**     | Git 仓库 `dex.yaml.example`                              | **PASS** | 仅保留配置模板与 `enablePasswordDB: true`，无 `staticPasswords`，无密码/TOTP                                                                        |
| **主机凭据权限控制**   | 临床机 `/root/aci0249-synthetic-physician-login.txt`     | **PASS** | 权限严格为 `-rw-------`（`0600 root:root`）                                                                                                         |
| **Postgres 身份记录**  | 数据库 `clinic_integration` 实体表                       | **PASS** | `identity_user`（`02490000-0000-4000-8000-000000000001`，ACTIVE）；角色 `DOCTOR`；资格 `PHYSICIAN`；`staff_mfa_totp` 为 `CONFIRMED`（AES-GCM 加密） |
| **HTTPS 发现与公钥**   | Integration 容器内请求 Dex                               | **PASS** | 容器内 Node.js 成功拉取 `https://clinic.boonai.cn/dex/.well-known/openid-configuration`（issuer 匹配）与 JWKS 公钥（`keys_count=1`）                |
| **公网防线负例**       | 工作站探测双机公网应用口                                 | **PASS** | 80/443/8080/3001/5556/8104/3306 均为 `HTTP 000`（物理闭锁）；宝塔不存在；`clinic.boonai.cn` 未解析至双机                                            |
| **事实源无污染**       | Medplum 与 ERPNext MariaDB 水位                          | **PASS** | Medplum 5 位患者全为合成；ERP MariaDB 水位（SINV=4, PAY=3, STE=4, Bin=73.0）零漂移                                                                  |

---

## 2. 一次性返修清单（阻断项）

发现的所有问题属于文档与工件格式层级，业务逻辑与安全边界完全达标：

### 2.1 行尾空格（`git diff --check` 阻断）

以下 3 个文件包含 Markdown 双空格换行导致的行尾空格，Git diff-check 判定不通过：

1. [`.agents/work-items/evidence/ACI-0249-hostname-walkthrough.md`](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/evidence/ACI-0249-hostname-walkthrough.md)：第 3、4、5 行末尾空格；
2. [`.agents/work-items/evidence/ACI-0249-n3-loopback-walkthrough.md`](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/evidence/ACI-0249-n3-loopback-walkthrough.md)：第 3、4、5 行末尾空格；
3. [`.agents/work-items/evidence/ACI-0249-synthetic-staff-totp.md`](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/evidence/ACI-0249-synthetic-staff-totp.md)：第 3、4、5、14 行末尾空格。

### 2.2 Prettier 格式化告警

以下 2 个文件需要执行 Prettier 格式化写入：

1. [`.agents/work-items/agent-outputs/ACI-0249.json`](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/agent-outputs/ACI-0249.json)
2. [`.agents/work-items/evidence/ACI-0249-synthetic-staff-totp.md`](file:///d:/chengxu/Clinic%20Management%20System/.agents/work-items/evidence/ACI-0249-synthetic-staff-totp.md)

---

## 3. 下一步明确动作（实施者返修路径）

1. 由实施者 `cursor@host` 运行：
   ```powershell
   npx prettier --write .agents/work-items/agent-outputs/ACI-0249.json .agents/work-items/evidence/ACI-0249-synthetic-staff-totp.md .agents/work-items/evidence/ACI-0249-hostname-walkthrough.md .agents/work-items/evidence/ACI-0249-n3-loopback-walkthrough.md
   ```
   并在上述 3 个 Markdown 文件中清除尾随空格，确保 `git diff --check 7b42cd04..HEAD` 退出码为 0。
2. 提交为独立的修复 Commit（例如：`fix(platform): clear ACI-0249 whitespace and prettier gates`），生成新的 Candidate SHA（**禁止 push**）。
3. 移交独立复核者（`antigravity@host`）在隔离目录复验该新 Candidate SHA，即可直接出具 `VR-024903 PASS / AWAITING_HUMAN_GATE`，移交所有者最终验收。
