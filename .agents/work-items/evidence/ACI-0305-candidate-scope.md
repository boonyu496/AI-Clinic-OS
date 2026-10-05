# ACI-0305 候选提交范围与路径清单

- **基线/父提交 (Parent SHA)**：`97a734c615b9440aafc01fecb75cb0ebd204b450`
- **实施主体**：`antigravity@host`
- **预定独立复核主体**：`copilot@host` / `codex@host`
- **终验主体**：`project_owner@ai-clinic-os`
- **候选提交 SHA (Candidate SHA)**：由本次候选提交生成并在 `AI-HANDOFF.md` 与 `ACI-0305.md` 中给出。
- **单提交 `git diff --name-only <parent_sha>..HEAD` 包含下列 24 个路径**：

```text
.agents/work-items/ACI-0305.json
.agents/work-items/agent-outputs/ACI-0305.json
.agents/work-items/evidence/ACI-0305-candidate-scope.md
.agents/work-items/evidence/ACI-0305-implementation-plan.md
.agents/work-items/evidence/ACI-0305-test-receipt.md
.agents/work-items/handoffs/ACI-0305.md
.agents/work-items/handoffs/HANDOFF-INDEX.md
.agents/work-items/task-requests/ACI-0305.json
apps/doctor-web/src/App.test.tsx
apps/doctor-web/src/AppClinicalScribePanel.test.tsx
apps/doctor-web/src/AppClinicalScribePanel.tsx
apps/doctor-web/src/AppPrescriptionPanel.tsx
apps/doctor-web/src/ClinicalScribeCapturePage.tsx
apps/doctor-web/src/assets/figma/scribe-capture-marks.tsx
apps/doctor-web/src/clinical-scribe/artifact-idempotency.test.ts
apps/doctor-web/src/clinical-scribe/artifact-idempotency.ts
apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx
apps/doctor-web/src/styles.css
apps/doctor-web/src/workspace/prescription-usage-copy.ts
apps/doctor-web/src/workspace/visit-v4-status.ts
docs/governance/LIVE-DOCTOR-WALKTHROUGH-TOOTHACHE-REPORT-2026-10-05.md
services/integration/src/domain/dispensing.ts
services/integration/src/testing/beijing-dual-host-production-bom.test.ts
services/integration/src/testing/production-dex-template.test.ts
```

- **说明**：
  1. 废弃本地采音组件及附属测试 `AppClinicalScribePanel.*`、`scribe-capture-marks.tsx`、`artifact-idempotency.*` 物理删除，消除多轮认知污染；
  2. `DoctorWorkspacePanel.tsx` 完成接诊向导抽屉与患者横条的 DOM 结构解耦，并建立基于 `lastEvaluatedSafetyEpoch` 的防竞态安全事实自动重算联动；在 `App.test.tsx` 增加 3 项靶向回归测试（草稿先/后到达时序及失败分支）；
  3. `AppPrescriptionPanel.tsx` 发药工作台动线顺畅化，扫码核验与二次勾选前置于确认发药主操作；
  4. `dispensing.ts` FEFO 多批次库存报错友好化；
  5. `ClinicalScribeCapturePage.tsx` 静默移动端屏幕常亮 API 降级报错；
  6. 前端 doctor-web 53 套件 288 项用例、后端 integration 215 套件 1647 项用例 100% PASS。
