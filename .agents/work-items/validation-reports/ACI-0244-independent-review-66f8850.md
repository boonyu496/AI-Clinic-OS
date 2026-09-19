# ACI-0244 T1 非实施者独立复核（exact SHA 66f8850）

- 复核身份：`codex@vm`，非实施者；2026-09-19，Asia/Shanghai。
- 被审对象：治理冻结 tip `66f8850064221f908d51a239007c15a682307e9d`；直接父/实施 SHA `2a301c85960f8a4ade5f85f5374f3ce8702402c0`；实施父/E1 已验证基线 `50633f68ac1bdf383fafeee5005e2b57b9697a6a`。
- 独立环境：`C:/Temp/clinic-aci0244-review-66f8850-codex-vm`，detached HEAD；候选业务代码未修改。临时对抗探针只存在于复核副本且已撤回。
- **裁决：FAIL / REQUEST_CHANGES。** 工单维持 `AWAITING_VALIDATION`；不签发 `VR-024401 PASS`，不得 merge、push、deploy。当前证据只到领域/路由模拟 `TESTED`；PostgreSQL、浏览器 E2E 与生产均 `NOT_TESTED`，不是 `PRODUCTION-READY`。

## 已确认通过的边界

- exact SHA、两段父链正确；实施 14 个路径与 AgentOutput `changed_paths` 完全一致，治理 stamp 8 个路径与 `stamp_paths` 完全一致；`git diff --check` PASS。
- 原有定向 6 文件 62 测试 PASS；相关回归 3 文件 48 测试 PASS；integration `tsc --noEmit`、改动 TS ESLint、改动文件 Prettier PASS；治理四检 PASS。
- 已确认未改写 `clinic.p0.core` v1 资源；未会签中药包继续 `productionPinned=false`，中药引擎 PASS 不提升 `l4SafetyPassed`；跨药种仍结构化弃答；apply 既有草稿边界未在本候选中扩张。

## 一次性返修清单

### P1-1：真实候选路由没有把已录入方剂组成接入展开器

`services/integration/src/adapters/medication-candidates/synthetic-medication-candidate-proposer.ts:65-75` 只从 Evidence Pack 生成 `candidateId/kind/code/displayName/evidence`，不读取或输出 `formulaComposition`、`herbAmountG`、`herbProcessing`。`services/integration/src/routes/medication-candidates.ts:382-433` 的 enrichment 只处理 `WESTERN_DRUG`，中药直接 `return cand`。仓储端虽已有 `listFormulas`（`services/integration/src/ports/knowledge-reference-catalog-repository.ts:114`），该调用链没有使用它。

结果是默认运行时提出器产生的每个 `TCM_FORMULA` 都在 `tcm-formula-expansion.ts:91-94` 进入 `TCM_FORMULA_COMPOSITION_UNEXPANDED`；现有“整方展开成功”测试均由测试代码直接注入 `formulaComposition`，没有证明 `POST /v1/encounters/:encounterId/medication-candidates` 能从本诊所 `ACTIVE+APPROVED` 方剂到达逐味检查。`docs/05-INTEGRATION-CONTRACT.md` 对该路由“必须展开组成”的陈述因此高于实际实现。

最小修复边界：在既有 Knowledge repository/提出器 enrichment 内，按同 tenant/clinic、精确 `releaseId + formulaCode` 读取当前 `ACTIVE+APPROVED` 方剂及其逐味来源；把可重现的 herb code/name、用量、炮制、来源版本绑定到候选，再进入现有展开器。不得让模型编造组成或剂量，不得新建第二套知识库。缺失、歧义、撤回或版本不匹配必须结构化弃答。

必补测试：从实际知识仓储夹具发布完整方剂，经默认 `SyntheticMedicationCandidateProposer` 和真实路由生成候选，证明十八反/十九畏、同物异名累计量会命中；旧方缺字段、撤回 release、跨诊所同码、版本变化均弃答。测试不得直接手工构造 `ProposedMedicationCandidate.formulaComposition` 来替代接线证据。

### P1-2：`amountG` 只校验非空，非法剂量穿过“已建立”门后才抛异常

`services/integration/src/routes/knowledge-clinic-formulas.ts:45` 接受任意 1～32 字符串作为 `amountG`；`services/integration/src/domain/tcm-formula-expansion.ts:40-42,53-59` 同样只判断 trim 后非空。独立探针对 `amountG` 分别传入 `"abc"`、`"0"`、`"-1"`，首个值实际返回 `{ ok: true }`，未按预期得到 `TCM_AMOUNT_NOT_ESTABLISHED`。非法值随后才在 `evaluateTcmPrescriptionSafety` 的正十进制 schema 解析中抛错；候选路由外层 `catch` 又将其泛化为 `KNOWLEDGE_UNAVAILABLE`，丢失明确的剂量失败语义。

最小修复边界：复用单一正十进制克数 schema，在知识录入入口和候选/持久数据信任边界都验证规范化的 `amountG > 0`；历史脏值不得抛出未分类异常，必须结构化 `TCM_AMOUNT_NOT_ESTABLISHED`（或更精确、稳定的 TCM 剂量错误）并保持不可选。不得使用 `Number` 宽松解析或回填 9g。

必补测试：空白、非数字、零、负数、指数写法、NaN/Infinity、超长/超范围、小数合法值；分别覆盖领域展开、知识 author API、持久旧数据进入候选路由，断言无 500、无通用 `KNOWLEDGE_UNAVAILABLE`、无候选可选、无草稿写入。

### P1-3：炮制字段只做“非空字符串”门禁，未执行炮制规则或来源核验

`services/integration/src/domain/tcm-formula-expansion.ts:36-38` 把任意非空字符串视为炮制已建立；`expandHerbLine` 返回的 `TcmPrescriptionHerbLine` 在 `:60-69` 丢弃 `processing`。全仓中药安全代码没有读取该字段，也没有炮制规则/来源映射。因此 `processing="任意文本"` 与 `RAW/PREPARED` 等值效果相同；候选可以进入配伍/剂量引擎，但并未完成工单要求的“炮制检查”。

最小修复边界：先在受控合同中定义可追溯的炮制身份/枚举及其来源版本；将炮制信息保留到 TCM Safety Engine 输入，并由会签规则族决定 PASS/BLOCKED/ABSTAIN。若当前规则包没有覆盖该药材/炮制组合，应明确 ABSTAIN；不能把“字段非空”描述为“炮制检查通过”。在诊所医生会签发生前继续保持生产关闭。

必补测试：未知炮制值、空白、与药材不适用的炮制、来源撤回/版本变化、规则族未覆盖、有效受控值；断言未知或未覆盖均 ABSTAIN，字段确实参与 input/output hash 与安全结果。

## 独立执行证据

1. `pnpm install --frozen-lockfile --offline`：PASS，267 packages，Node 24.19.0。
2. 目标套件：6 files / 62 tests PASS。
3. 相关回归：3 files / 48 tests PASS。
4. 独立非法剂量探针：1 FAIL / 5 PASS；`amountG="abc"` 被展开器错误接受为 `ok:true`。探针已从副本撤回，副本恢复 clean。
5. integration `tsc --noEmit`：PASS；改动 TS ESLint：PASS；改动文件 Prettier：PASS。
6. `check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs`：全部 PASS。
7. PostgreSQL、真实 Medplum、浏览器 E2E：`NOT_TESTED`；诊所医生对 `clinic.p0.tcm-core` 的人类会签：`BLOCKED`。

## 下一次交接要求

实施者应在受控隔离候选内一次性修复 P1-1 至 P1-3，保留西药包、跨药种与草稿边界，不启动 X1/P1。交付新的实施 SHA、治理 tip、父 SHA、完整 changed/stamp paths，并补上述正式负例。由非实施者对新 exact SHA 再审；在此之前 ACI-0244 继续 `AWAITING_VALIDATION`，不得 merge/push/deploy。
