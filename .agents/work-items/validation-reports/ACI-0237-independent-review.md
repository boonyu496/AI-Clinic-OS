# ACI-0237 / P1-A 非实施者独立复核

- 复核身份：`cursor@host`，非实施者 `antigravity@host`；2026-09-18，Asia/Shanghai。
- 工单指定验证主体原为 `copilot@host`。项目所有者在本会话明确要求当前 AI 复核，故由 `cursor@host` 执行 VR-023701。
- 被审对象：**没有冻结候选 SHA。** AgentOutput `code_sha` 与 `base_sha` 均为 `c09a91e56107dc6a9c6758124efc58a302c648c3`（当前 `main` HEAD）。业务改动仍在共享工作树未提交。按 `INDEPENDENT-REVIEW-PROTOCOL.md` 第 0/2 条，独立复核只认 exact SHA，不把未固化工作树标为通过。
- 隔离取证：在 `C:\Temp\clinic-aci0237-review-dirty` 以 detached `c09a91e` 建 worktree，再叠加上实施者未提交文件，仅用于对抗探针与独立复跑。临时探针 `services/integration/src/domain/aci0237-independent-review-probe.test.ts` 只存在于该副本，**未写入候选**。
- **裁决：FAIL / REQUEST_CHANGES。** 工单维持 `AWAITING_VALIDATION`；不合入、不推送、不部署，不自行接受。实施者自测绿灯不能覆盖下列安全负例，也不能替代冻结 SHA。

## 已验证的正向边界

- 未传入 `medications`（`undefined`）时 `CURRENT_MEDICATION` 保持 `NOT_ESTABLISHED`，不把缺省当成无在用药。
- `status !== "active"`（含 completed / stopped / draft / on-hold / cancelled / entered-in-error / unknown）不进入 `currentMedicationCodes`。
- `MedplumClinicalGateway.listMedicationRequests` 在返回后执行 `hasScope` 与 `Patient/` 主体匹配；网关单测排除跨租户与跨患者资源。
- 处方 `/evaluate` 与 L4 `/medication-candidates` 均并发调用 `listMedicationRequests` 并注入 `assembleSafetyFactSnapshot`。
- 查找失败会向上抛出，评估路由探针返回 5xx 且无 `data`。
- 当快照里已经有可用 `drugCode` 时，Safety Engine 对 `clinic.p0.core` 的 `WARFARIN`×`IBUPROFEN` 相互作用可 `BLOCK`（领域探针 PASS）。
- 处方评估路由已有 `DUPLICATE_THERAPY_DRUG` mock 端到端用例。
- 未创建第二套患者用药库，未改 `clinic.p0.core` v1 正文，未自动签方或发药。
- 以上仅到静态与 mock/simulation。真实 Medplum 联调 `NOT_RUN`。不是 `INTEGRATION-VERIFIED`、不是 `E2E-VERIFIED`、不是 `PRODUCTION-READY`。

## 一次性返修清单

### P0-1：候选未提交，无法按 exact SHA 独立取证

AgentOutput `code_sha` = `c09a91e56107dc6a9c6758124efc58a302c648c3`，与 `main` HEAD / `base_sha` 相同。共享工作树仍有 12 个已修改文件与 7 个未跟踪文件。独立复核协议禁止把未固化工作树标为 PASS。

修复边界：实施者在受控隔离候选内提交完整代码与治理工件，交付新的 **code SHA、parent SHA、治理 tip**，更新 AgentOutput `changed_paths` 与自哈希。由非实施者对 **exact SHA** 再审。在此之前不得进入人类最终验收。

必补检查：`git rev-parse HEAD` 与 AgentOutput `code_sha` 一致；`git log -1 --pretty=%P` 与 parent 一致；`git diff --name-only <parent>..HEAD` 与 `changed_paths` 逐项一致。

### P1-1：无法编码的活动用药被当成“已确认无在用药”

`medication-record.ts:26-34` 的 `isConfirmedActiveMedicationFact` 在 `status === "active"` 但 `drugCode` 为空或空白时返回 false。`safety-fact-snapshot.ts:380-407` 随后把过滤后的空列表标为 `CONFIRMED`（“未见活动在用药记录”）。

`toMedicationRequestDto`（`medplum-clinical-gateway.ts:1031-1052`）只读 `medicationCodeableConcept.coding[].code`，忽略 `medicationReference`，无编码时写出 `drugCode: ""`。

独立探针：仅一条 `status=active, drugCode=""` 的事实源 → 实际 `CURRENT_MEDICATION=CONFIRMED` 且 `currentMedicationCodes=[]`。重复治疗与相互作用因此按“无在用药”放行。

修复边界：查询已返回、但存在 `status=active` 且无法得到非空正式药品编码的项目时，该检查族必须 `NOT_ESTABLISHED` 或 `CONFLICT`，不得 `CONFIRMED`。网关应对 `medicationReference` / 无编码活动医嘱失败关闭，或先解析出编码再进入快照。空数组表示“已完整查询且没有任何活动项”时才允许 `CONFIRMED`。

必补测试：仅 `medicationReference`、仅空 coding、空白 coding、活动无码与已停止有码混合；断言评估不得 `PASS`，`CURRENT_MEDICATION` 不得 `CONFIRMED`。

### P1-2：未按 active 过滤且无分页完整性证明，空结果仍 CONFIRMED

`listMedicationRequests` 查询为 `subject + _tag + _sort=-_lastUpdated + _count=100`，**没有 `status=active`**。独立探针实际调用参数即为上述四项。快照对 100 条 `completed` 仍标 `CONFIRMED`（“未见活动在用药”）。

工单安全默认是 `FAIL_CLOSED_ABSTAIN`。过敏空列表是 `NOT_ESTABLISHED`；当前用药在“已查询”后改为 `CONFIRMED`，因此查询不完整会变成重复治疗/相互作用放行。

修复边界：FHIR 查询必须限制活动医嘱（至少 `status=active`）。若使用 `_count` 页大小，必须跟随全部下一页或在可能截断时失败关闭（抛稳定错误 / 族状态 `NOT_ESTABLISHED`），禁止把截断页当成完整阴性。不得把“最近 100 条历史完成医嘱”解释为无在用药。

必补测试：查询参数含 `status=active`；返回长度等于页上限时失败关闭；历史 completed 不得把活动医嘱挤出后仍 `CONFIRMED`。

### P1-3：验收要求的相互作用拦截测试未落到新路径

工单验收条件写明“处方重复用药拦截与相互作用拦截”。现有 `/evaluate` 只覆盖 `DUPLICATE_THERAPY_DRUG`，且使用空规则包。`medication-candidates.test.ts` 仅把 `listMedicationRequests` mock 成 `[]`，没有活动在用药下的 L4 阻断/弃答。领域层 `WARFARIN`×`IBUPROFEN` 探针证明引擎本身能 BLOCK，但新快照注入路径没有合同级相互作用回归。

修复边界：用已会签 `clinic.p0.core` v1（不得改正文）在 `/evaluate` 与 `/medication-candidates` 各补一条：当前活动 `MedicationRequest` 触发 `INTERACTION_MATCH` 且不得签方/apply。保留现有重复治疗用例。

### P2-4：切片 Prettier 与交接空白符

隔离复跑：`prettier --check services/integration/src/domain/safety-fact-snapshot.ts` FAIL。`git diff --check` 对实施者追加的 `AI-HANDOFF.md` 记录报 trailing whitespace。HANDOFF-INDEX 仍写 ACI-0237 `IN_PROGRESS`，与工单 `AWAITING_VALIDATION` 不一致。`docs/05-INTEGRATION-CONTRACT.md`、`docs/07-AI-CLINICAL-SAFETY.md`、`docs/16-TEST-STRATEGY.md` 未记载当前用药改从 Medplum `MedicationRequest` 读取。

修复边界：对改动 TS 跑 Prettier；交接记录去掉行尾空白；索引与工单状态对齐；按允许路径同步 BASELINE 合同一句：服务端快照读取租户范围内活动 `MedicationRequest`，缺编码或查询不完整不得视为无在用药。

## 独立执行与证据等级

- 无 exact candidate SHA。隔离目录 `C:\Temp\clinic-aci0237-review-dirty` 为 `c09a91e` + 未提交叠加。`git diff --check` FAIL（`AI-HANDOFF.md` 行尾空白）。
- `corepack pnpm install --frozen-lockfile --offline` PASS。
- 实施者定向 5 文件 **PASS**（`medication-record` / `safety-fact-snapshot` / `medplum-clinical-gateway` / `prescriptions` / `medication-candidates`）。
- 独立探针 6 项：3 FAIL（P1-1 无码活动仍 CONFIRMED；P1-2 completed 满页仍 CONFIRMED；查询无 `status=active`）；3 PASS（领域相互作用 BLOCK；评估在 `listMedicationRequests` 抛错时 5xx；截断探针因断言过宽匹配到 `CLINICAL_*` 不计为通过证据）。
- 相关回归 3 文件 28 PASS（`prescription-safety`、`clinical-safety-regression.suite`、`prescription-safety` 路由）。
- 全量 Integration（排除临时探针）：**190 files passed，1261 tests passed，25 skipped**。
- Integration `tsc --noEmit` PASS。改动 TS 切片 ESLint PASS。`safety-fact-snapshot.ts` Prettier FAIL。
- 治理：`check-governance`、`check-work-items`、`check-handoffs`（110）、`check-sensitive-logs` PASS。工单占位 `integrity_sha256` 仅过格式检查，不是内容哈希证据。
- 真实 Medplum、浏览器 E2E、全量 `pnpm verify`、merge/push/deploy：`NOT_RUN`。当前证据上限 mock/simulation；**不能**标独立验证 PASS。

## 下一次交接要求

实施者只在受控隔离候选内按 P0-1 至 P2-4 一次性修复，保留工单非目标：不改已会签规则包正文、不把已停止/已完成算作活动用药、不建第二套用药库、不自动签方、不自签/merge/push/deploy。交付新 code SHA、parent SHA、更新后的 `changed_paths` 与正式负例。由非实施者对 exact SHA 再审。在此之前工单继续 `AWAITING_VALIDATION`。
