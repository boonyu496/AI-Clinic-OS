# ACI-0109 实施者自证（非独立复核）

- 时间：2026-09-10 11:15 +08:00
- 实施主体：`cursor@host`
- 起始基线：`delivery/dlv00-clean-baseline@f6a2b1065e5a7515ddbfc563a2aa0f81241f497b`
- 候选 exact SHA：`8b809313d5fc4d7457133bc39a245843b2dff7dc`
- 分支 / worktree：`cursor/aci-0109-internal-workspace-shells` @ `C:\Temp\aci0109-internal-workspace-shells`
- 数据分类：内部工作台空骨架与授权负向；无患者数据

## 已执行检查与结果

| 检查                                                                                                                                                                         | 结果                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `vitest run src/domain/authorization.test.ts src/domain/authorization-workspace-shell.test.ts src/routes/authorization-guard.test.ts src/routes/internal-workspaces.test.ts` | PASS：4 files / 38 tests                                       |
| `vitest run`（`@ai-clinic/integration`）                                                                                                                                     | PASS：96 files passed、9 skipped；673 tests passed、19 skipped |
| `tsc --noEmit`（integration）                                                                                                                                                | PASS                                                           |
| `eslint`（本工单 TypeScript 候选）                                                                                                                                           | PASS                                                           |
| `git diff --check`                                                                                                                                                           | PASS                                                           |

## 行为边界

- 四个受保护空骨架：`GET /v1/workspaces/platform-admin|clinic-admin|doctor|nurse`。
- 响应固定 `PROTECTED_SHELL`、`businessPagesReady=false`、`containsPatientData=false`、`sourceOfTruth=NOT_SYSTEM_OF_RECORD`。
- 身份只来自服务端 `principalResolver`；`x-role` 不能提权。
- 医生骨架复用 `DOCTOR_WORKSPACE_READ`（`DOCTOR + PHYSICIAN`）。护士空骨架不要求 `REGISTERED_NURSE`。
- `staffRoles` 邀请枚举仍为 `DOCTOR|NURSE|CLINIC_ADMIN`，不含 `PLATFORM_ADMIN`。
- 未新增 `apps/doctor-web` 路由，未改写 `GET /v1/encounters/:encounterId/workspace`。

## 数据归属、权限、审计与临床安全

- 空骨架不是病历、处方、收费或库存事实源；Medplum/ERPNext 边界未改变。
- 平台系统管理员允许进入本工作台骨架，默认拒绝医生工作台、临床历史读取和签方。
- 本切片不对空骨架读取写审计仓储；授权失败关闭，不返回患者数据。
- 普通日志未新增患者正文或密钥。

## 诚实状态

- 证据等级：`TESTED`
- 候选状态：`AWAITING_VALIDATION`
- 独立复核：未执行，必须由非 `cursor@host` 主体针对 exact candidate SHA 完成
- 未 merge、未 push origin、未 deploy；不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
