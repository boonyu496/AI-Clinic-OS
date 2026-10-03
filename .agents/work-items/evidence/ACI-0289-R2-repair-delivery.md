# ACI-0289 R2 返修交付（实施者自检）

- 实施者：`codex@host`。依据：`VR-028902 FAIL / REQUEST_CHANGES`。保留 `VR-028901` 与 `VR-028902` 原报告，不自签 Validation PASS。
- 新 Candidate：`3f9ea4d4b2fd53b2bd022dbb23f2cc8ffce6067e`；直接 Parent：`ab8f2bfac3bdd985206df10c121622cb6733db4a`；本轮被修候选：`6d3c7716813fb41bab55fbd646cf7a0e1a346644`；tree：`1bf5d4a915b483251d56ecda5521083b503fabfd`。隔离工作树：`C:\Users\陈雨\.codex\worktrees\aci-0289-safety-repair\Clinic Management System`，冻结时 clean。
- 外部候选绑定：`.agents/work-items/evidence/ACI-0289-R2-candidate-binding.json`，raw SHA-256 `80f44a04be787bf10e07439d178b67abb0c5c5030570b5cb7c3ed005be8ea73c`，自哈希 `bbce5b0009379a08bafdcb0d277364dc613b098bbe7e581d2fd40fca4bbff100`。相对直接 Parent 18 路径，相对起始基线 `0dd782097a38d1666792467d74adea9c8f6a63fb` 累计 46 路径、46 个对象 blob/raw SHA 均匹配；当前 WorkItem/TaskRequest/R2 AgentOutput/VR-028902 JSON 40 个 `repo://` 引用在提交树原始字节复算 PASS。

| 合同项 | R2 交付与返修方证据 | 状态边界 |
| --- | --- | --- |
| SAFE-00 | 候选、父 SHA、tree、changed paths、对象与递归引用已绑定并复算；四份治理 JSON Schema 通过；`git diff --check 6d3c771..HEAD` 为 0。 | 实施者自检 PASS，待独立复算。 |
| SAFE-01 | N01–N25 所在固定安全回归与相关测试共 6 文件 92/92，包级 50/50。 | 合成/模拟级自检；真实临床事实链未验证。 |
| SAFE-02 / R1-F02 | `services/integration/src/domain/prescription-safety.ts` 的 `allergies[]` 改为严格对象；`services/integration/src/routes/prescription-safety.test.ts` 以有效 `HAS_ALLERGIES` 上下文逐例测试 `bypassSafety=false`、`skip_safety=0`，均返回 HTTP 400；规则包加载和审计调用均为 0。正常评估用例仍返回 200。 | 根因级修复，非字段名特判；待非作者独立对抗复核。 |
| SAFE-03 | 脏器同单位剂量边界随固定安全回归通过；未改变此逻辑。 | 先前独立代码/模拟级 PASS；真实剂量规则和患者事实未验证。 |
| SAFE-04 | 包级 50/50；复合函数生产接线未修改。 | 生产接线 UNVERIFIED。 |
| SAFE-05 | 全仓 `corepack pnpm typecheck` 退出码 0；修改的两处 TS ESLint/Prettier 退出码 0；治理四检全部 PASS（handoff tasks=155）。 | 返修方本地证据，待非作者重跑。 |
| SAFE-06 | 物理 PostgreSQL、Medplum/Dex、浏览器和生产加载均未运行。 | `NOT_RUN / GO_LIVE_WITHHELD`。 |

数据归属不变：临床事实仍归 Medplum/FHIR，本改动只影响 Integration 安全评估请求解析；无迁移、外部 API 形状变更或跨系统写入。服务端权限、租户范围和审计接口未改；错误发生在规则包与审计之前，正常请求仍按原路径写最小化审计。候选不是独立验收或生产就绪，不 merge、push、deploy。

下一步：由非 `codex@host` 的 AI 在新的干净 detached 检出 exact SHA，按 `INDEPENDENT-REVIEW-PROTOCOL.md` 与 `VR-028901`/`VR-028902` 固定 SAFE-00～SAFE-06 矩阵独立复核，重点复现两种嵌套假值及更多同类嵌套对象，并核对外部绑定、40 个提交树引用和测试。`ACI-0289` 保持 `AWAITING_VALIDATION`；`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持。
