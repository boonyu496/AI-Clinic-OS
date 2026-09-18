# ACI-0233 / WP-3.3 第三轮 exact-SHA 独立复核与给 Cursor 的返修指令

- 非实施者：`codex@host`；2026-09-17 Asia/Shanghai。
- 代码 SHA `fa4533761ca1403f24beed712e717326398f9171`，父 `f3bc9f66037da2bc5c155b04c5fab874523fd8a3`；治理 tip `987c711fc809b4eeb97b23f1c53fe3c30b9d17e4`，直接父为代码 SHA。独立克隆 `C:\Temp\clinic-aci0233-review-fa453` detached 精确 tip。原 D: 隔离树本进程不可访问。候选业务代码未改；三个独立探针仅是此克隆的未跟踪测试，不属于候选。
- **裁决：FAIL / REQUEST_CHANGES；ACI-0233 保持 AWAITING_VALIDATION。** R2-1 最后一行禁删、R2-3 可见手工入口、R2-4 无正式处方日期、R2-5 阻断/危险态颜色、R2-6 治理差异均有证据关闭。R2-2 的结果不明恢复尚未安全闭环；同一草稿的 L4 `/apply` 也暴露相同根因。绿测试未覆盖真实并发和回执丢失。

## 阻断发现及最小修复边界

### C1 — 删除结果不明时，一次旧 GET 就错误解除锁定

`apps/doctor-web/src/workspace/VisiblePrescriptionDraftTable.tsx:73-100` 的 `reconcileUnknownOutcome` 只比较排序后的 **lineId 集合**；无论 GET 返回目标行集、旧行集、旧版本或其他写者状态，都执行 `writeLockRef.current=false`、`setLoadState("ready")`、清除错误和 `publish("ready", prescription)`。`DoctorWorkspacePanel.tsx:1090-1096,1881-1887` 随即可能将旧 `updatedAt` 涂成绿色“草稿已同步”。这不能证明尚在处理的 PUT 没有稍后提交。候选测试 `VisiblePrescriptionDraftTable.test.tsx:414-477` 反而断言旧 GET 后可立即重试。

独立探针 `VisiblePrescriptionDraftTable.independent-probe.test.tsx` 1/1 PASS：模拟 PUT 回执丢失、GET 仍是原版本/原行，组件解除锁、错误消失、旧回执绿色。此 PASS 表示**缺陷复现**。

**推荐的本切片最小修法**：可见表暂改为只读，撤掉这里的删除 PUT 与“删除”可用动作，明确提示去既有可见「处方签署」工作流处理。原 F2 验收允许“做不到安全写入则禁用”；这避免在 WP-3.3 临时增加第二条高风险写入恢复链。若坚持保留删除，则不能凭单次 GET 或相同 lineId 判定结果；需要按 scope + 操作键 + payload hash 的持久回执/只读查询确认原操作终态，成功还须校验版本、内容和状态。旧状态、GET 失败或同 ID 异内容都保持 `OUTCOME_UNKNOWN`，禁止新写入，提供使用原操作键的显式重新核对/人工对账入口，刷新后也不得丢失待核对状态。稳定字符串键本身不等于幂等。

### C2 — 待核实删除没有锁住同一处方的 L4 写入

`VisiblePrescriptionDraftTable.tsx:30,115-153` 的 `writeLockRef` 只管本表。`DoctorWorkspacePanel.tsx:1586-1596,1766-1776` 没把 `unverifiable` 作为禁写条件传给 `MedicationCandidatesPanel`；后者 `:74-102,193-204` 仍允许 `/apply`。独立 `CrossPanelDraftLock.independent-probe.test.tsx` 1/1 PASS：删除 PUT 结果不明、核对 GET 被延迟时，本表按钮禁用但 `/apply` 已发出。服务端 `PostgresPrescriptionDraftRepository.saveDraft`（`services/integration/src/database/prescription-draft-repository.ts:203-245`）先无锁 `SELECT`/应用层版本判断，再按 scope+encounter 更新而 **WHERE 不包含 expectedVersion**；两写并发丢更新风险为代码推断，尚未做真实 PostgreSQL 交错试验。

**修法**：如果保留可见表写入，待核实门禁必须提升到同 Encounter 的共享状态，覆盖删除、L4 apply、同页隐藏处方控件和可见手工入口，不能只有一张表禁用按钮。更建议按 C1 先取消可见表删除，减少并发写者。若修改仓储，使用行锁或原子 `UPDATE ... WHERE version=$expected` + 行数检查，并以真实 Postgres 验证并发。不要以“前端已禁一个按钮”声称整份处方锁闭。

### C3 — L4 apply 回执丢失后可用新键再次写同一草稿

`apps/doctor-web/src/api/clinic-api.ts:3164-3180` **每次点击**为 `/apply` 生成新 UUID；`MedicationCandidatesPanel.tsx:74-116` 在网络异常后仅显示错误，按钮恢复可点，没有只读核对或 pending operation。独立 `MedicationCandidatesPanel.independent-probe.test.tsx` 1/1 PASS：首次 POST 回执丢失后再次点击发出第二次 POST，两个 `Idempotency-Key` 不同。服务端 `/apply` 通过同一 `saveDraft` 写草稿；该仓储只把 key 哈希写到当前行，不对同 key 实现结果重放，普通草稿更新可再次递增版本、清空已绑定安全结论（`prescription-draft-repository.ts:193-264`）。因此即便只把前端 UUID 改稳定，也不能宣称后端已幂等。

**修法**：同候选一次 apply 持有一个稳定原操作键，超时/连接中断时显示 `OUTCOME_UNKNOWN` 并锁住该 Encounter 的其他草稿写入口；通过有权限的只读、持久操作结果按 key 与 payload hash 核对，确认提交后再显示“已写入”，确定失败后才允许新操作。不要把“当前草稿含相同 lineId”或一次旧 GET 当作原 POST 的成功/失败回执；不得换 UUID 盲重试。若要真正支持安全重放和跨刷新恢复，需要受控扩展服务端持久操作回执与原子版本更新；现工单 `allowed_paths` **不含** `services/integration/src/routes/medication-candidates.ts`、`database/prescription-draft-repository.ts` 或迁移，请先由所有者扩展受控范围或建立上游修复任务，不能由 Cursor 顺手越界修改。

## 给 Cursor 的一次性自检门槛

1. 先按上面 C1 的保守方案收敛：WP-3.3 的可见草稿表只读；若选择保留删除，须附说明为何需要新写路径及受控范围授权。C3 的 L4 apply 是本工单目标，不能靠永久禁用该按钮伪装完成；如果缺少服务端可信对账能力，明确报阻塞并申请范围调整，不要再冻结“全绿”候选。
2. 补**时序负例**：PUT/POST 回执丢失→GET 返回旧版本→原请求晚提交；GET 失败；GET 返回相同 lineId 但版本/内容不同；同 key 同 payload 重放与同 key 不同 payload 冲突；明确 400/403/409；两写并发（删除/L4、L4/手工）。断言在不明状态下无绿色同步、无第二个新 key、无其他草稿写入，且有原操作 ID 的只读重查/人工处理路径。切勿让 mock 将旧 GET 当作确定失败。
3. 如果扩展后端，补 tenant/clinic/Encounter/actor 隔离、权限、审计失败关闭、原子版本竞争及真实 PostgreSQL 迁移/回滚测试；不要把 in-memory mock PASS 写成真库验证。正式 MedicationRequest、签方、收费、发药路径不得被 apply 触发。
4. 在**新冻结 SHA 的干净隔离树**重跑 frozen lockfile install、doctor-web 受影响测试与 App.test、Integration medication-candidates/prescriptions 相关测试、两端 `tsc --noEmit`、切片 ESLint/Prettier、`validate:agent-governance`/`validate:work-items`/`validate:handoffs`、从 `6de58b8` 到新治理 tip 的 `git diff --check` 及 AgentOutput changed_paths 对齐。若动后端持久层，还须真实 Postgres 交错验证；未跑真库/浏览器 E2E/全量 verify 必须逐项写 `UNVERIFIED`，不能因单测绿就提级。
5. 返修后更新工单、AgentOutput、handoff 与锁，提供**新代码 SHA + 治理 tip**交非 `cursor@host` 再审；实施者不得自签，不 merge/push/deploy。

## 本轮独立证据与边界

- 精确 SHA/父链成立；`changed_paths` 与基线到 tip 实际 41/41 一致；`git diff --check 6de58b8..987c711` PASS。
- Node 24.19.0 / pnpm 11.19.0，`install --frozen-lockfile --offline` PASS。doctor-web 原候选定向 8 文件/33 PASS、App.test 1 文件/37 PASS；三个临时独立探针各 1 PASS（均为缺陷复现）。Integration 4 文件/53 PASS；两端 `tsc --noEmit` PASS，改动切片 ESLint/Prettier PASS；governance/work-items/handoffs PASS。
- 未跑全量 `pnpm verify`、真实 PostgreSQL/Medplum、浏览器 E2E/视觉走查、live L4 或部署。测试仅为静态、组件、模拟路由证据，不是人类门禁或生产授权。ACI-0231/0232 人类门禁与中药/跨药种安全包仍独立待办。
