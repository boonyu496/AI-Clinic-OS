# ACI-0233 / WP-3.3 第二轮 exact-SHA 独立复核

- 复核者：`codex@host`（非实施者）；2026-09-17 Asia/Shanghai。
- 代码 SHA：`b2a6ed5ca92ac30b0af18b56c35f917d86db3691`；其父为旧治理 pin `f77600d97ba9a8522afe4233818509c282871f96`。新治理 tip：`f3bc9f66037da2bc5c155b04c5fab874523fd8a3`，直接父为上述代码 SHA。
- 独立检出：`C:\Temp\clinic-aci0233-review-b2a6`，detached 于新 tip；候选业务代码未修改。原 `D:` 隔离树在本复核进程不可访问。唯一临时探针为该克隆中未跟踪的 `VisiblePrescriptionDraftTable.independent-probe.test.ts`，不是候选提交。
- **裁决：FAIL / REQUEST_CHANGES；ACI-0233 仍 AWAITING_VALIDATION。** F3（BLOCKED 双重门禁）、F5（跨 Encounter 迟到响应）和大部分 F1/F4 的修复在代码及定向测试中成立；F2 的新增处方删除写路径与真实 API 契约冲突，且有提交结果不明时的错误恢复缺口。下列要求请一次性处理。

## 必须返修的发现

1. **R2-1 / 删除唯一处方行必定被真实服务端拒绝（高）**。`apps/doctor-web/src/workspace/VisiblePrescriptionDraftTable.tsx:62-71,135-147` 对任何行都显示可用的“删除”，并用 `remainingDraftLines` 整体 PUT；只有一行时 payload 为 `lines: []`。`services/integration/src/domain/prescription.ts:113-125` 的真实写入 schema 要求至少 1 行，故最后一行不会被删除。候选组件测试 `VisiblePrescriptionDraftTable.test.tsx:88-150` 的 fetch mock 却把 `[]` 当成功，制造假阳性。独立跨边界探针 1/1 PASS，确认前端生成空数组而真实 schema 拒绝。最小修复：按现有合同禁用最后一行的删除并给出明确原因，或经独立合同/审计设计提供真正的撤销/清空动作；不得悄悄把服务端 `.min(1)` 放宽。补“仅一行时无非法 PUT、两行删除一行成功、SIGNED/DECLINED 不可编辑、服务端 4xx 保留原行”负例；测试必须用真实 schema/route 合同，不能让 mock 接受非法空数组。
2. **R2-2 / 删除请求结果不明时仍可换新键重试，绿色旧回执未撤销（高）**。同文件 `:62-81` 每次点击生成新 `randomUUID`，catch 只写 error；不失效当前 `draft/loadState=ready`，不做只读核对，也不锁定重试。`DoctorWorkspacePanel.tsx:1088-1094,1894-1900` 因而仍从旧 `updatedAt` 显示绿色“草稿已同步”。触发：PUT 已在服务端提交但响应丢失/超时，医生看见旧行和错误，重试会换新操作 ID；旧版本或重复写的结果并未核实。最小修复：为本次删除保持稳定操作键与期望版本，网络/回执不明时显示明确“结果待核实”并禁用新的写入；用同范围 GET 对比版本与行集合，只读确认后才更新 UI 或允许下一次操作。明确 4xx 校验/版本冲突与结果不明的不同处理。补 timeout-after-commit、明确审计/校验失败、刷新与多次点击负例，不把新键盲重试当幂等。
3. **R2-3 / 工作台可见手工搜索仍是无动作外壳（中）**。`DoctorWorkspacePanel.tsx:1571-1595` 的输入框承诺“输入…添加”，但没有 `onChange/onKeyDown`、查询或提交；旁边“前往药品目录检索”按钮是 `visually-hidden`，同页真实 `PrescriptionPanel` 也在 `visually-hidden` 包裹中（`:1613-1627`）。独立的左侧导航“L4 安全处方”确实仍挂载可见的 `PrescriptionPanel`，所以**不是全系统手工开方已被阻断**；但当前接诊处方区的可见控件是假的，且 AI/知识不可用时没有本区可见的降级入口。请将此输入接入既有真实目录/草稿动作，或去掉假输入并提供可见、键盘可达的跳转至已存在手工处方页。补当前接诊中 L4 失败→可见手工开方入口的组件/浏览器负例。`medication-candidate-copy.ts:10` 的“写入整方草稿”还应改成与实际单行目录身份写入相符的文案；整方组成编辑器明确未做，不能暗示已实现。
4. **R2-4 / F1 的“上次就诊处方”日期仍可来自无处方的 Encounter（中）**。`visit-fact-copy.ts:30-38` 直接取 `history[0].startedAt`，不读取/核实 `SIGNED` 处方；`VisitHistoryCompanionCard.tsx:36-40` 把这个日期放进“上次就诊处方 (…)”标题，同时正文称没有可核实正式处方。现有测试反而确认了“有历史 Encounter、无 Rx 也显示日期”。应在没有核实正式历史处方时只显示“未建立可核实的上次正式处方”，不挂 Encounter 日期；若要展示处方日期，必须从同患者同范围已签署处方得到。补“仅有历史 Encounter、没有已签 Rx”的负例。
5. **R2-5 / 阻断候选及 danger 安全面板仍残留绿色通过装饰（中）**。`MedicationCandidatesPanel.tsx:111,153-191` 对所有候选，包括 `BLOCKED`，一律使用 `v4-companion-card--green` / `v4-drug-rec-card` / `v4-btn-add-mini`；`styles.css:7500-7512,7545-7582` 把卡片、候选行与 disabled 按钮固定涂绿，未见针对 disabled/BLOCKED 的覆写。`styles.css:6034-6041` 又把安全面板 header 分隔线固定为绿色，哪怕 overallTone 为 danger。状态文字与主边框已改对，但视觉仍可能暗示通过。请让 BLOCKED/未知候选及 warning/danger 安全面板不使用绿色通过色，禁用按钮也有独立视觉态；保留文字语义，补 DOM class/CSS 或浏览器截图检查。
6. **R2-6 / F6 只完成一半（低）**。AgentOutput `changed_paths` 与基线 `6de58b8..f3bc9f6` 实际 37 路径逐一相符，已关闭漏记。但 `git diff --check 6de58b81b81293d6c35dc6be4a1173f6dc287db8..f3bc9f66037da2bc5c155b04c5fab874523fd8a3` 仍报 `AI-HANDOFF.md:4769-4785` 多个 trailing whitespace；修复提交本身 `f776..f3` 检查干净，说明旧交接段没有被局部修复。请只规范该段 CRLF/行尾，不重排历史全文，重跑基线到新 tip 的 diff check 与治理 hash 校验。

## 独立验证与边界

- Node 24.19.0、pnpm 11.19.0，`pnpm install --frozen-lockfile --offline` PASS，未下载依赖。
- doctor-web 全套首轮 42 文件：41 PASS / 1 FAIL，210 PASS / 1 超时；唯一超时 `AppScribeRuntimePanel.test.tsx` 与本切片无改动，单文件原参数重跑 1/1 PASS。不能把首轮全套记为全绿。
- 受影响 doctor-web 定向 9 文件 / 24 PASS，含独立最后一行契约探针 1 PASS（PASS 表示**证实缺陷**，非候选通过）。Integration `medication-candidates` 两文件 + `prescriptions.test.ts` 共 3 文件 / 44 PASS。doctor-web / integration `tsc --noEmit` PASS；改动 TS/TSX/CSS 的 ESLint、Prettier PASS；`check-governance`、`check-work-items`、`check-handoffs` PASS。
- 未运行全量 `pnpm verify`、真实 PostgreSQL/Medplum、浏览器 E2E/视觉走查、live L4 或部署；本次证据最多静态 + mock/组件/路由模拟级，不是生产授权。中药规则包会签、跨药种规则与 ACI-0231/0232 人类门禁仍独立待办。
- 实施者应在原隔离候选按 R2-1 至 R2-6 一次性返修并补负例，冻结新代码 SHA 与治理 tip 后由非实施者再审；实施者不得自签，不 merge/push/deploy。
