# ACI-0112 独立复审请求

- 请求时间：2026-08-24 GMT+8
- 请求方：ox-alpha（实施代理，所有者批准范围内发出）
- 验证主体：manus.independent-review（只读复审）
- 分支：`aci-0111-login-patient-search-a11y`；治理 HEAD `36f8a37`

## 待复审固定候选

| 工作项            | 提交                  | 内容                                                                                                                               |
| ----------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| ACI-0112 应用候选 | `b63fee2`             | 新增 `services/integration/src/routes/patients.test.ts`（9 用例）：fail-closed、人工确认契约、跨租户拒绝、幂等键、免预约 Encounter |
| 治理材料          | `de52194` → `36f8a37` | TaskRequest/批准/work-item/agent-output 四件套、handoff 与索引更新                                                                 |

## 实施侧已执行验证（供复核，不替代独立验证）

- 定向 vitest：patients.test.ts 9/9 PASS。
- 无库套件：42 files / 251 tests PASS（13 skipped 为预期 PostgreSQL）。
- lint / typecheck / format:check / validate:work-items / validate:agent-governance / validate:handoffs 全 PASS。
- 未运行：真实 Medplum 集成联调（无授权环境）、浏览器 E2E（后置）、PostgreSQL 库套件（需库环境）。

## 请给出

1. ACI-0112 单项结论（测试覆盖是否充分锁定 fail-closed/人工确认/租户隔离/幂等/免预约契约；是否存在越权范围扩展）；
2. 是否达到所有者验收条件；
3. 真实合成 Medplum 环境联调授权建议（如适用）。

## 边界提醒

远程推送与 delivery 合入仍未授权；最终验收与合入需 project_owner 签字。
