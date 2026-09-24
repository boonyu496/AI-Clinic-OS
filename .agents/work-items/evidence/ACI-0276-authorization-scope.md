# ACI-0276 Authorization & Boundary Proof

- Task ID: ACI-0276
- Title: 旗舰诊疗座舱第 3 阶段：护士端与收费发药页信息重塑、去重清洗与 Jev 深入微视觉
- Principal: antigravity@host
- Authorization Source: Project Owner explicit instruction ("继续第3阶段")
- Scope:
  - `apps/doctor-web/src/workspace/BillingShellPage.tsx`: 去除底部多余的第二重免责提示框，保留 AppBillingPanel 权威且具备就诊动态绑定的财务边界告示；
  - `apps/doctor-web/src/AppointmentQueuePanel.tsx`: 增加可选 `hideActionsBar?: boolean` 属性（默认 false），支持在嵌入护士今日工作台时隐藏重复按钮行；
  - `apps/doctor-web/src/workspace/NurseWorkspaceView.tsx`: 在今日护理页面向 AppointmentQueuePanel 传入 `hideActionsBar`，彻底消除大卡片与下方按钮行的重复冗余（F-06）；
  - `packages/ui/src/styles.css`: 全局升级 `StatusBadge`（`.clinic-status`）为 Jane App 风格半透明彩色状态胶囊体系（--clinic-pill-*），圆角 9999px，轻透质感；
  - `apps/doctor-web/src/styles.css`: 升级护士工作台卡片（`.nurse-cta`）为 Jane 风格柔和微阴影与 4px 医疗安全条；升级收费发药步骤条（`.billing-stepper`）；增加 AI 结构化处方标签（`.v4-drug-tag-ai`）与 Jev System One 低置信度波浪线交互样式（`.remote-scribe-field--uncertain`, `.v4-jev-uncertainty`）；
  - 测试补充：`AppointmentQueuePanel.test.tsx`、`NurseWorkspaceView.test.tsx`、`BillingShellPage.test.tsx` 与 `a11y-layout.test.tsx` 回归断言。
- Invariants & Safety Guardrails:
  - 纯前端表现层、组件微交互与去重优化；
  - 零侵入 Medplum/ERPNext 数据事实源；
  - 不改变任何权限校验、计费、发药或签方业务逻辑；
  - 维持 `GO_LIVE_WITHHELD`。
