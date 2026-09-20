# 独立复核报告：ACI-0249 北京双机真实浏览器走查与医师身份配置（第 3 轮复核，VR-024903）

- **报告编号**：`VR-024903`
- **复核工单**：`ACI-0249`
- **候选 Commit**：`0721db852fcbb365e1a8b55895214ecf87f3dc10`
- **父级 Commit**：`0206c9ce3864e37191483d7e37d41ae91243aab3`
- **基线 Commit**：`7b42cd04e52ca215aed8ab0108b0c8e0965bf44b`
- **实施主体**：`cursor@host`
- **独立复核主体**：`antigravity@host`
- **最终批准主体**：`project_owner@ai-clinic-os`
- **隔离工作区**：`C:\Temp\clinic-aci0249-review-0721db8`
- **复核模式**：`ISOLATED_CHECKOUT_AND_LIVE_FORENSIC_INDEPENDENT_REVIEW`
- **复核结论**：**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

---

## 0. 执行摘要与结论

独立复核者 `antigravity@host` 依据仓库宪法及《多 AI 协作总纲》要求，在全新隔离工作区（`C:\Temp\clinic-aci0249-review-0721db8`）中独立检出实施者提交的格式修复候选 Commit `0721db852fcbb365e1a8b55895214ecf87f3dc10`，并执行了端到端自动化门禁复查与双机实机取证验证：

1. **隔离检出与基线链路（PASS）**：
   - 候选 HEAD `0721db852fcbb365e1a8b55895214ecf87f3dc10`，父级为 `0206c9ce3864e37191483d7e37d41ae91243aab3`，基线为 `7b42cd04e52ca215aed8ab0108b0c8e0965bf44b`。
2. **前序格式门禁闭环验证（PASS）**：
   - `git diff --check 7b42cd04..0721db8` 执行结果退出码为 0，前序报告 VR-024902 检出的 10 处 Markdown 行尾尾随空格（trailing whitespace）已全部清除，无代码格式冲突。
   - `npx prettier --check` 对候选集修改的证据文档（`.agents/work-items/agent-outputs/ACI-0249.json`、`ACI-0249-synthetic-staff-totp.md` 等）复查全部通过。
3. **分层平台与治理自检（PASS）**：
   - `check-work-items.mjs`、`check-handoffs.mjs`、`check-governance.mjs` 治理脚本全部通过（`tasks=122`, `agents=13`）。
   - 生产 BOM 目录校验通过（`validate-production-bom.mjs`: `ACI-0248 production BOM: PASS (software catalog only)`）。
   - 生产平台装配策略自动化套件（Vitest）2 files / 18 tests 100% 全部通过。
   - 敏感日志全扫描（`check-sensitive-logs.mjs`）通过，无泄漏。
4. **双机实机取证（PASS，沿用实机探针取证）**：
   - 临床机 `ss -lntp`：Nginx 严格绑定 `127.0.0.1:80/443/8080` 与容器网桥 `172.17.0.1/172.18.0.1:443`，物理公网 `0.0.0.0:80/443` 完全不存在。
   - 仓库凭据防线：`dex.yaml.example` 无 `staticPasswords`，无密码/TOTP；真实合成账号口令严格限定于临床机 `/root/aci0249-synthetic-physician-login.txt`（`0600 root:root`）。
   - 数据库实体：Postgres 真实录入 `identity_user`（`02490000-0000-4000-8000-000000000001`，ACTIVE，DOCTOR/PHYSICIAN），`staff_mfa_totp` 状态为 `CONFIRMED`（AES-GCM 加密）。
   - 双机外围：公网端口 80/443/8080/3001/5556/8104/3306 均为 `HTTP 000`（物理闭锁）；Medplum 5 位患者全为合成；ERP MariaDB 账实水位（`sinv=4, pay=3, ste=4, Bin=73.0`）零漂移。

**判定**：实施者提交的代码和证据已完全满足技术门禁，**技术复核结论为 PASS**。由于涉及生产环境身份配置与主干合入，根据主体分离原则，转入 **`AWAITING_HUMAN_GATE`（待项目所有者最终审批验收）**。

---

## 1. 独立运行分层测试与实机取证汇总

| 序号 | 检查项目              | 验证命令与方式                                           | 预期结果                                                  | 实测结果                                                                                 | 状态     |
| :--- | :-------------------- | :------------------------------------------------------- | :-------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :------- |
| 1    | 独立隔离环境与 SHA    | `git rev-parse HEAD` 在隔离目录                          | HEAD 为 `0721db85...`                                     | 100% 一致，隔离目录创建与清理完整                                                        | **PASS** |
| 2    | Git Whitespace 门禁   | `git diff --check 7b42cd04..0721db8`                     | 退出码 0，无尾随空格                                      | 退出码 0，无任何 whitespace 警告                                                         | **PASS** |
| 3    | Prettier 代码样式     | `npx prettier --check` 修改证据文件                      | 格式无告警                                                | 全部文件符合 Prettier code style                                                         | **PASS** |
| 4    | OIDC Audience 对齐    | `infra/docker/production/compose.clinical.yml`           | `OIDC_AUDIENCE: ai-clinic-doctor-web`                     | 仓库与主机完全对齐                                                                       | **PASS** |
| 5    | 仓库治理与工单连贯性  | `check-work-items`, `check-handoffs`, `check-governance` | 治理脚本退出码 0                                          | `CONSTRUCTION_WORK_ITEMS=PASS`, `HANDOFF_CONTINUITY=PASS (122)`, `AGENT_GOVERNANCE=PASS` | **PASS** |
| 6    | 生产 BOM 物料校验     | `validate-production-bom.mjs`                            | 仅软件物料，无密钥                                        | `ACI-0248 production BOM: PASS (software catalog only)`                                  | **PASS** |
| 7    | 平台装配自动化测试    | `test:production-platform` (Vitest)                      | 18 tests 全部 PASS                                        | 2 files, 18 passed in 300ms                                                              | **PASS** |
| 8    | 敏感日志与密钥扫描    | `check-sensitive-logs.mjs` + diff 密钥分析               | 无密码/私钥/TOTP 种子                                     | `SENSITIVE_LOG_SCAN=PASS`，diff 无明文凭据                                               | **PASS** |
| 9    | 端口绑定实机核验      | 临床机 `ss -lntp`                                        | 仅绑 `127.0.0.1` 及网桥 `:443`                            | 仅 `127.0.0.1:80/443/8080` 与 `172.17.0.1/172.18.0.1:443`；`0.0.0.0:80/443` 不存在       | **PASS** |
| 10   | 主机合成凭据权限      | 临床机文件系统                                           | `/root/aci0249-synthetic-physician-login.txt` 权限为 0600 | `-rw------- 1 root root 542` 严格控制                                                    | **PASS** |
| 11   | Postgres 身份记录     | 数据库 `clinic_integration`                              | 医师账号 ACTIVE，角色 DOCTOR，资格 PHYSICIAN，TOTP 确认   | 数据行独立查实，TOTP AES-GCM 密文确认                                                    | **PASS** |
| 12   | Integration Dex HTTPS | 容器内 Node.js 请求 Dex                                  | 成功拉取 `clinic.boonai.cn` Discovery 与 JWKS             | Discovery issuer 匹配，JWKS key count = 1                                                | **PASS** |
| 13   | 双机公网物理防线      | 工作站 HTTP 探测双机公网 IP                              | 80/443/8080/3001/5556/8104/3306 全闭锁                    | 全部为 `HTTP 000`；宝塔不存在；DNS 锁闭                                                  | **PASS** |
| 14   | 业务事实源无污染      | Medplum 与 ERPNext MariaDB 水位                          | Medplum 无真实患者；MariaDB 水位无漂移                    | Medplum 5 患者全为合成；ERP `sinv=4, pay=3, ste=4, Bin=73.0` 绝对零漂移                  | **PASS** |

---

## 2. 剩余风险与环境保留约束（NON-NEGOTIABLE）

1. **`NO_BROWSER_E2E_LOGIN_OR_P0_VISIT`**：
   本次验证确认了北京临床机 Dex 回环发现、医师 TOTP 录入确认及医生端登录页静态挂载。**尚未在真实浏览器中走完完整的医生端登录后 P0 接诊全流程**。
2. **`LIVE_IDP_WITHHELD`**：
   真实生产环境外部企业 IdP（飞书/企业微信/OIDC）尚未接入；本次仅使用 Dex 容器内本地合成医师账号进行回环测试。
3. **`NO_PUBLIC_DNS_OR_PORTS_80_443`**：
   公网 DNS `clinic.boonai.cn` 必须保持锁闭；双机安全组公网 80/443 必须保持物理阻断（DROP）；禁止开启公网业务暴露。
4. **`GO_LIVE_WITHHELD`**：
   本软件切片与配置仅用于真实主机回环走查验证，严禁直接上线运营。
5. **`IMPLEMENTER_MUST_NOT_SELF_ACCEPT`**：
   依据协作宪法，实施者 `cursor@host` 与复核者 `antigravity@host` 均无权自我验收或擅自合入。必须交由项目所有者 `project_owner@ai-clinic-os` 做出最终验收决定。

---

## 3. 下一步建议

1. **所有者审批**：项目所有者审阅本复核报告（VR-024903），确认是否批准合入候选 Commit `0721db852fcbb365e1a8b55895214ecf87f3dc10` 到 `main` 分支。
2. **合入后动作**：
   - 保持双机防火墙与 DNS 锁闭状态不变；
   - 保持禁止 git push 约束；
   - 进入后续路线图规划（如 N3 医生端完整接诊流程走查或 P0-E2E 演练）。
