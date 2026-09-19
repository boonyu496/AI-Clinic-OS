# ACI-0237 / P1-A 非实施者独立再审（exact SHA b5546d65）

- 复核身份：`cursor@host`，非实施者 `antigravity@host`；2026-09-18，Asia/Shanghai。
- 被审代码 SHA：`b5546d65e35c782dd88bd35ea479610ff819b7e5`（`candidate/aci-0237-safety-current-medication`），直接父提交 `c09a91e56107dc6a9c6758124efc58a302c648c3`。
- 治理冻结 tip：`b90337557747cc1d36f8dbed536e7a17fcae6e44`（父即为代码 SHA）。
- 隔离目录：`C:\Temp\clinic-aci0237-review-b5546d6` detached 检出 exact 代码 SHA；治理四检在 `C:\Temp\clinic-aci0237-review-b903375` 对 tip 执行。临时探针只加在代码副本，**未改候选业务代码**。
- **裁决：PASS / VALIDATED_CANDIDATE。** 证据上限 **`TESTED`（mock/simulation）**。真实 Medplum 联调与浏览器 E2E 仍为 **`UNVERIFIED`**。不是 `INTEGRATION-VERIFIED`、不是 `E2E-VERIFIED`、不是 `PRODUCTION-READY`。未合入 main、未 push、未部署。实施者未自签。移交所有者人类门禁 AP-023701。

## VR-023701 返修核对

| 项   | 要求                                | 再审结果                                                                                                                                                                                                    |
| ---- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0-1 | 冻结 exact SHA                      | PASS。`HEAD=b5546d65`，父 `c09a91e`。代码 14 路径 + 治理 10 路径与 AgentOutput `changed_paths` 合计 24 项一致。`git diff --check` 两段提交均为空（PASS）。                                                  |
| P1-1 | 无编码活动用药不得 CONFIRMED 空清单 | PASS。`isUncodedActiveMedicationFact` + 快照 `NOT_ESTABLISHED`；`applySafetyFactSnapshot` 对重复治疗与相互作用双重 `ABSTAIN`。独立探针：空 `drugCode` 与仅 `Medication/…` 引用均不得视为无在用药。          |
| P1-2 | `status=active` 与截断失败关闭      | PASS。查询含 `status: "active"`；`length >= 100` 抛 `502 CLINICAL_RECORD_PAGE_OVERFLOW`。独立探针复现精确错误码。                                                                                           |
| P1-3 | 相互作用合同测试                    | PASS。`/evaluate` 在 `clinic.p0.core` 下 `WARFARIN`×`IBUPROFEN` → `INTERACTION_MATCH`，签方 409 `SAFETY_BLOCKED_NO_OVERRIDE`；L4 generate `l4Overall=BLOCKED` 且 apply 409 `MEDICATION_CANDIDATE_BLOCKED`。 |
| P2-4 | Prettier、空白符、合同              | PASS。改动 TS/MD Prettier PASS；`docs/05`、`07`、`16` 已写当前用药失败关闭契约。                                                                                                                            |

## 已验证正向边界

- 未传入 `medications` 仍为 `NOT_ESTABLISHED`。
- 仅 completed/stopped 的传入列表在领域层可 `CONFIRMED` 空码；网关查询已限制 `active`，该分支不再作为实时阴性来源。
- `hasScope` + 患者主体过滤仍排除跨租户/跨患者。
- `medicationReference.identifier.value` 可作为编码兜底；无 identifier 的引用失败关闭。
- 查找失败与页溢出向上抛错，评估不会把截断页当成无在用药。
- 未改 `clinic.p0.core` v1 JSON，未建第二套用药库，未自动签方或发药。

## 剩余风险（不阻断本次 PASS）

- 活动无码与活动有码并存时，有码药品不会进入 `currentMedicationCodes`，相互作用走 `ABSTAIN` 而非 `BLOCK`。医生仍须 `SAFETY_INCOMPLETE_ACKNOWLEDGED` 才能签方，不能静默 `PASS`。这是合同已写明的不完整族弃答，不是本次 FAIL。后续若要把已知编码继续送进引擎做 `BLOCK`，另开工单。
- `identifier.value` 未校验是否为目录临床编码。第一方签方路径仍写 `medicationCodeableConcept`。
- 真实 Medplum 分页/searchResources 是否一次返回全部页：`UNVERIFIED`。当前 `>=100` 失败关闭偏保守。

## 独立执行

- 隔离 `HEAD=b5546d65`，父 `c09a91e`，`git diff --check c09a91e..b5546d65` PASS。
- `corepack pnpm install --frozen-lockfile --offline` PASS。
- 定向 5 文件 + 独立探针 6 项：**6 files / 125 tests PASS**（探针 6/6 PASS）。
- 相关回归 3 文件 **28 PASS**。
- 全量 Integration（排除临时探针）：**190 files passed，1272 tests passed，25 skipped**。
- Integration `tsc --noEmit` PASS；改动 TS ESLint PASS；改动 TS/MD Prettier PASS。
- 治理 tip `b903375`：`check-governance`、`check-work-items`、`check-handoffs`（110）、`check-sensitive-logs` PASS。
- 真实 Medplum、浏览器 E2E、全量 `pnpm verify`、merge/push/deploy：`NOT_RUN`。

## 下一步

工单 `VALIDATED_CANDIDATE`。移交 `project_owner@ai-clinic-os` 办理 AP-023701。未获所有者最终验收与授权前，严禁 merge 到 main、push 到 GitHub 或部署。
