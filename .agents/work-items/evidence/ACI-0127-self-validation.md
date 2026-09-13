# ACI-0127 自验证证据

- 执行主体：`cursor@host`
- 风险等级：HIGH
- 基线：`delivery/dlv00-clean-baseline@c68b3bb0c1462517210de2a42e7fb76995cf3157`
- 隔离分支：`cursor/aci-0127-stock-posting`
- 隔离工作树：`C:/Temp/aci0127-stock-posting`
- 候选提交：`98e6699a0731b57dc7c3179aa2b938b72101561f`
- 候选 tree：`0b8d46b3d8b568cf329227ef6fef4d9496db0510`
- 证据等级：`IMPLEMENTED_CANDIDATE / TESTED / AWAITING_INDEPENDENT_VALIDATION`

## 已实现

1. 新增库存过账状态机：核验后为 `NOT_POSTED`；过账记录经 `POSTING` 进入 `POSTED` / `PARTIALLY_DISPENSED` / `RETURNED` / `CANCELLED` / `FAILED` / `COMPENSATED` / `PENDING_RECONCILIATION`。
2. 新增 `GET/POST /v1/encounters/:encounterId/stock-postings`。`DEDUCT`（FULL/PARTIAL）、`RETURN`、`CANCEL_REMAINDER` 共用同一 seam 与 `Idempotency-Key`。
3. 内存 ERP writer + outbox：先落记录再写 ERP；超时后按同一幂等键查询，不盲目二次扣减。未知结果 `503 STOCK_POSTING_OUTCOME_UNKNOWN` 且状态为 `PENDING_RECONCILIATION`。
4. ERP 成功后同步 `MedicationDispense`；FHIR 失败则 ERP 反向补偿。负库存、未核验、管理员/AI 拒绝。
5. 权限仍为 `DISPENSE_VERIFY`。审计码 `DISPENSE_STOCK_POST` / `DISPENSE_STOCK_RETURN` / `DISPENSE_STOCK_CANCEL`。审计失败 503。
6. Doctor Web 将「确认库存扣减」与签方、核验分成独立按钮，并提供部分发药、退药、撤销未发剩余。
7. 新增 ADR-016，并更新 Integration / RBAC / 审计 / 测试文档。核验成功状态由 `DEFERRED_TO_ACI0127` 改为 `NOT_POSTED`。

## 实际验证

| 检查                                       | 结果                                                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| ACI-0127 定向 Vitest                       | PASS：stock-posting domain/routes、dispensing、clinical-safety；Doctor Web panel                                   |
| 全量 workspace Vitest                      | PASS：Integration 71 passed / 3 skipped files，493 passed / 2 skipped tests；Doctor Web 3 files / 23 tests PASS   |
| 全量 workspace typecheck                   | PASS：3 packages                                                                                                  |
| 全仓 ESLint                                | PASS（0 错误 0 警告）                                                                                             |
| 全量 workspace production build            | PASS                                                                                                              |
| 本次触碰文件 Prettier                      | PASS                                                                                                              |
| `git diff --check`                         | PASS                                                                                                              |
| 全仓 Prettier                              | 未对 `.agents/` 全量检查；既有治理文件格式问题不在本候选路径内                                                    |
| production dependency audit                | FAIL：基线已有 `fast-uri` 公告，共 10 项（8 high、2 moderate）；本候选未改依赖树                                  |

定向覆盖包括：全额扣减、部分发药、退药、撤销剩余、幂等重放、超时查询、未知待对账、负库存、未核验、管理员/AI 403、FHIR 失败补偿。

## 数据、权限、审计与安全边界

- ERPNext 仍是库存数量事实源；Medplum `MedicationDispense` 只在 ERP 成功后记录临床引用。内存 writer/outbox 不是第二套库存账，也不是真实 ERP 集成验证。
- 未核验不能扣库；核验不能代替扣库。单独管理员与 AI 403。护士仍不得签方。
- Feature flag 未关闭二次核验、库存过账确认、审计、租户隔离、服务端授权或负库存禁令。

## 未验证和后续门禁

1. 没有真实 ERPNext 写侧、真实 Medplum `MedicationDispense` 或 OIDC，故不是 `INTEGRATION-VERIFIED`。
2. 未验证浏览器 E2E、标签打印、收费、换批次、PostgreSQL outbox 或生产部署。
3. 高风险候选必须由非 `cursor@host` 主体（预定 `antigravity@host`）逐文件复核并签发 ValidationReport；实施者不能最终验收。
4. 未经项目所有者另行批准，不得 merge、push 或 deploy。
