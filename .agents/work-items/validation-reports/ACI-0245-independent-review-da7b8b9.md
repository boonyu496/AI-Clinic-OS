# ACI-0245 X1 非实施者独立复核（exact SHA da7b8b9）

- 复核身份：`codex@vm`，非实施者；2026-09-19，Asia/Shanghai。
- 被审对象：治理 stamp HEAD `da7b8b925ea3171acf9b197e16aa1a716b62dcf4`；直接父/实施 SHA `37a265461caae431c44d215d765fecf6c0da1a29`；实施父/T1 VALIDATED 基线 `09734bd6ad822f30d0a04888562ae956641f36ac`。
- 独立环境：`C:/Temp/clinic-aci0245-review-da7b8b9-codex-vm`，detached HEAD。候选业务代码未修改；临时对抗探针已撤回，副本恢复 clean。
- **裁决：FAIL / REQUEST_CHANGES。** 工单维持 `AWAITING_VALIDATION`；不签发 `VR-024501 PASS`，不得 merge、push、deploy，不连做 P1。当前领域/路由证据上限为 `TESTED`；PostgreSQL、浏览器 E2E 均 `NOT_TESTED`；诊所医生会签 `BLOCKED`；不是 `PRODUCTION-READY`。

## 已确认通过的边界

- exact SHA 与两段父链正确；18 个实施路径与 AgentOutput `changed_paths` 完全一致，8 个 stamp 路径与 `stamp_paths` 完全一致；`git diff --check` PASS。
- 实施者声明的 9 files / 86 tests 独立重跑 PASS；固定临床安全回归 4 files / 48 tests PASS；integration `tsc --noEmit`、改动 TS ESLint、改动文件 Prettier、治理四检均 PASS。
- 已确认提案菜单中的多个西药/中药备选不再被当作同时服用；已知西药背景 + 中药候选、已知中药草稿 + 西药候选会逐条弃答；未会签 `clinic.p0.cross-check` 当前不能钉扎；`clinic.p0.core` v1 资源未改；apply/正式签方边界未扩张。

## 一次性返修清单

### P1-1：未知在用药/草稿编码被默认归类为西药，违反“缺覆盖或无法展开则弃答”

`services/integration/src/domain/cross-formulary.ts:126-140` 明确丢弃 `westernDrugCodes`（`void input.westernDrugCodes`）；只要编码不命中已知中药饮片、中成药或方剂集合，就无条件返回 `side: "WESTERN"`。正式测试还把 `UNKNOWN_CODE` 预期写成 WESTERN。这会把无法识别、未发布、外院/OTC、编码系统不匹配或未知复方的活动 MedicationRequest/草稿行伪装成已确认西药。

独立探针：`UNKNOWN_CODE` 不在任何已发布集合中，预期 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`，实际返回 `{ ok:true, side:"WESTERN" }`。若未知编码实际为中药复方，而候选也是西药，混合路径可绕过 X1 弃答并继续西药 Safety Engine。

最小修复边界：只有精确命中受控 `westernDrugCodes` 才可归类 WESTERN；精确命中单味饮片才归类 TCM；中成药/方剂必须展开实际成分，未命中、歧义、编码系统未知或无法展开一律结构化 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED`。不要以“非中药集合”反推西药。

必补测试：未知编码、空白、外院编码、同码跨系统、未发布/已撤回条目、未知复方；分别覆盖 FHIR 活动用药与草稿行，断言该条候选不可选、`l4SafetyPassed=false`、无草稿写入。

### P1-2：草稿仓储未接线时被当作“空草稿”，没有 fail-closed

`services/integration/src/routes/medication-candidates.ts:242-252` 把 `draftDrugCodes` 初始化为空数组，只有 `input.drafts` 存在才调用 `findDraft`；仓储缺失时继续组装候选，等同“当前 Encounter 没有草稿”。但 `MedicationCandidateRouteOptions.prescriptionDraftRepository` 是可选的，生成入口没有像 apply 一样 `requireConfigured`，违反 X1 必须纳入“当前处方草稿全部行”的接受条件。

独立路由探针在不提供 `prescriptionDraftRepository` 时仍返回普通候选安全结果；预期应包含 `CROSS_FORMULARY_INGREDIENT_UNEXPANDED` 或稳定的 draft-read-unavailable 弃答。实际没有跨药种草稿缺失门禁。

最小修复边界：生成 X1 候选时将草稿读取端口设为必需；端口缺失、读取失败、患者/Encounter 绑定不可信都应结构化弃答/降级，不能解释为空草稿。手工开方继续可用，但 L4 候选不得在未知草稿背景下声称可选。

必补测试：仓储未注入、`findDraft` 抛错、跨患者/Encounter 草稿、空草稿的可信正向结果；断言前三者 fail-closed，只有可信读取到 `undefined/null` 才能表示无草稿。

### P1-3：`inputHash` 未绑定候选成分分类和跨药种规则包，无法重现安全结论

`services/integration/src/domain/medication-candidates.ts:688-715` 的规范化输入只记录 candidateId/kind/code、T1 字段、western/tcm pack hash 与 background；没有记录 `knowledgeDrugType`，也没有记录 cross-check pack ID/version/content hash、signed/pinned/coverage。`CrossFormularyPackPin` 本身也只有三个 boolean。跨药种弃答项却在 `:457` 使用 `tcmSafetyEngineVersion`，没有独立 X1 engine version。

独立探针用完全相同的候选，只增加 `knowledgeDrugType:"TCM_PATENT"`：输出与 `outputHash` 发生变化（普通西药评估变成成分未展开弃答），但两次 `inputHash` 完全相同。这样审计无法凭输入哈希重现为何同一 code 得到不同跨药种结论；未来 cross-check pin/内容变化也不会改变输入哈希。

最小修复边界：将候选成分分类及其知识 release/version/hash、cross-check pack ID/version/content hash/签名钉扎/实际覆盖、独立 cross-formulary engine version 纳入规范化输入与运行证据；输出摘要使用正确的 X1 engine identity，不冒充 TCM engine。任何影响决策的分类或规则输入变化必须改变 `inputHash`。

必补测试：仅改变 `knowledgeDrugType`、知识 release/version、cross-check content hash、signed/pinned/coverage、engine version；断言 `inputHash` 相应变化，完全相同输入稳定重放。

### P1-4：规则包同时声明 `COVERED` 和空 pairwise，覆盖语义自相矛盾

`services/integration/resources/safety/clinic-p0-cross-check-v1.json:7-10` 与 loader 将 `CROSS_FORMULARY_MIX` 标记为 `COVERED`，同时 `pairwiseRules: []`。当前另一个 pin helper 返回 `hasPairwiseCoverage:false`，所以当前路径仍会弃答，但包正文自身作出了错误覆盖声明，loader 也没有执行“COVERED 但空规则族必须失败关闭”的一致性校验。

最小修复边界：空规则包应明确 `NOT_COVERED`（或项目约定的等价未覆盖状态），或者 loader 对 `COVERED + empty` 拒绝加载；未会签只是独立门禁，不能代替内容覆盖校验。后续真实 pairwise 规则必须有来源、版本、哈希及医师会签后才能声明覆盖。

必补测试：`COVERED + []` 拒绝；`NOT_COVERED + []` 可作为未覆盖候选身份但始终弃答；非空规则缺来源/签名仍不得生产钉扎。

## 独立执行证据

1. `pnpm install --frozen-lockfile --offline`：PASS，267 packages，Node 24.19.0。
2. X1 目标套件：9 files / 86 tests PASS。
3. 固定临床安全回归：4 files / 48 tests PASS。
4. 独立对抗探针：3 项 FAIL，分别复现未知编码默认 WESTERN、缺草稿仓储继续生成、分类改变但 `inputHash` 不变；探针已撤回。
5. integration `tsc --noEmit` PASS；改动 TS ESLint PASS；改动文件 Prettier PASS；`git diff --check` PASS。
6. `check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs --self-test` 与正式扫描全部 PASS。
7. PostgreSQL、真实 Medplum、浏览器 E2E：`NOT_TESTED`；`clinic.p0.cross-check` 医师会签：`BLOCKED`。
8. 收尾时 Git worktree 已成功注销；由于依赖目录仍占用，Git 未删除残留目录，受执行策略限制的 PowerShell 递归清理被拒绝。`C:/Temp/clinic-aci0245-review-da7b8b9-codex-vm` 仍残留本轮离线依赖目录，不再注册为 worktree，不是候选提交；需由本机维护者按核准流程清理。

## 下一次交接要求

实施者只在受控 ACI-0245 隔离候选内一次性修复 P1-1 至 P1-4，保留 T1、西药包、草稿/签方及未会签失败关闭边界，不启动 P1。交付新实施 SHA、治理 stamp tip、父 SHA、完整 changed/stamp paths，并把上述对抗探针纳入正式测试。由非实施者对新 exact SHA 再审；在此之前 ACI-0245 继续 `AWAITING_VALIDATION`，不得 merge/push/deploy。
