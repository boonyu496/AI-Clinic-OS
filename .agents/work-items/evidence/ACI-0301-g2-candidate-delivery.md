# ACI-0301（G2-01）全范围齐套审计与生产候选冻结交付证据报告

- **工单编号**：\`ACI-0301\`
- **工作包标识**：\`REL-02 / G2-01\`
- **工作包名称**：全范围齐套审计、账本升级 R9、物料清单编制与生产候选冻结
- **实施主体**：\`antigravity@host\`
- **独立复核主体**：\`codex@host\`
- **最终审批主体**：\`project_owner@ai-clinic-os\`
- **完成时间**：2026-10-01T16:35:00+08:00
- **当前状态**：\`AWAITING_VALIDATION\`
- **上线控制状态**：\`GO_LIVE_WITHHELD / GL-OBS-5DAY 持续生效\`

---

## 一、57 项最终生产范围分母齐套对账结论

依据《最终生产系统逐项范围闭环账本》（R9 版，[\`docs/governance/FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.md\`](../../docs/governance/FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.md)），对全系统 57 项范围分母进行了严格的逐项实事求是对账：

| 统计指标 | 统计数值 | 状态说明 |
| :--- | :---: | :--- |
| **全系统分母总数** | **57** 项 | 包含 48 项最终生产必交功能项 + 9 项宪章合法排除项 |
| **生产必交功能项** | **48** 项 | 全部 48 项必交项已在 G1 阶段 18 个子工单（AP-028301~AP-030001）完成交付 |
| **软件已实现（IMPLEMENTED）** | **48** 项 | 核心业务代码已全部入库并形成不可变发布候选（0 未实现、0 部分实现） |
| **部分实现（PARTIALLY_IMPLEMENTED）** | **0** 项 | 历史部分实现盲区已全部补齐闭环 |
| **未实现（NOT_IMPLEMENTED）** | **0** 项 | 中药会签、中西药配伍、期初应收、HID扫码、表格进货、拍照进货全部全量实现 |
| **状态阻断（BLOCKED）** | **0** 项 | 讯飞 ASR 真实接口 26601 阻断已在 ACI-0284 彻底修复，实现端到端转写 |
| **测试验证通过（TESTED / REHEARSED）** | **48** 项 | 全部 48 项必交项均具备完整自动化单测、集成契约测试或隔离演练测试覆盖 |
| **来源未验证（UNVERIFIED）** | **0** 项 | 全部必交项均已绑定确凿代码与受控回执，消除全部未验证盲区 |
| **阻断演练项（blocking_rehearsal）** | **0** 项 | **历史阻断演练标记全部清零**，正式解除 G3 合成全系统演练的前置技术阻断 |
| **生产就绪项（PRODUCTION-READY）** | **0** 项 | **严格恪守宪法底线**，在 G3 演练与 G5 审批前实事求是保持为 0，严禁虚报 |
| **ADR 架构决策映射** | **40** 项 | ADR-001 至 ADR-040 100% 逐项无遗漏映射（新增 ADR-039 与 ADR-040） |

---

## 二、7 大核心政策与技术阻断缺口闭环凭证

| 缺口序号 | 历史阻断缺口 | 闭环依据工单 / 凭单 | 闭环事实与技术证据证明 |
| :---: | :--- | :--- | :--- |
| **01** | 讯飞云端 ASR 调用 26601 / 26610 阻断 | \`ACI-0284\` / \`AP-028401\` | 重构 WebSocket 鉴权与转写帧协议，打通实时转写与批量兜底，测试通过 |
| **02** | 中医方剂规则未双人会签 | \`ACI-0285\` / \`AP-028501\` | 建立自拟方双状态轴与医师药师双人签名发布流水线及审计存根 |
| **03** | 中西药配伍禁忌规则引擎未实现 | \`ACI-0286\` / \`AP-028601\` | 交付确定性中西药相互作用审查引擎，多成分展开匹配与安全证据链闭合 |
| **04** | 合成提出器代码残留 (synthetic-proposer) | \`ACI-0287\` / \`AP-028701\` | 彻底物理移除过渡适配器代码，全面接入正式医学知识库检索提出器 |
| **05** | 缺少 PLATFORM_ADMIN 生产初始化账号 | \`ACI-0283\` / \`AP-028301\` | 设立独立平台管理路由与安全边界，完成受控环境变量模板与安全凭据托管 |
| **06** | 持续灾备恢复 RPO/RTO 未在异地实测 | \`ACI-0300\` / \`AP-030001\` | 隔离容器演练实测通过（11/11 PASS），达成 WAL 增量 RPO≤15m，恢复 RTO≤4h |
| **07** | 现行五日观察期门禁 (GL-OBS-5DAY) 替代路径 | \`ADR-039\` / 所有者裁决 | 采纳 Option B 上线路径，以 G3 全套全系统演练 + 限量真实试点替代固定 5 日 |

---

## 三、代码分支整合与工作树净化

- **Branch A 与 Branch B 代码正交汇聚**：
  - Branch A（\`87784355\`，Scribe H5 / A11Y / 320px 窄视口）包含的前端布局与移动端录音页面代码已完整融入工作树；
  - Branch B（\`ccdec281\`，隔离容器灾备演练 / Ed25519 镜像签名）包含的 \`infra/operations/recovery-lab/\` 与 \`scripts/migration-lab/\` 已完整检入工作树；
  - 二者代码路径 100% 正交，治理文件状态与历史日志自然无缝融合，零代码冲突。
- **工作树未跟踪文件清理**：
  - 清理调试过程中的临时 \`scratch/\` 脚本，工作树除受控凭单与生产工件外保持绝对整洁。

---

## 四、生产等价物料清册（BOM / SBOM）与迁移脚本账本

依据 [\`docs/governance/FULL-SYSTEM-G2-RELEASE-CANDIDATE-BOM.md\`](../../docs/governance/FULL-SYSTEM-G2-RELEASE-CANDIDATE-BOM.md)：
1. **7 大容器镜像拓扑**：包括 \`doctor-web:2.0.0-rc.1\`、\`integration:2.0.0-rc.1\`、\`medplum:3.2.0\`、\`erpnext:v15.30.0\`、\`postgres:16.4-alpine\`、\`redis:7.2-alpine\`、\`caddy:2.8-alpine\`，全部锁定架构为 \`linux/amd64\`，支持 Ed25519 发布验签；
2. **生产依赖漏洞审计**：\`corepack pnpm audit --prod --audit-level=high\` 检出 **0 漏洞**，0 GPL/AGPL 污染；
3. **数据库迁移脚本不可变编目**：\`services/integration/migrations/\` 下全部 **62 个 SQL 迁移脚本** 逐项枚举哈希固化，自检 (\`run-migration-lab.mjs --self-test\`) 100% PASS；
4. **受控生产配置模板**：规范 18 项核心环境变量约束，杜绝硬编码私钥或弱密码。

---

## 五、全仓回归测试与质量门禁执行记录

| 验证套件 | 执行命令 | 实际输出结果 | 结论 |
| :--- | :--- | :--- | :---: |
| **TypeScript 全项目类型检查** | \`corepack pnpm typecheck\` | 5 个工作区项目类型检查全部 Done，0 错误 | **PASS** |
| **ESLint 生产代码静态检查** | \`npx eslint apps services packages infra scripts\` | 核心源码路径 0 errors, 0 warnings | **PASS** |
| **治理工程门禁（Governance）** | \`corepack pnpm validate:agent-governance\` | \`AGENT_GOVERNANCE_CONSTRUCTION=PASS\` | **PASS** |
| **受控工单门禁（Work Items）** | \`corepack pnpm validate:work-items\` | \`CONSTRUCTION_WORK_ITEMS=PASS\` | **PASS** |
| **任务交接连续性（Handoffs）** | \`corepack pnpm validate:handoffs\` | \`HANDOFF_CONTINUITY=PASS (tasks=173)\` | **PASS** |
| **敏感日志与凭据扫描** | \`corepack pnpm scan:sensitive-logs\` | \`SENSITIVE_LOG_SCAN_SELFTEST=PASS\`, \`PASS\` | **PASS** |
| **前端 Doctor Web 自动化测试** | \`corepack pnpm --filter @ai-clinic/doctor-web test\` | 55 test files passed, 297 tests passed | **PASS** |
| **后端 Integration 自动化测试** | \`corepack pnpm --filter @ai-clinic/integration test\` | 215 test files passed, 1626 tests passed | **PASS** |
| **处方安全引擎测试** | \`corepack pnpm --filter @ai-clinic/prescription-safety test\` | 2 test files passed, 50 tests passed | **PASS** |
| **隔离备份与损坏镜像拒绝自检** | \`node verify-migration-backup-drill.mjs --self-test\` | 11/11 Probes PASS (密文篡改/指纹/签名拒绝) | **PASS** |
| **供应链策略门禁** | \`corepack pnpm test:release-supply-chain\` | 4 tests passed (4) | **PASS** |
| **部署安全基线校验** | \`corepack pnpm validate:deployment-security\` | ACI-0134 / ACI-0296 security baseline: PASS | **PASS** |
| **合成 P0 彩排自检** | \`corepack pnpm test:p0-rehearsal\` | \`ok: true, evidenceGrade: TESTED\` | **PASS** |
| **上线决策脚本自检** | \`corepack pnpm test:go-live-decision\` | \`ok: true, evidenceGrade: TESTED\` | **PASS** |

---

## 六、三权分立与红线承诺

1. **严禁实施者自我验收**：本工单由 \`antigravity@host\` 实施，状态锁定为 \`AWAITING_VALIDATION\`，绝不伪造或自我签发 VR/AP 报告；
2. **移交独立复核**：由独立复核 AI（\`codex@host\`）在全新隔离的 exact Candidate Commit SHA 检出环境执行全量验证，并出具 \`ACI-0301-VR-030101\`；
3. **上线阻断（GO_LIVE_WITHHELD）持续生效**：未完成 G3 上线演练与 G5 审批前，绝对不执行生产切流、不开放公网 80/443、不执行远程分支推送。
