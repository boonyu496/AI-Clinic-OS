# ACI-0233 / WP-3.3 exact-SHA 独立复核

- 复核者 `codex@host`；实施者 `cursor@host`；2026-09-17 Asia/Shanghai。
- 被审代码 SHA `7c5afaacfdea9ffe8bbeffc75b9e18a91ae72b20`，父 `6de58b81b81293d6c35dc6be4a1173f6dc287db8`；治理 tip `f77600d97ba9a8522afe4233818509c282871f96` 仅改治理交接。原隔离树 `D:\chengxu\clinic-os-phase3-wp32` 在复核进程不可访问；从共享 Git 对象独立克隆并 detached checkout 到 `C:\Temp\clinic-aci0233-review-f776`。未修改候选业务代码、未 merge/push/deploy。
- **结论：FAIL / REQUEST_CHANGES；ACI-0233 保持 AWAITING_VALIDATION。** 删除头孢克肟/蒲地蓝固定推荐、L4 显式请求、针灸不可用卡及安全 summary 文本确已落地，但以下临床展示与草稿一致性缺口阻断验收。

## 一次性返修要求

1. **F1 / 可见的虚构患者临床事实与假历史处方（最高优先级）**：`apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx:1880-1917` 在真实慢病/过敏事实为空时仍显示固定“高血压 5年”“青霉素重度过敏”，并无条件显示“上次就诊处方：苯磺酸氨氯地平片”；`:1088-1114` 的“复制上次处方”会把这条固定药加进视觉表，即使当前患者没有该历史。`:1955-1965` 的技术抽屉在无已确认记录时又称“未见禁忌用药与重复用药阻断”。这与缺失事实应保持 NOT_ESTABLISHED 的安全基线冲突。请移除全部临床样貌的固定事实与复制路径，仅由当前 Patient/Encounter 范围内的已确认事实和真实历史处方驱动；没有记录就显示“未建立/无法核实”并禁用复制。补“零慢病、零过敏、零历史处方、换患者”负例，不能用假患者资料给真实接诊兜底。
2. **F2 / L4 点选后可见处方表与正式草稿分裂**：`DoctorWorkspacePanel.tsx:1072-1115,1645-1705,1855-1863` 的视觉处方表、种数与金额仅来自页面本地 `currentRxItems`；初始为空，只有假历史复制和本地删除会改变它。L4 apply 成功后只增 `prescriptionDraftEpoch`、重挂被 `visually-hidden` 包住的 `PrescriptionPanel`，不更新可见表。故实际草稿已写入而医生仍看到“暂未开立”、0 种/¥0；反向的本地复制/删除也未写入正式草稿。请让可见行与正式草稿使用同一受范围保护的数据源，并在 apply/reload 后重新读取；本地删除/复制要真实写入并经安全门禁，做不到则禁用，绝不能暗示已保存。补“apply→可见草稿→刷新仍一致”“复制/删除不制造第二套处方”的组件/流程负例。
3. **F3 / BLOCKED 卡未在 UI 失败关闭**：`apps/doctor-web/src/workspace/MedicationCandidatesPanel.tsx:119-150` 文案按 `safety.l4Overall` 显示“已阻断”，但按钮仅依赖 `candidate.selectable`。独立组件探针模拟矛盾响应 `BLOCKED + selectable=true`，按钮仍启用并发起 `/apply` POST（1/1 复现）；服务端 `candidateIsSelectableForDraft` 另有 BLOCKED 门禁，此处不声称已写入正式草稿。请 UI 同时要求 `selectable`、非 BLOCKED、`draftOnly=true`、`formalState=blocked`，未知/缺失字段失败关闭；点击处理函数亦复核所选候选，不仅靠 disabled。补矛盾/缺字段负例和后端 409 回归。
4. **F4 / 安全状态视觉与同步回执仍为固定绿色**：`VisitSafetyCheckPanel.tsx:17-29` 无论 summary warning/danger 都用 `v4-safety-check-panel--golden` 与 `v4-safety-check-icon`；`styles.css:5994-6031` 将面板与图标固定涂绿；`DoctorWorkspacePanel.tsx:2018-2033` 在 danger/warning 时仍给吸底状态绿色脉冲点，并固定写“草稿实时同步 14:12”。文本改为真实 summary 是进展，但绿色通过暗示及伪造时间仍误导医生。请按 `overallTone` 映射容器、图标和吸底状态，未知/阻断绝不绿色；同步时间/状态须来自真实保存回执，否则改为“未确认同步”。补 loading、warning、BLOCKED、success 视觉语义与回执负例。
5. **F5 / 组件级接诊切换加固（非当前路由的已证实泄露）**：`MedicationCandidatesPanel` 未在 `encounterId` 变化时清空结果或使进行中的请求失效，独立 rerender 探针 1/1 复现上一接诊候选残留；当前 `DoctorWorkspaceView.tsx:84-103` 用 encounter ID 作为上层 `key`，通常会重新挂载，降低当前主路径风险。请仍在组件边界清空结果、失效请求并补旧请求迟到/接诊切换测试，避免未来复用时跨接诊展示。
6. **F6 / 治理卫生**：`git diff --check 6de58b8..f77600d` 报新交接段 `AI-HANDOFF.md` 行末空白；`.agents/work-items/agent-outputs/ACI-0233.json` 的 `changed_paths` 漏掉 tip 改过的 `AI-ONDUTY.md`。请局部清理空白、补路径并重算自哈希/WorkItem 引用哈希；不得整文件重排历史交接。

## 已核查与证据边界

- 候选定向测试复跑并附临时负例：4 文件/12 PASS；其中独立组件探针 2 PASS 是**复现缺陷**，仅在 `C:\Temp\clinic-aci0233-review-f776`，不属于候选提交。doctor-web 全套 37 文件/195 PASS（含临时探针，原候选约 36 文件/193 项），`tsc --noEmit` PASS；WorkItem/handoffs 两项治理检查 PASS。绿灯不覆盖 F1/F2/F4 的真实 UI 动线。
- 代码静态确认：硬编码头孢克肟/蒲地蓝推荐卡与假处方初始种子已移除；针灸卡无按钮/写路径；安全面板文字取自 `summarizeVisitSafety`；L4 当前点选只走草稿接口，服务端另有 BLOCKED 409 门禁。未把这些局部通过提升为独立验收。
- 未跑全量 `pnpm verify`、真数据库、浏览器 E2E/视觉走查、live LLM、部署。上游 ACI-0231/0232 人类门禁合入、中药规则包会签及跨药种规则授权仍独立待办；本复核不接受 L4 生产使用。
- 请实施者在原隔离候选一次性修复 F1–F6、补相应负例与安全回归，冻结新代码 SHA 和治理 tip；再由非实施者复核。不得自签、merge/push/deploy。
