# ACI-0246 P1 非实施者独立复核（exact SHA 4b25b59）

- 复核身份：`codex@vm`，非实施者；2026-09-19，Asia/Shanghai。
- 被审对象：治理 stamp HEAD `4b25b597e33f9d66f0af37607f3b93eeefd893f1`；直接父/实施 SHA `6697033b7fcbb1b91ce9415d22c6ee7ea46391cf`；实施父/共享基线 `8c277d96905130ceb3c7cf582c8d1955f01dcf22`。
- 独立环境：`C:/Temp/clinic-aci0246-review-4b25b59-codex-vm`，detached HEAD。候选文件未修改。
- **裁决：FAIL / REQUEST_CHANGES。** 工单回到 `AWAITING_VALIDATION`；不签发 `VR-024601 PASS`，不得 merge、push、deploy。矩阵继续保持 `PRODUCTION_ENABLEMENT_WITHHELD`；不是 `CONTROLLED_PILOT_READY`，不是 `PRODUCTION-READY`。

## 已确认通过的边界

- exact SHA 与两段父链正确，独立副本 clean；`git diff --check 8c277d9..4b25b59` PASS。
- 候选没有业务代码变更，也没有把中药、跨药种、真实试点或生产门禁误开；矩阵的现场/生产列保持 `BLOCKED`、`WITHHELD` 或 `NOT_TESTED`。
- 第 13.1/13.2 节仍未签，浏览器、真库、真实 Medplum/ERPNext、生产 IAM、现场与部署仍未测/未执行。
- Node 24.19.0 下 `check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs --self-test` 与正式扫描全部 PASS；这些检查只证明结构和敏感日志扫描，不证明矩阵事实来源正确。

## 一次性返修清单

### P1-1：冻结候选没有固化其声称的前置证据，且 G0 状态与 exact tree 直接冲突

矩阵把 G0 ACI-0238 写成 `ACCEPTED`，并把 ACI-0239～0245、K1 发布清单、VR 与 AP 状态作为 P1 结论依据；但 exact tree 中：

- `.agents/work-items/ACI-0238.json:6` 仍是 `AWAITING_VALIDATION`；
- `.agents/work-items/validation-reports/ACI-0238-independent-review.json:96` 的结论仍是 `FAIL`；
- ACI-0239～0245 的 WorkItem、相应 PASS ValidationReport，以及 `.agents/work-items/evidence/ACI-0242-k1-publish-list.json` 全部不存在；
- 矩阵却在 `.agents/work-items/evidence/ACI-0246-p1-enablement-matrix.md:39-60` 声称这些状态已成立。

因此，当前矩阵只能依赖共享脏树或候选提交之外的本机对象，无法从 `4b25b59` 单独重现。短 SHA 对象在本机 object database 中存在，不等于它们已成为该候选的可移交证据；候选未 push，另一台主机检出 exact SHA 时不能保证获得这些不可达对象。

最小修复边界：不需要叠 X1 业务代码。应在新的 P1 候选中固化一份可复现的来源清单，逐项记录完整 exact SHA、VR/AP ID、证据文件路径和真实 SHA-256，并把所依赖的治理/验证工件纳入候选或引用一个可获取的已提交治理基线。G0 必须引用实际通过的复核与接受记录，不能引用本候选内仍为 FAIL 的旧文件。

必补验证：在一个只含新 exact SHA、无共享脏树文件、无其他不可达本机对象的独立 clone/worktree 中，脚本逐项解析 ACI-0238～0245、K1/T1/X1、VR、AP 与签字状态；任何来源缺失或状态冲突时矩阵构建失败。

### P1-2：候选新增了指向不存在文件的权威文档入口

`docs/README.md:17` 新增 `docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md` 链接，但该文件不在 exact tree 中。ACI-0246 的目标和矩阵反复声称对照其第 10 节 P1 / Phase 6，复核者却无法在冻结候选内读取该计划，因而不能验证映射是否完整或是否误用第 13.1/13.2/13.4 节。

最小修复边界：把受控的 31 计划文件固化进新候选，或改为引用已提交、可解析的权威基线位置与 exact commit；`docs/README.md` 不得保留断链。

必补验证：运行文档链接检查，并在干净候选树中读取计划第 10 节、Phase 6 与 13.4 节，逐项对账矩阵。

### P1-3：AgentOutput 的 `changed_paths` 与真实提交范围不一致

`.agents/work-items/agent-outputs/ACI-0246.json:10-26` 声明 `.cursor/rules/medication-recommendation-execution.mdc` 被修改，但 `git diff --name-only 8c277d9..4b25b59` 中没有该路径。独立复核规范要求声明路径与真实 diff 逐项一致。

最小修复边界：按新候选的真实 base..stamp diff 重新生成 `changed_paths`；若区分实施提交与治理 stamp，分别记录 `changed_paths` 和 `stamp_paths`，禁止手工沿用领取阶段清单。

必补验证：集合对比脚本必须返回 declared-not-changed=0 且 changed-not-declared=0。

### P1-4：新治理引用使用伪造占位哈希，不能证明证据完整性

ACI-0246 WorkItem 中的引用哈希与实际文件 SHA-256 均不相符：

- `human_gate_record` 声明 `0246aa01…0246`，实际 `867a7d7e39bbad3e1322a25082b9f93492bfc5acbd3293dc2af7c47e4df104f3`；
- `task_request_ref` 声明 `0246aa03…0246`，实际 `3d6077f9abdbe7dd07098816f377d1faba3e7e3afbf1f13455e8076df217e7bb`；
- `agent_output_ref` 声明 `0246aa05…0246`，实际 `29d04ac8c825d52ecbef7afacd9ab4f6141e6cc5f1809ddc41f8065433e832d9`。

现有治理脚本只校验 64 位小写 hex 格式，所以这些占位值仍会得到绿色结果。对生产准入矩阵而言，这不能作为完整性证据。

最小修复边界：按仓库约定的规范化顺序生成真实引用哈希，并增加内容比对而非仅正则校验；若自哈希字段采用“排除本字段后规范化 JSON”的算法，需在报告中明确算法和独立复算命令。

必补验证：逐个 URI 读取目标文件并计算 SHA-256，所有引用必须 match=true；任一占位模式或不匹配均失败。

### P2-1：候选内部状态命名未统一

WorkItem/交接/index 写 `IMPLEMENTED_CANDIDATE`，AgentOutput 写 `AWAITING_VALIDATION`。两者可表达相邻阶段，但当前仓库没有在该候选中给出转换规则，导致下游聚合器可能产生不同状态。

最小修复边界：新候选在 WorkItem、AgentOutput、handoff、index 与矩阵中使用同一个受控状态；返修待再审期间统一为 `AWAITING_VALIDATION`。

## 独立执行证据

1. exact SHA/父链/clean worktree：PASS。
2. `git diff --check 8c277d9..4b25b59`：PASS。
3. 候选范围集合对比：FAIL，1 个 declared-not-changed 路径。
4. 冻结来源存在性与状态对账：FAIL；ACI-0239～0245、K1 清单、31 计划缺失，ACI-0238 状态/VR 与矩阵冲突。
5. 引用哈希复算：FAIL，3/3 WorkItem 引用不匹配。
6. 治理四检：PASS；说明当前校验器未覆盖上述语义与哈希一致性问题。
7. 业务测试、真实 PostgreSQL、真实 Medplum/ERPNext、浏览器 E2E、现场/试点/生产：本工单未改业务代码，全部 `NOT_TESTED` / `WITHHELD` / `BLOCKED`，不得据此升证据等级。

## 下一次交接要求

实施者只修复证据冻结、断链、路径清单、真实哈希和状态一致性；不要叠 X1 业务代码，不要实施 R1/生产能力，不要改变当前 fail-closed 现场与生产结论。交付新的实施 SHA、治理 stamp HEAD、父 SHA，以及能在无共享脏树环境中运行的来源/哈希一致性检查。由非实施者对新 exact SHA 再审；在此之前 ACI-0246 保持 `AWAITING_VALIDATION / FAIL / REQUEST_CHANGES`，不得 merge、push、deploy。
