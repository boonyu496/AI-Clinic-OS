# ACI-0227 / ADR-035：exact SHA 独立复核与返修清单

- 复核人：`codex@host`；实施人：`cursor@host`（交接声明包含接管的 antigravity 草稿）。本轮未改候选业务代码。
- 复核日期：2026-09-16（Asia/Shanghai）。
- 结论：`FAIL / RETURN_FOR_REMEDIATION`。上轮“无固定 SHA”入口阻塞已解除，但本候选存在可复现缺陷，不能作为通过验收、ADR 接受、临床会签或发布依据。
- candidate SHA：`bba7d5b87a01be46904d824c39a84355dd49ae4c`。
- base SHA：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`；候选提交的直接父提交为该 base。
- 候选位置：`D:/chengxu/clinic-os-phase1-candidate`；独立 detached 验证树：`D:/chengxu/clinic-os-aci0227-review`。
- 范围：33 文件差异，Knowledge Phase 1 / WP-1.1、WP-1.2、WP-1.3，以及 Proposed ADR-035；不实施 L4、Phase 2 或生产。
- 受控材料：候选树 `.agents/work-items/ACI-0227.json`、TaskRequest、AgentOutput、授权记录与 Task handoff。Shared main 未混合提交，也未切换到候选。

## PASS / FAIL / BLOCKED / NOT TESTED

| 项目                                                                          | 状态         | 独立证据                                                                                                                                        |
| ----------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 固定 candidate/base、隔离和主体区分                                           | PASS         | detached HEAD 精确等于 candidate；测试前 tracked/untracked 均干净；验证后 tracked diff 为空，仅新增 reviewer 的 review-probes.ts                |
| 西药正文、生产 pin、server、routes、doctor-web 未变                           | PASS         | base..candidate 对这些保护路径的 git diff 为空；生产非测试 TCM 引用仅存在于新引擎/规则工厂，无应用或路由调用                                    |
| 既有规则快照正文的实际哈希                                                    | PASS         | 独立调用 hashCanonicalJson 对 JSON 去掉 contentHash 后重算，等于 57b9a710961c46dcfb44d758478040dbb9ba24570cdfb28d18b0e0101941b192；不是临床会签 |
| 定向安全回归、0048 名称、类型检查、Python                                     | PASS         | Vitest 7 files / 53 tests；tsc --noEmit exit 0；Python 4 tests OK                                                                               |
| Integration 全套现有 Vitest                                                   | PASS（有限） | 162 files / 1082 tests PASS；既有 10 files / 20 tests SKIPPED，未删除或改变测试；不含真实边界保证                                               |
| 定向反例、规则完整性、0048 scope、TaskRequest                                 | FAIL         | 见 R1–R6；既有自验未覆盖这些反例                                                                                                                |
| 全量 verify                                                                   | BLOCKED      | agent-governance 与 work-items 静态门禁 PASS 后，HANDOFF_CONTINUITY 因缺 ACI-0226 Task handoff 停止；base 中该文件也不存在，候选未删除它        |
| 医学值、规则来源、执业范围、版权/数据源真实性                                 | NOT TESTED   | 未以权威来源或执业医师验证临床阈值/禁慎用值/许可；本报告中的药材输入仅用于复核软件行为，不是剂量或配伍指导                                      |
| 真数据库迁移/回滚、跨租户运行态、Provider、live NMPA、clone、浏览器 E2E、部署 | NOT TESTED   | 未执行；本切片无 L4 API/UI，测试不等于这些边界已验证；未读取凭据或触达患者/远端系统                                                             |

全量 verify 在 handoff 门禁停止，后续敏感日志扫描、部署/恢复门禁、依赖审计、格式、lint、全工作区 typecheck/test/build 未经该命令执行。本轮另行执行的 Integration tsc/Vitest 见上表，不能填补其它项目验证。

## 必须返修

### R1 [P1] 无逐药剂量规则被解释为安全通过

- 位置：`services/integration/src/domain/tcm-prescription-safety.ts:595`、`:619`；规则包工厂 `covered()` 对所有检查族声明 COVERED，但 herbDoseRanges 只有部分目录药材。
- 复现：原封不动的候选包，PHYSICIAN、NOT_PREGNANT_OR_LACTATING、单行 `banxia / amountG="999"`，剂量与 overall 均 PASS。
- 问题：代码 `if (!rule) continue` 把“没有写入剂量规则”转换为“无上下限”，无法区分未知与经审核的适用性豁免；未知毒性分类同样只跳过。目录收录不等于逐族覆盖。
- 验收：提供逐药逐族覆盖/适用性声明，未写入、缺失、冲突按 ABSTAIN 处理；只有明确且可追溯的“不适用”才允许豁免。增加目录内缺规则及异常量回归，不能用放宽预期让现有 PASS 合法化。

### R2 [P2] 重复检查忽略包内已声明的别名

- 位置：`tcm-prescription-safety.ts:623-643`。
- 复现：同处方 `guangui=1g` 与 `rougui=1g`；包把 rougui 登记为 guangui 的 alias，但重复检查按原始 herbCode 计数，返回 TCM_NO_DUPLICATE_HERB / PASS，overall PASS。
- 验收：区分真实同物异名与配伍组成员，使用经审核的身份映射处理重复和总剂量；不得把乌头/贝母等配伍组中的不同药材一律当作同一药品。覆盖同物别名重复、不同物配伍组与累计剂量测试。

### R3 [P2] 新输入 Schema 接受零剂量

- 位置：`tcm-prescription-safety.ts:121`（以及新规则剂量字段）。
- 复现：`chansu / amountG="0"` 被 schema 接受，毒性、剂量与 overall 均 PASS。复用的 canonicalizeDecimalAmount 对无小数的 "0" 直接返回；既有 decimalAmountSchema 还含正值 refine，新 schema 未复用该约束。
- 验收：用既有正十进制剂量约束校验处方与规则阈值；补 "0"、"0.0"、缺失、负数、非法格式、边界和倒置范围测试。缺失与零不应被宣传为安全通过。

### R4 [P1] 规则包缺少完整性/覆盖一致性校验

- 位置：`tcm-prescription-safety.ts:58,233,358-366`；`clinic-p0-tcm-core-rule-pack.test.ts:43-51`。
- 复现一：保留 COVERED 与旧 contentHash，但清空 eighteenIncompatibleRules，原先甘草+甘遂的 BLOCK 变为 overall PASS。
- 复现二：contentHash 换为全零，正常输入仍 PASS，并把伪造哈希作为结果 provenance 输出。
- 复现三：提交 JSON 中 toxicHerbs[0].maxDoseG 改为 "999"，保留旧 contentHash；schema 接受，现有快照测试仅比较自报 contentHash、ID 与十八反数组，未覆盖整个正文。实际重算哈希为 `856047ebd44f6ae68702fde3278c88d94b00c1935572faf3f0fcce36dfc14d1e`，与自报值不同。
- 验收：在可信适配器加载边界重算全正文哈希并绑定签署/候选 pin；领域评估只消费经过验证的包。COVERED 与规则内容、适用性声明必须一致，缺失或空包 fail-closed。快照测试重算正文、比较全部结构并包含逐族篡改负例；不通过改写西药 v1 正文来修复。
- 限制：当前生产未调用新引擎，因此本报告不宣称已发生生产绕过；这是新候选接口及承诺的可复现缺陷。

### R5 [P1] 0048 丢失 release/audit 的 tenant/clinic 隔离

- 位置：`0048_knowledge_reference_catalog.sql:9-57,98-124,198-223`。
- 静态证据：release 与 audit 无 tenant_id/clinic_id；dataset ACTIVE 与 content hash 唯一性是全局；drug/formula 仅要求两个 scope 字段同为空或同非空，不能把行和所属 release 的 scope 绑定；CLINIC/INTERNAL 资料也能使用无 scope 发布批次。
- 对照：既有 `0037_knowledge_source_catalog.sql` 为 source 与 audit 定义 NOT NULL tenant/clinic，索引也绑定 scope。
- 影响：诊所自有资料发布、审核与审计无法表达或约束归属；不同诊所同 dataset/同内容相互冲突。平台公共参考与诊所内部知识的例外在本候选文档中直接定义，未取得被接受的 tenant-model ADR，不能把文档声明当作隔离证据。
- 验收：优先保持现有 scoped 契约；release/子行/audit/唯一约束绑定适用 scope，公共参考需显式、经批准的模型和最小读权限。新增真实隔离迁移测试：两个诊所同 dataset/content、跨 scope 引用拒绝、CLINIC/INTERNAL 不得成为公共资料、审核/发布审计归属。迁移已进入共享环境后不得原地改写；先查应用历史，再选择候选修订或新增纠正迁移。
- 本项为静态 schema 发现，未声称执行过真库攻击或迁移。

### R6 [P1] 新 TaskRequest 不满足自身强制 Schema，引用哈希为占位

- 位置：`.agents/work-items/task-requests/ACI-0227.json` 与工单各 ref。
- 独立 Draft202012Validator 结果：13 错误。根缺 evidence、approval_plan、objective、non_goals、allowed_paths、forbidden_actions、inputs、expected_outputs、acceptance_criteria、fallback、integrity_sha256；scope 缺 authorization_proof；consumer="integration-architecture" 不在该 schema 的 Agent enum。
- TaskRequest 文件原始字节 SHA-256：`87c6fd686d1f6207904b02d2c09dd9fcc3fb8ac5c628f16ae6b6ba48a3efeab9`；工单 ref 声明 `0227aa13…0227`，不是该文件字节哈希。其它新 integrity 值同为编号式占位；静态门禁 PASS 只验证形状，不是内容完整性验证。
- 验收：按既有 schema 补齐高风险 TaskRequest、审批计划、证据、范围证明及合法 consumer；明确规范化/自哈希约定，对引用实际内容计算哈希并校验。不要修改既有 schema 或伪造 owner 收据来容纳缺字段。授权记录须由可追溯的所有者确认支撑，不能由实施者自述代替。
- 不把本次要求“再次复核”扩展为实施/合并/发布授权；本次仅允许独立验证和记录发现。

### R7 [P1] ADR-035 的 TCM 分流门禁尚不能构成完整 L4 安全契约

- 位置：`docs/adr/ADR-035-L4-MEDICATION-CANDIDATES.md:20-24`。
- 提案只规定西药走西药包、中药走中药包；新中药接口只有 8 族，没有年龄、过敏事实、肝肾状态、红旗、既用西药/中成药成分等输入。会签当前包不能替代 AGENTS/docs/07 要求的全部适用检查。
- 验收：在接受前明确统一患者事实与跨药种/全处方评估、逐族适用性及未知弃答、不绕过 BLOCK、完整 AI provenance/输入输出哈希/审计失败关闭和手工降级契约；缺少覆盖时不能仅凭中药包 overall PASS 输出 L4 安全结论。
- 本项是提案缺口，不要求本轮未经授权实现 L4。

### R8 [P2] 实施计划保留与候选及宪法冲突的可执行示例

- 位置：`docs/implementation_plan.md` 第 5.2、6.2、8.2、9 节。
- 仍设计 `clinical.acupuncture_record` 存储临床事实，尽管当前迁移明确不建第二套临床记录；配置示例用不存在的 `clinic.p0.western-core.v1`，不是生产 `clinic.p0.core`；马钱子示例 maxDoseG="0.9" 与候选 "0.6" 不同，药材代码也有 quantian/quanxie、ezhu 等差异。Phase 1 清单仍包含已明确延后 clinic_medical_profile。
- 验收：删除/标注已否决示例，临床事实仅保留 Medplum Procedure 建模；用真实规则 ID 和版本结构。临床值由具备资格的维护人按版本化来源裁定，不能由复核者猜选。把“本切片已做/未做/未来须另批准”明确分开，DRAFT 不等于免除安全与一致性约束。

## 采集脚手架的有限结论

默认 NMPA fixture 为 SYNTHETIC_TEST_ONLY 且输出 DRAFT；live 无确认返回 2；代码对 403/412/429 退出，未做登录、验证码或限流绕过。Python 现有 4 项测试未模拟这些 HTTP 拒绝状态，也没有验证 URLError/重定向/响应 schema。live 仅下载首页最多 2048 字节并返回 items=[]，不是药品级采集。GitHub 默认只列 registry，没有真实 clone 或 DB import。

下一阶段使用前，应将 clone 实际 commit SHA、LICENSE 内容/哈希、数据哈希与版权裁定写入 manifest；当前只列 license 路径与 expectedLicense，不能作为许可已经核实的证据。`sources.json` 的 VERIFY_ON_CLONE 与计划中的“公共领域/无版权问题”不能混同。本轮未批准、下载或启用任何真实知识条目。

## 独立执行命令与证据摘要

1. `git worktree add --detach D:/chengxu/clinic-os-aci0227-review bba7d5b87a01be46904d824c39a84355dd49ae4c`；`git rev-parse HEAD`；`git status --short`。
2. `corepack pnpm install --offline --frozen-lockfile --ignore-scripts`：PASS，267 包全从缓存复用，无下载；没有修改 tracked lockfile。
3. Integration：`corepack pnpm exec vitest run src/domain/tcm-prescription-safety.test.ts src/adapters/safety/clinic-p0-tcm-core-rule-pack.test.ts src/domain/clinical-safety-regression.suite.test.ts src/database/migration-numbering.test.ts src/adapters/safety/clinic-p0-core-rule-pack.test.ts src/domain/prescription-safety.test.ts src/domain/safety-rule-pack-governance.test.ts`：7/53 PASS。
4. Integration：`corepack pnpm exec tsc --noEmit`：exit 0；`corepack pnpm exec vitest run`：162/1082 PASS，10/20 既有 SKIPPED。
5. 根：`python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py`：4 OK；`corepack pnpm verify`：exit 1，HANDOFF_CONTINUITY=FAIL，ACI-0226 缺 Task handoff。
6. 根：`corepack pnpm --filter @ai-clinic/integration exec tsx ../../review-probes.ts`：exit 0，成功打印五个软件安全反例及实际/篡改 JSON 哈希。首次 reviewer 脚本用 cwd 相对路径读取 JSON 失败（ENOENT）；仅修正 reviewer 脚本路径后完整重跑，不修改候选代码。
7. Python jsonschema 4.26.0：候选 TaskRequest 对候选自身 schema 的 Draft202012Validator.iter_errors，13 errors。
8. base..candidate 保护路径 diff 为零；`git diff --exit-code bba7d5b` exit 0。目标 Integration README 在候选中不存在，改读其 package/tsconfig、现有实现及 tests；采集 README 已读。

Reviewer 脚本只在独立验证树根新增，未覆盖、移动或删除共享工作树资产。证据是固定候选源码加 reviewer 输入；修改 rawPack 的反例在内存执行，不是篡改候选文件。

## 安全边界及交回要求

无患者/外部系统访问，无临床或 ERP 写入，无权限/审计/运行态变更。正式临床事实仍属 Medplum，运营事实仍属 ERPNext，知识不得成为患者库。独立报告不签署中药规则包，不接受 ADR-035，不授权 Phase 2、L4、merge/push/deploy，不提升到 INTEGRATION-VERIFIED/E2E-VERIFIED/PRODUCTION-READY。

由实施者按 R1–R8 修订隔离候选并补对应负例，提供新的完整 candidate/base SHA 和实际完整性证据，再交非实施者复核。R5 模型及 R7 临床安全契约需人类审查；R8 临床值须有来源的维护人裁定。既有全量 handoff 阻塞单列治理修复，不混入无关业务变更。原 candidate 保持未验收，本报告不改变其受控工单状态。

结构化报告的 integrity_sha256 约定：移除根字段 integrity_sha256，递归按对象键排序，数组顺序不变，JSON.stringify 无额外空白，UTF-8 SHA-256；evidence_ref 是本 Markdown 文件原始字节 SHA-256。仅表示本报告内容完整性，不是人工签名或发布授权。
