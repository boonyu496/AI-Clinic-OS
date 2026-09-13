# ACI-0128 自验证证据

- 执行主体：`cursor@host`
- 风险等级：HIGH
- 基线：`delivery/dlv00-clean-baseline@98e6699a0731b57dc7c3179aa2b938b72101561f`
- 隔离分支：`cursor/aci-0128-dispense-label`
- 隔离工作树：`C:/Temp/aci0128-dispense-label`
- 候选提交：`8519fd67150d85af741da2b5b75b55b3409dac29`
- 候选 tree：`80b8c5d8391bc5c5e0053b2d9738b43b99e82136`
- 证据等级：`IMPLEMENTED_CANDIDATE / TESTED / AWAITING_INDEPENDENT_VALIDATION`

## 已实现

1. 新增发药标签领域：仅 `SIGNED` + 已核验 + 净发数量 > 0 可打印 `DISPENSE_MEDICATION_LABEL` / `d05-dispense-label-v1`。未签署、AI 草稿、未核验、未扣库、全部退药、待对账拒绝。
2. 打印时按当前 ERP 批次快照再检查过期、隔离、召回；缺诊所名/患者名/批号等必填字段拒绝且不编造。
3. 新增 `GET/POST /v1/encounters/:encounterId/dispense-labels`。`POST` 要求 `Idempotency-Key`。打印失败不回滚库存过账。
4. 新增 `GET /v1/encounters/:encounterId/dispense-leaflets`：只读展示 `SYNTHETIC_TEST_ONLY` 许可摘要，固定 `isPatientRecord: false`；未许可结构化弃答。
5. 权限 `DISPENSE_LABEL_PRINT` / `DISPENSE_LEAFLET_READ` 限同范围医生或护士；单独管理员与 AI 403。
6. 审计码 `DISPENSE_LABEL_PREVIEW` / `DISPENSE_LABEL_PRINT` / `DISPENSE_LEAFLET_VIEW`；审计失败 503 且不返回 HTML/说明书。
7. Doctor Web 将「打印发药标签」和「查看合规说明书」做成与签方、核验、扣库分离的按钮。
8. 新增 ADR-017，并更新 Integration / RBAC / 审计 / 测试文档。

## 实际验证

| 检查                    | 结果                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| ACI-0128 定向 Vitest    | PASS：dispense-label/leaflet domain、dispense-labels routes、authorization、clinical-safety；Doctor Web panel              |
| 全量 workspace Vitest   | PASS：Integration 74 files / 504 passed / 2 skipped；Doctor Web 3 files / 23 passed                                        |
| 全量 workspace typecheck | PASS：4 projects                                                                                                          |
| 全仓 ESLint             | PASS（0 错误 0 警告）                                                                                                      |
| 生产构建                | PASS：Integration tsc Done；Doctor Web vite build Done                                                                     |
| 触碰文件 Prettier       | PASS                                                                                                                       |
| `git diff --check`      | PASS                                                                                                                       |
| production audit        | FAIL：基线已有 `fast-uri` 公告，共 10 项（8 high、2 moderate）；本候选未改依赖树                                           |

## 数据、权限、审计与安全边界

- 标签是已扣库发药的派生视图，不是第二套处方或库存账。说明书属于知识层，不是患者病历。
- ERPNext 仍是批次/效期事实源；本切片使用合成快照，不是真实 ERP 集成验证。
- 单独管理员与 AI 不能打印标签或读取说明书。护士仍不得签方。
- Feature flag 未关闭签方、核验、扣库、审计、租户隔离或过期/隔离阻断。

## 未验证和后续门禁

1. 真实 ERPNext 合成联调环境仍 `NOT_PROVISIONED`，故不是 `INTEGRATION-VERIFIED`。
2. 未验证浏览器 E2E、专用标签机、收费或生产部署。
3. 高风险候选必须由非 `cursor@host` 主体（预定 `antigravity@host`）逐文件复核并签发 ValidationReport；实施者不能最终验收。
4. 未经项目所有者另行批准，不得 merge、push 或 deploy。
