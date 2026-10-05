# ACI-0305 实施计划与边界控制报告

- **工单编号**：ACI-0305
- **工单标题**：真实接诊走查缺陷治理与录音死代码清理
- **编制主体**：`antigravity@host`
- **编制时间**：2026-10-05 11:20 GMT+8
- **工单状态**：IMPLEMENTED / AWAITING_VALIDATION
- **治理原则**：严格边界、零过度治理、消除代码污染、保护生产稳定性

---

## 1. 背景与问题定义

项目所有者走查系统真实闭环（牙痛初诊患者张伟，经由录音采音、病历确认、AI 用药推荐、确定性安全核验、医生签方、财务缴费、药房发药、接诊归档）后反馈：
1. **录音页面已修改过两次，仍为不合理页面**：历史遗留的 `AppClinicalScribePanel.tsx` 页面曾被两次改动（commit `ebf8508c` 与 `39042dd6`），但实际上当前系统生产使用的是移动端扫码采音卡片（`RemoteClinicalScribeCard.tsx` + `ClinicalScribeCapturePage.tsx`）。陈旧代码长期滞留导致开发 AI 产生误判与重复修改，形成代码污染。
2. **就诊向导抽屉遮挡**：在主工作台中展开就诊向导折叠面板时，顶部胶囊患者栏 `.v4-patient-strip` 会拦截 `.v4-stepper-drawer summary` 的点击区域，导致操作困难。
3. **发药界面动线倒置**：药师发药视图中，【确认发药核验】主按钮被放在上方，而条码扫码输入框与“我已二次核对”复选框位于下方，违背“先核对条码、再勾选确认、最后发药出库”的操作直觉。
4. **安全事实确认后处方未自动联动重算**：医生在右侧“安全事实核实”面板点击确认提交过敏与风险后，左侧处方笺未能自动重新触发 Safety Engine 评估，仍提示需重新核验。
5. **FEFO 多批次库存报错技术晦涩**：当处方开出数量超过 ERPNext 最早效期单一批次库存时，系统抛出技术错误码 `multiBatchNotInScope`，老医生与药房操作员难以理解。
6. **移动端录音常亮降级提示过重**：非 HTTPS 移动端或无 WakeLock 权限时，弹出显眼红色警报，影响医生录音体验。

---

## 2. 治理与实施范围（Work Packages）

### WP-01: 过期死代码与孤立录音资产彻底清理（防止认知污染）
- **范围**：
  - 删除 `apps/doctor-web/src/AppClinicalScribePanel.tsx`（1069 行弃用组件）。
  - 删除 `apps/doctor-web/src/AppClinicalScribePanel.test.tsx`（843 行废弃测试）。
  - 删除 `apps/doctor-web/src/assets/figma/scribe-capture-marks.tsx`（未使用的静态切图标记）。
  - 删除 `apps/doctor-web/src/clinical-scribe/artifact-idempotency.ts` 及 `.test.ts`。
  - 清理 `styles.css` 中孤立废弃样式类，同时保留 `.scribe-capture-hint` 等空桩选择器，保障 `a11y-layout.test.tsx` 契约稳定。
- **保护对象**：
  - 严格保护当前活跃的生产采音体系：`RemoteClinicalScribeCard.tsx`、`ClinicalScribeCapturePage.tsx`、`AppScribeRuntimePanel.tsx`、`browser-pcm-wav.ts`、`qr-code-svg.ts`、`working-note-facts.ts`。

### WP-02: 接诊向导抽屉点击遮挡修复
- **范围**：
  - 在 `apps/doctor-web/src/styles.css` 中重写 `.v4-stepper-drawer` 与 `.v4-stepper-drawer summary`。
  - 显式赋予独立的外部边距（`margin: 6px 18px 12px !important;`）与层叠上下文（`position: relative; z-index: 2;`）。
  - 增强 summary 交互状态（圆角、平滑阴影、光标反馈），彻底解决点击穿透至 `.v4-patient-strip` 的问题。

### WP-03: 发药核验操作动线顺畅化
- **范围**：
  - 在 `apps/doctor-web/src/AppPrescriptionPanel.tsx` 发药工作台视图中调整 JSX 层次结构。
  - 将条码扫描核验输入区、扫码确认按钮、以及二次人工核对复选框提升至批次信息紧随位置。
  - 将【确认发药核验】主动作按钮移至扫码与确认项的正下方。
  - 形成“查验药品/批次 -> 扫描条形码 -> 勾选已复核 -> 点击确认发药 -> 查验扣库出库单据”的自上而下单向动线。

### WP-04: 安全事实核实与处方安全重算联动
- **范围**：
  - 在 `apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx` 中增加 `safetyConfirmedEpoch` 联动状态。
  - 在 `handleConfirmSafetyFacts()` 成功落库 Medplum FHIR 并在本地状态设置完成后，自增 `safetyConfirmedEpoch`。
  - 挂载 `useEffect`，当检测到未签署的处方草案存在时，自动调度 `handleRunSafetyEvaluation()`，实现无感刷新处方安全状态。

### WP-05: FEFO 多批次库存报错提示友好化
- **范围**：
  - 在 `services/integration/src/domain/dispensing.ts` 中优化 `multiBatchNotInScope` 错误信息。
  - 升级为：“所开药品数量超过最早到期批次可用量（当前版本仅支持单批次发药）；请核对数量、分单发药或补充该批次。”

### WP-06: 移动端 H5 采音常亮提示弱化
- **范围**：
  - 在 `apps/doctor-web/src/ClinicalScribeCapturePage.tsx` 中将 Screen WakeLock 请求被拒绝时的错误提示级别弱化为调试日志，避免在页面主视觉展示非致命错误条。

### WP-07: 全量测试门禁与质量闭环
- **范围**：
  - 对 `@ai-clinic/doctor-web` 与 `@ai-clinic/integration` 执行全量 Vitest 单元测试和 TypeScript 类型检查，确保 100% 绿色无断裂。

---

## 3. 边界与非目标（Non-Goals & Anti-Overgovernance）

1. **绝不变更底层数据所有权**：Medplum FHIR 依然是临床事实唯一来源，ERPNext 依然是库存与账务唯一来源。
2. **绝不放宽临床安全门禁**：处方签署必须经过医师显式认证与 Safety Engine 确定性校验，发药必须校验批次与真实库存。
3. **零投机性重构**：不引入未经论证的外部库，不修改数据库表结构，不编写投机性复杂逻辑，遵循最小代码变动。
