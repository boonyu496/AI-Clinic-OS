# ACI-0286 (G1-02-D CLIN-DX-01) 实施与验收矩阵

> 工单：ACI-0286  
> 任务：G1-02-D (CLIN-DX-01) 正式病历独立确认与诊断确认状态机（未确诊用药建议结构化弃答）  
> 账本映射：SCOPE-CLIN-03, SCOPE-CLIN-04  
> 实施主体：`antigravity@host`  
> 独立复核主体：`codex@host`  
> 审批主体：`project_owner@ai-clinic-os`  

---

## 验收矩阵

| 要求 ID | 既有来源/条款 | 生产链路及不变式 | 正常/负例类别 | 所需证据等级 | 关闭标准 | 状态/原始证据 | 本轮变化 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DX-01** | `SCOPE-CLIN-04`<br/>`AGENTS.md` 临床安全 | **AI 草稿显式确认转正**：AI 生成病历草稿保持 `DRAFT_AI_GENERATED`，必须由具备 DOCTOR 角色且具备有效 PHYSICIAN 资格的医生显式确认，推进为 `CLINICIAN_CONFIRMED`，生成 revision 0 快照，AI 严禁代签。 | 正常路径 + 非医生/AI 拦截负例 | 契约与路由测试 | 医生确认成功生成快照；护士/AI/未认证调用 100% 拒绝 (403/401)。 | **PASS**<br/>`verify-clin-dx-e2e.mjs` TC-01~03, TC-11~14, TC-20；`clinical-notes.test.ts` (24 passed) | 首轮建立并全通 |
| **DX-02** | `SCOPE-CLIN-04`<br/>`ADR-003` | **已确认病历补正追加状态机**：已确认病历严禁原地覆盖覆写，修改必须调用 `/note-corrections` 追加 `AMENDED` 修订版本，强制携带 `reasonCode`，版本号递增，原稿历史哈希不可变保留。 | 正常路径 + 缺 reasonCode/版本冲突负例 | 契约与路由测试 | 补正追加新 revision，原 revision 0 快照未被修改；并发版本冲突报 409。 | **PASS**<br/>`verify-clin-dx-e2e.mjs` TC-04~05, TC-21~25；`clinical-notes.test.ts` | 首轮建立并全通 |
| **DX-03** | `SCOPE-CLIN-03`<br/>`ADR-003` | **医生独立确诊医疗行为**：诊断确认为独立医疗动作，仅具备 DOCTOR 角色执业医生可确诊并写入 FHIR Condition；编码系统严格匹配诊所医学类型配置 (ICD-10 / GB/T)。 | 正常路径 + 非医生/编码不符负例 | 契约与组件测试 | 确诊 Condition 成功创建；护士/管理员/非法编码 100% 拦截 (403/400)。 | **PASS**<br/>`verify-clin-dx-e2e.mjs` TC-06~07, TC-10, TC-26~28；`clinical-records.test.ts` (20 passed)；`EncounterDiagnosisPanel.test.tsx` (3 passed) | 首轮建立并全通 |
| **DX-04** | `SCOPE-CLIN-03`<br/>`ADR-035` | **未确诊用药建议结构化弃答联锁**：当接诊无执业医生确认诊断（或仅疑似诊断）时，L4 用药推荐引擎强行弃答（`NO_CONFIRMED_DIAGNOSIS`），候选数量绝对为 0，严禁盲目开药，记录审计。 | 正常弃答 + 确诊后放行路径 | 契约与路由测试 | 无确诊接诊调用返回弃答结构体与明确拒绝原因；确诊后正常放行；记录审计事件。 | **PASS**<br/>`verify-clin-dx-e2e.mjs` TC-08~09, TC-31~33；`medication-candidates.test.ts` (34 passed) | 首轮建立并全通 |
| **DX-05** | `AGENTS.md` 租户隔离 | **跨租户/跨诊所服务端严格边界隔离**：所有病历读写、确认、补正、确诊与用药候选接口强制服务端范围判定，跨 tenant_id 或 clinic_id 请求 100% 拒绝。 | 跨租户/跨诊所负例 | 契约与路由测试 | 跨范围调用一律返回 403 `CLINICAL_ACCESS_FORBIDDEN`，不泄露临床数据。 | **PASS**<br/>`verify-clin-dx-e2e.mjs` TC-16~17, TC-29, TC-34；`iam-scope-isolation.test.ts` | 首轮建立并全通 |
| **DX-06** | `AGENTS.md` 审计规范 | **审计写入故障 Fail-closed 保护**：病历确认、病历补正、诊断确认及用药候选生成过程中，审计写入器故障时一律 503 Fail-closed 阻断，拒绝状态变更，不留脏数据。 | 审计故障对抗负例 | 契约与事务测试 | 审计故障时返回 503 并回滚业务状态，草稿不转正，Condition 不落盘。 | **PASS**<br/>`verify-clin-dx-e2e.mjs` TC-18, TC-25, TC-30 | 首轮建立并全通 |
| **DX-07** | 质量门禁与治理 | **全仓静态类型、代码风格与治理四检**：全仓 TypeScript 4 包 0 错误；Prettier 与 ESLint 0 错误；治理四检全部通过。 | 全量质量门禁 | 静态分析与治理自测 | `typecheck`, `eslint`, `prettier --check`, `check-governance`, `check-work-items`, `check-handoffs`, `check-sensitive-logs` 全绿。 | **PASS**<br/>本地实测全通 | 首轮建立并全通 |

---

## 交付物与不可变原件列表

1. 门禁脚本：`infra/operations/pre-pilot-gates/verify-clin-dx-e2e.mjs`
2. 单元测试：`infra/operations/pre-pilot-gates/verify-clin-dx-e2e.test.mjs`
3. 执行证据：
   - `.agents/work-items/evidence/ACI-0286-CLIN-DX/self-test.json` (38/38 PASS)
   - `.agents/work-items/evidence/ACI-0286-CLIN-DX/unit-test.log` (7/7 PASS)
   - `.agents/work-items/evidence/ACI-0286-CLIN-DX/route-contract.log` (78/78 PASS)
4. 前端修复：
   - `apps/doctor-web/src/workspace/EncounterDiagnosisPanel.test.tsx` (精准匹配签署按钮，消除角色歧义)
   - `apps/doctor-web/src/styles.css` (消除 2 处未缩放硬编码字号，恢复 A11Y calc 缩放)
