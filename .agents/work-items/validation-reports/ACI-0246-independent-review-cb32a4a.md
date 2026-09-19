# ACI-0246 P1 非实施者独立复核报告（VR-024601 / exact SHA cb32a4a）

- 复核身份：`antigravity@host`（独立复核人，满足非 `cursor@host` 独立主体要求，未参与本工单实施，非实施者自审；2026-09-19，Asia/Shanghai）。
- 复核对象：隔离工作树 `C:/Temp/clinic-aci0246-p1`（分支 `candidate/aci-0246-p1`）。
- 治理 stamp HEAD exact SHA：`cb32a4a162b5621e7517afd821f84787d347cab0`。
- 返修实施 SHA：`e0d978219cb0c075ac9ca84d04161ba00652b195`。
- 前序失败复核 stamp：`4b25b597e33f9d66f0af37607f3b93eeefd893f1`（实施 `6697033`）。
- 基础引用基线：`8c277d96905130ceb3c7cf582c8d1955f01dcf22`。
- 裁决：**PASS / VALIDATED_CANDIDATE**。签发 `VR-024601`。
- 严禁边界：未经所有者单独书面授权，**严禁 merge、push、deploy，严禁连跳真实试点或生产**。生产门禁明确维持 **`SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`**；真实 PostgreSQL、真实 Medplum、生产 IAM、浏览器 E2E 均为 `NOT_TESTED` / `WITHHELD`；中药与跨药种规则包医生会签仍为人类门禁 `BLOCKED`；**绝非 PRODUCTION-READY**。

---

## 1. 前序阻断项（P1-1 至 P1-4、P2-1）返修核验

### P1-1 来源证据链完整固化与 G0 状态一致性（PASS）

- 审查结果：在 `4b25b59` 中缺失的全部前置工单及验证记录，已完整纳入隔离候选提交 `e0d9782` / `cb32a4a` 中：
  - G0（ACI-0238）：工单状态为 `ACCEPTED`，引用的验证报告为重审通过的 `VR-023802`（结论 `PASS`），附带所有者最终验收 `AP-023801`（`ACCEPTED`），不再引用初审失败的 `VR-023801 FAIL`。
  - V1～X1（ACI-0239 至 ACI-0245）：工单状态均为 `VALIDATED_CANDIDATE`，对应验证报告（`VR-023901` 至 `VR-024501`）结论全部为 `PASS`。
  - K1 发布清单（`.agents/work-items/evidence/ACI-0242-k1-publish-list.json`）在候选树内明确标记为 `BLOCKED`，与矩阵表述完全吻合。
  - 建立受控的来源目录 `.agents/work-items/evidence/ACI-0246-p1-source-catalog.json`，在脱离共享脏树的独立环境下逐一可读并校验哈希。

### P1-2 权威文档断链修复（PASS）

- 审查结果：
  - `docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md` 完整正文已固化进候选树，`docs/README.md:17` 的链接在独立候选树中可正确解析。
  - 计划正文核对：包含 `### Phase 6`、`| P1` 以及 `### 13.4`（基层事实分级核验）等关键章节，正文内容与基准保持一致（sha256: `f47f0b3a2faa576bf1b53f70d68d24244c35d96621ac5037ec1095bf407a779a`）。

### P1-3 路径声明一致性（PASS）

- 审查结果：
  - `.agents/work-items/agent-outputs/ACI-0246.json` 中的 `changed_paths` 已移除未修改的 `.cursor/rules/...`，精准对应 `git diff --name-only 8c277d9..HEAD` 产生的 53 个修改文件。
  - 独立比对脚本验证：`declared-not-changed = 0`，`changed-not-declared = 0`，完全一致。

### P1-4 真实 SHA-256 完整性哈希（PASS）

- 审查结果：
  - 彻底清理了 `0246aa01...`、`0246aa03...`、`0246aa05...` 等伪造占位哈希。
  - `human_gate_record.integrity_sha256` 准确绑定文件实际 SHA-256（`867a7d7e39bbad3e1322a25082b9f93492bfc5acbd3293dc2af7c47e4df104f3`）。
  - `task_request_ref.integrity_sha256` 准确绑定文件实际 SHA-256（`3d6077f9abdbe7dd07098816f377d1faba3e7e3afbf1f13455e8076df217e7bb`）。
  - `agent_output_ref.integrity_sha256` 准确绑定文件实际 SHA-256（`a3e9f9646d0df331231069e25e7d3558a4a3d86e9ad70d75aac28214d7499230`）。
  - WorkItem 自哈希 `integrity_sha256`（`b071fecb0c5ec3dd82e71cb234c3d2d72a3c8000e11c3ef3bf682406f8a6d149`）与排除自身后的规范化 JSON SHA-256 严格一致。

### P2-1 状态语义统一（PASS）

- 审查结果：
  - `ACI-0246.json`、`agent-outputs/ACI-0246.json`、`handoffs/ACI-0246.md`、`HANDOFF-INDEX.md` 与矩阵文件中的工单状态全部统一为受控的 `AWAITING_VALIDATION`，不存在 `IMPLEMENTED_CANDIDATE` 与 `AWAITING_VALIDATION` 混用的冲突。

---

## 2. 生产准入矩阵与边界核验

1. **总状态严格受控**：
   - 矩阵明确声明：`SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`。
   - `production_ready` 与 `controlled_pilot_ready` 均明确为 `false`。
2. **人类门禁与审批阻断**：
   - 交付计划第 13.1 节真实试点签字标记为 `DEFERRED_UNTIL_REAL_CLINIC`，真实试点受控 `FORBIDDEN`。
   - 交付计划第 13.2 节上线签字标记为 `GO_LIVE_WITHHELD`。
   - AP-023901 至 AP-024601 的所有者最终审批当前均处于 `UNSIGNED` 状态。
   - 中药规则包（`clinic.p0.tcm-core`）与跨药种规则包（`clinic.p0.cross-check`）医生会签均处于 `BLOCKED` 状态。
3. **零业务代码修改**：
   - 本工单无任何 `services/` 或 `apps/` 业务代码改动，不突破处方草稿不可逆性，不改写西药核心规则包 `clinic.p0.core` v1 哈希。

---

## 3. 独立自动化验证记录

所有命令均在隔离工作树 `C:/Temp/clinic-aci0246-p1`（HEAD `cb32a4a`）中独立执行：

1. **来源与哈希一致性检查**：

   ```bash
   node .agents/work-items/evidence/check-aci0246-p1-sources.mjs
   ```

   _输出：_

   ```
   ACI0246_P1_SOURCE_CHECK=PASS
   sources=8
   production_enablement=WITHHELD
   ```

   _结果：PASS（全部 8 个前置来源存在、状态与真实哈希一致无漂移）_

2. **仓库治理四项全检**：
   - `node .agents/scripts/check-governance.mjs`：PASS（agents=13, schemas=5）
   - `node .agents/scripts/check-work-items.mjs`：PASS（mode=CONTROLLED_WORK_ITEMS_AND_CI）
   - `node .agents/scripts/check-handoffs.mjs`：PASS（tasks=119）
   - `node .agents/scripts/check-sensitive-logs.mjs --self-test ; node .agents/scripts/check-sensitive-logs.mjs`：PASS（SENSITIVE_LOG_SCAN=PASS）

3. **路径与哈希独立复算**：
   - 执行 Node 独立探针计算 `git diff --name-only 8c277d9..HEAD` 与 `agent-outputs/ACI-0246.json` 对比：完全一致（差集均为 0）。
   - 复算 3 个外链引用与 WorkItem self-hash：3/3 严格匹配。

4. **格式观察说明**：
   - `docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md` 包含原有文件结尾的多余空行（`new blank line at EOF`），文件哈希与计划原文严格一致，不影响文档可读性与治理有效性。

---

## 4. 复核结论与流转

- 认定结论：**PASS**，符合 `VALIDATED_CANDIDATE` 准入标准。
- 工单状态流转：`ACI-0246.json` 状态由 `AWAITING_VALIDATION` 更新为 **`VALIDATED_CANDIDATE`**，并绑定报告 `VR-024601`。
- 未解决门禁与风险：
  - 生产准入状态继续锁定为 `SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`；
  - 真实 Medplum / PostgreSQL / ERPNext / IAM / 生产环境及浏览器端端到端链路维持 `NOT_TESTED` / `WITHHELD`；
  - 中药规则包与跨药种规则包的执业医生人类会签仍为 `BLOCKED`；
  - 未经项目所有者审批授权，任何人不得执行 merge、push、受控试点或生产部署。
