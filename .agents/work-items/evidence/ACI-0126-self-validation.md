# ACI-0126 自验证证据

- 执行主体：`cursor@host`
- 风险等级：HIGH
- 基线：`delivery/dlv00-clean-baseline@6d55ac6576702130e9bda859f093c86ee5604032`
- 隔离分支：`cursor/aci-0126-dispense-verify`
- 隔离工作树：`C:/Temp/aci0126-dispense-verify`
- 候选提交：`c68b3bb0c1462517210de2a42e7fb76995cf3157`
- 候选 tree：`afced747c514956f0da4b70857f113e6b38b0600`
- 证据等级：`IMPLEMENTED_CANDIDATE / TESTED / AWAITING_INDEPENDENT_VALIDATION`

## 已实现

1. 新增发药核验领域状态机：仅 `SIGNED` 可进入 `READY_TO_VERIFY`；成功后为 `VERIFIED_AWAITING_STOCK_POSTING`。`DRAFT` / `DRAFT_AI_GENERATED` / `DECLINED` 失败关闭。
2. 新增 `DISPENSE_VERIFY` 权限：同范围 `DOCTOR` 或 `NURSE`。医生写入 `SELF_DISPENSE_VERIFIED`；护士写入 `NURSE_DISPENSE_VERIFIED`。单独 `CLINIC_ADMIN` 与无角色 AI 主体 403。护士签方仍 403。
3. 新增 `GET/POST /v1/encounters/:encounterId/dispense-verification`。`POST` 要求幂等键、患者/药品/数量/批次/效期复述与显式二次确认。复用 ACI-0125 FEFO 只读推荐；过期/隔离/召回/不足/单位换算未建立失败关闭。
4. 成功固定 `stockPostingStatus: DEFERRED_TO_ACI0127`、`stockMutated: false`。不调用 ERP 写接口，不改库存余额。
5. `DISPENSE_VERIFY` 审计失败 503 且不返回核验成功。同一幂等键重放返回同一记录。
6. Doctor Web 将「确认发药核验」做成与「签署正式处方」分离的按钮；未签署时禁用。
7. 新增 ADR-015，并更新 Integration / RBAC / 审计 / 测试文档。

## 实际验证

| 检查                                       | 结果                                                                                                            |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| ACI-0126 定向 Vitest                       | PASS：domain/routes/authorization/clinical-safety 4 files / 26 tests（含既有套件增量）                          |
| 全量 workspace Vitest                      | PASS：Integration 69 passed / 3 skipped files，479 passed / 2 skipped tests；Doctor Web 3 files / 23 tests PASS |
| 全量 workspace typecheck                   | PASS：3 packages                                                                                                |
| 全仓 ESLint                                | PASS（0 错误 0 警告）                                                                                           |
| 全量 workspace production build            | PASS                                                                                                            |
| 本次触碰文件 Prettier                      | PASS                                                                                                            |
| `services/ apps/ docs/ packages/` Prettier | PASS                                                                                                            |
| `git diff --check`                         | PASS                                                                                                            |
| 全仓 Prettier                              | 未对 `.agents/` 全量检查；既有治理文件格式问题不在本候选路径内                                                  |
| production dependency audit                | FAIL：基线已有 `fast-uri` 公告，共 10 项（8 high、2 moderate）；本候选未改依赖树                                |

定向覆盖包括：未签署/AI 草稿拒绝、医生二次核验、护士核验且不能签方、管理员/AI 403、过期批次阻断、审计失败 503、幂等重放、库存未变。

## 数据、权限、审计与安全边界

- Medplum 仍是正式处方事实源；ERPNext/Marley 仍是库存数量事实源。本切片只证明二次核验发生。
- 工作层核验仓储为测试用内存实现；未注入仓储时 503。这不是第二套库存账，也不是 `MedicationDispense`。
- Feature flag 未关闭二次核验、审计、租户隔离、服务端授权或已签署门禁。
- 签方按钮与发药核验按钮分离；签署不会发药。

## 未验证和后续门禁

1. 没有真实 ERPNext 写侧、PostgreSQL 核验表或 OIDC，故不是 `INTEGRATION-VERIFIED`。
2. 未验证浏览器 E2E、部分发药/退药、标签打印、收费或生产部署。
3. 高风险候选必须由非 `cursor@host` 主体（预定 `antigravity@host`）逐文件复核并签发 ValidationReport；实施者不能最终验收。
4. 未经项目所有者另行批准，不得 merge、push 或 deploy。
