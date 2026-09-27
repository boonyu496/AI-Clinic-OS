# ACI-0283 实施方根因返修交付（codex@host）

状态：**IMPLEMENTED_CANDIDATE / TESTED；独立复核待执行**。本文件不是 ValidationReport，不替代 VR-028307 的 FAIL 或项目所有者 AP-028301。实施授权来自所有者本轮“由你直接进行修复”，记录见 `role-change.json`；没有新增最终审批。

基线 Parent：`0dd782097a38d1666792467d74adea9c8f6a63fb`；实施分支 `codex/aci0283-root-repair`。代码、测试及历史原件均在隔离工作树完成；最终 Candidate/Parent/完整 changed_paths 由提交后的交付元数据绑定，避免把提交自身 SHA 写入自身文件的循环。当前共享树其他改动不属于本候选。

## 固定验收矩阵与自检证据

沿用 VR-028306 / VR-028307 的 R6-F01～F05 和 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 0.1/0.2，不新增业务范围，不将探针计数作为验收合同。所有 SELF_TEST_PASS 均为实施方证据，独立复核者另行决定关闭状态。

| 要求 ID | 根因 / 最小修复与实现 | 原反例 / 同合同变体及阶段可达 | 原始证据 / 证据等级 | 自检结果与尚未验证 |
| --- | --- | --- | --- | --- |
| R6-F01 | 保留 028305/028306 历史原件；纳入 028307 报告及完整证据目录。当前 WorkItem/AgentOutput/TaskRequest 重算自哈希和字节引用；历史 JSON/MD 不改写。 | 递归验证当前入口与历史 028305/028306/028307 的 repo:// 引用、候选 Git blob 与文件 SHA256。 | `source-manifest.json`、治理/引用检查结果；真实 Git/字节证据。 | 沿用已关闭项并重验归档完整性；最终 exact-SHA 核对由交付元数据及另一 AI 复核。 |
| R6-F02 | 新 `platform-admin-bootstrap-proof.ts` 复用既有 `OidcVerifiedIdentityResolver`，用 discovery/JWKS 验证真实签名、HTTPS issuer、audience、exp/nbf，并绑定准确 sub、签名邮箱及 email_verified；只接受受限普通 token 文件。删除 unsigned JSON、boolean、特殊 sub / TEST_STAGE 绕过。 | 8 项新单测涵盖签名成功、错误 issuer/aud/sub/expiry/email/verified、未签名 JSON/篡改；真实 HTTPS/JWKS 正常路径进入真实数据库 COMMIT；错误 proof、宽权限及 symlink 在 live 写入前拒绝。 | `code-check-results.json` 与 `integration-results.json`；函数单测 + 真实 TLS/RSA/JWKS，合成身份。 | SELF_TEST_PASS；真实 Dex PKCE 登录与 TOTP 尚未执行，不能用 token 验证替代 MFA。 |
| R6-F03 | 新 `platform-admin-operation.py` 保存 fsync/原子 0600 journal、稳定 UUID 与绑定 hash；数据库事务携带原 UUID 审计，按真实完整回执判定提交；删除生产 TEST/PROBE/REVIEW 与 commit 标记文件判定。恢复失败保留材料并可原键先恢复再重试；未知结果禁止换键。 | 真库审计 trigger 拒绝导致事务回滚；真库已 COMMIT 后测试适配器丢响应，审计确认成功；审计不可查保持 UNKNOWN，恢复查询后原键确认；容器恢复模拟失败得到 NEEDS_RECOVERY，原键恢复后重试只产生一个审计；TERM/reload、假 committed 文件与变量、并发双调用、换键均验证。 | `integration-results.json` 25 项；真实 PostgreSQL 16.15 事务/审计回执、真实 journal/files，容器恢复/故障传输为测试适配器。 | SELF_TEST_PASS；真实 Compose/Dex 的运行配置与故障恢复仍 UNVERIFIED。查询失败即使输出 0 也不证明回滚；只有 SQL exit 3 + 成功查询无原回执才允许 SQL 后自动恢复。 |
| R6-F04 | 保留 email ↔ userID 双向排他规则和其他既有 Dex 用户。 | 两种完整配置碰撞在预检拒绝、旧配置/凭据不变；正常路径保留无关账号，由原 14 项自检覆盖。 | 真库测试中的 collision 两项 + 原 self-test；真实文件校验。 | 已关闭项保留并重验 SELF_TEST_PASS。 |
| R6-F05 | membership/role 生效起止检查补齐；更强的“只初始化新专属身份”保护：只读预检在 IdP 改动前拒绝任何已有身份，事务内再次校验、advisory lock + 唯一约束，无 ON CONFLICT 晋升/轮换或资格清除。 | 未来 membership/role、NURSE、既有有效/停用身份和已有 session 均在已有身份预检拒绝；对身份、membership、role、qualification、session 全行快照 hash 比较不变。未来身份无需进入后续 UPDATE，因为生产路径已移除既有身份更新；正常新身份真实 INSERT/审计/COMMIT。 | `integration-results.json`；真实现有迁移 0007/0019/0038 和真实约束/事务；并发宿主 flock，DB 内 advisory lock。 | SELF_TEST_PASS；不宣称支持旧账号轮换/晋升，需走既有生命周期与会话撤销合同；MFA 实机/端到端仍未验证。 |

## 实际检查与复算

- 原自检 **14/14**，原领域/路由/鉴权回归 95 项 + 新身份验证 8 项共 **103/103（11 文件）**。
- 本机隔离 **PostgreSQL 16.15 + 真实 HTTPS/JWKS/RSA 签名合成 IdP：25/25**，含后继恢复与重试断言；Compose 仅模拟。数据库只监听受限 Unix socket，无 TCP、公网、真实患者或凭据。
- Integration 全量 typecheck/build、指定源码与测试 ESLint、Prettier、bash -n、git diff --check 全部 exit 0，原始命令与输出见 `code-check-results.json`。数据库检查可用候选内 `test-platform-admin-bootstrap.py` 重跑，启动条件见员工身份规划第 5 节。
- 原自检的临时目录改为原生 POSIX mktemp（Windows 用 WSL UNC 访问），因为 NTFS 挂载不能证明 0700/0600；生产权限规则未放宽。`code-check-results.json` 保存实际结果。
- 治理四检、三类完整 JSON Schema、直接/递归/历史引用和 Git blob 核对另行保存在交付证据；报告总数以原始 JSON 复算为准。旧的 51 探针未作为本次通过证据：其无签名 proof 的 normal 输入不满足当前可信身份合同。

## 影响、边界与下一步

无数据库迁移、业务 API、数据归属或临床授权改变；Medplum/FHIR、ERPNext、Knowledge 的事实源不变。Integration 原 OIDC 适配器继续负责身份验证；装配写入仍是既有宿主机受控工具，身份/角色/审计同事务。默认明文凭据移至 `/var/lib/clinic-os/...` 的 0600 文件，journal 不记录秘密。没有真实环境执行、SSH、merge、push、部署、真实患者操作或门禁解除。

当前实施者改为 **codex@host**；建议由 **copilot@host 或其他非实施 AI** 在干净 detached exact-SHA 树执行下一轮独立复核（尚未派发）。历史 VR-028307 继续记录其 Parent 候选 FAIL。独立复核如发现已有合同漏洞按稳定 ID 归类；环境证据缺口须写 UNVERIFIED/受控取证条件，不把环境缺失变成无关代码返修。通过合同所需复核后再交所有者 AP-028301；GO_LIVE_WITHHELD / GL-OBS-5DAY 严格保留。
