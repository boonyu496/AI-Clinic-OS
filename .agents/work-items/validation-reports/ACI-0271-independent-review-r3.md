# ACI-0271 N3 试点前门禁第三轮独立复核

- 报告编号：`VR-027103`；裁决：**`FAIL / REQUEST_CHANGES`**。
- 实施主体：`antigravity@host`；独立复核：`codex@host`；最终审批主体：`project_owner@ai-clinic-os`。
- Candidate Commit：`2fe92ebc9190e319970e32206c73fe26e3c32478`；Parent Commit：`cbea6fbd5603051bd4d6d8081ae64ef06c70684f`。
- 复核环境：`C:\Temp\clinic-aci0271-review-2fe92ebc`，干净 detached exact-SHA 工作树；无依赖负例环境：`C:\Temp\clinic-aci0271-probe-no-deps-2fe9`，同一 SHA、未安装依赖。候选脚本 SHA-256：`f5d66832256a2f41953ba28a6a575445c86ac2f11a2c4f7f7816728ebe9b081e`。
- 所有实际机检只涉及静态、合成和单元测试；未连接生产或患者数据。`GO_LIVE_WITHHELD` 不变，工单仍须 `AWAITING_VALIDATION`，不得据此签署现场/上线门禁或最终验收。

## 已关闭的上轮问题

`VR-027102` 的 P0 子测试跳过假阳性已关闭：在无 `node_modules` 的独立 exact-SHA 工作树运行普通 CLI，因找不到 Vitest 以退出码 1 拒绝，未输出审计通过；`runSubprocesses:false` 的负例在本候选自测中拒绝。正常 CLI 与 `test:pre-pilot-gates` 均通过，专项告警与现场走查领域测试实际执行。旧 ACI-0134 自测已如实更名为 `recoveryLabAlgorithmSelfTest`，T-05 单独列为 `t05RecoveryLabEvidence`；`docs/26` 对 §13.1 的合成/静态证据等级已降级。AgentOutput 与 WorkItem 排除自引用键后的 compact JSON 自哈希均匹配。上述关闭项不抵消以下阻断。

## 本轮阻断项与一次性返修要求

1. **[P0] T-05 验收报告可被同编号伪 PASS 替代，审计仍签发通过。** `run-n3-pre-pilot-gates-audit.mjs:102-123` 仅比较独立报告的 `report_id` 与 `conclusion`，没有把报告原始字节 SHA-256 对照 `AP-027001.accepted_validation_chain[0].integrity_sha256`，也没有核对报告的 `commit_or_tree_ref`、`reviewed_script_sha256` 与接受候选。真实 AP 指向的报告字节哈希为 `34add3cc...71bab4265`，该引用本身在本轮独立核验为匹配；但审计代码没有核验。独立负例在候选树外创建一份仅含 `report_id=VR-027007`、`conclusion=PASS`，同时候选 SHA 和脚本 SHA 均为零值的伪报告（SHA-256 `e322b4b18427fff19da2521a6df05191a8c08dd222b2bf8b0ed384a2f455a8f5`），通过公开的 `t05ReviewReportPath` 注入，调用 `verifyN3PrePilotGates(process.cwd(), {t05ReviewReportPath: ...})`。实测退出码 0、`ok:true`、`t05RecoveryLabEvidence:PASS_ACCEPTED_EVIDENCE`、`prePilotGateAudit:PASS_SYNTHETIC`。候选工作树源文件未修改。最小返修：按接受记录中绑定的报告 URI 和 SHA-256 验证报告原始字节，再核对报告 exact candidate SHA、被审脚本哈希、裁决与 AP 记录一致；异常、缺字段、哈希不匹配时 fail closed。加入“同编号伪 PASS / 错 SHA / 错脚本哈希”负例，均不得签发 N3 已审计。
2. **[P1] 候选工程格式门禁失败。** `corepack pnpm format:check` 退出码 1，Prettier 指出 `docs/governance/NEXT-TASK-ROADMAP.md`。这是本候选相对父提交的变更路径之一，与工单“prettier 100% PASS”验收条件相抵触；交接中声称全量格式 PASS 不能替代独立复跑。请在新候选中修正该文件格式，复跑完整格式门禁。
3. **[P2] AgentOutput 的 `changed_paths` 不是 exact-SHA 提交差异。** `git diff --name-only HEAD^ HEAD` 实得 10 条路径；清单遗漏本提交改写的 `ACI-0271-independent-review-r2.md/.json` 两条，却额外列出本提交未改的 `docs/README.md`、`AI-ONDUTY.md`、`AI-HANDOFF.md` 和不属于 Git 提交的 `C:\Temp\ai-clinic-os-handoff.md`。自哈希虽有效，但其内容仍是错误的提交清单。按实际 Git diff 填列，工作树外临时快照另行说明，不混入 `changed_paths`。

## 独立实测结果

| 检查 | 结果 |
| --- | --- |
| exact SHA、父提交、clean detached、`git diff --check`、真实 AP/VR 引用字节哈希、自哈希 | PASS；AgentOutput changed_paths 对账 FAIL |
| `corepack pnpm install --frozen-lockfile` | PASS；锁文件未改 |
| 正常 CLI、`test:pre-pilot-gates`，无 Vitest 独立负例 | 正常路径 PASS；缺依赖正确拒绝 |
| 同编号伪 PASS 报告注入 | **FAIL**；错误签发 `ok:true` 与 T-05 已接受证据 |
| `test:alert-ops`、`test:field-walkthrough`、`test:pilot-monitor`、`test:p0-rehearsal`、`test:go-live-decision` | PASS；告警 8/8、现场走查 4/4；其余为合成自测 |
| `lint`、`format:check`、`typecheck`、`build` | lint/typecheck/build PASS；format:check **FAIL**；build 有大 chunk 警告 |
| `validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs`、`validate:deployment-security` | PASS；部署安全仅为 development/test 范围 |
| `corepack pnpm test` | PASS；Integration 1442 passed / 36 skipped，Doctor Web 256 passed，design tokens 4 passed |

本轮没有重做 PostgreSQL 16/17 的 T-05 隔离恢复实测；仅审计 N3 脚本对已验收 `AP-027001 / VR-027007` 的引用逻辑。没有实测 Medplum/ERPNext、真实身份/告警送达、打印扫码设备、纸质实物、医生走查或第 13.1/13.2 节签署。此报告不是生产、临床或上线批准。实施者提交新 exact SHA 后，应由非实施者复核上述三项和全量门禁；此前不得最终验收、merge、push、deploy 或解除 `GO_LIVE_WITHHELD`。
