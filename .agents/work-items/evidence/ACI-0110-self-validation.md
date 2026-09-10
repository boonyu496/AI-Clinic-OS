# ACI-0110 实施者自证（非独立复核）

- 时间：2026-09-10 09:50 +08:00
- 实施主体：`cursor@host`
- 起始基线：`delivery/dlv00-clean-baseline@71d99b2b32ae448485033dbca60d245d3adc2d9f`
- 分支 / worktree：`cursor/aci-0110-display-preferences` @ `C:\Temp\aci0110-display-preferences`
- 数据分类：仅员工非临床界面字体档位；无患者数据

## 已执行检查与结果

| 检查                                                                                                                                                                  | 结果                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `corepack pnpm --filter @ai-clinic/design-tokens test`                                                                                                                | PASS：4 tests                                                  |
| `vitest run src/domain/display-preferences.test.ts src/routes/display-preferences.test.ts src/domain/authorization.test.ts src/domain/audit-coverage-catalog.test.ts` | PASS：4 files / 29 tests                                       |
| `corepack pnpm --filter @ai-clinic/integration test`                                                                                                                  | PASS：93 files passed、9 skipped；648 tests passed、19 skipped |
| `corepack pnpm --filter @ai-clinic/doctor-web test`                                                                                                                   | PASS：5 files / 35 tests                                       |
| `corepack pnpm -r --if-present run typecheck`                                                                                                                         | PASS：ui / integration / doctor-web                            |
| `corepack pnpm exec eslint`（本工单 TypeScript 候选）                                                                                                                 | PASS                                                           |
| `corepack pnpm exec prettier --check`（本工单候选文件）                                                                                                               | PASS                                                           |
| `git diff --check`                                                                                                                                                    | PASS                                                           |

## 行为边界

- 三档冻结为交付计划第 5 节：`standard` 16px / 1、`large` 19px / 1.1875、`extra-large` 22px / 1.375。
- `--font-scale` 乘算正文与间距令牌；`@media print` 强制 `--font-scale: 1`，避免处方/标签/收据被界面字号带偏。
- `GET/PUT /v1/display-preferences` 只读写当前可信 principal 在精确 tenant/clinic 范围内的偏好；`principalId` 不接受调用方自报。
- 未存储时返回默认标准档 `version=0`。`PUT` 需要 `Idempotency-Key` 与 `expectedVersion`。同键同载荷重放不升版本；同键不同档位冲突；审计失败不保存。
- 登录页未登录本地偏好与 320px/200% 全流程验收留给 ACI-0111。
- 未对真实 PostgreSQL 跑迁移；仓储在有 `DATABASE_URL` 时装配，测试使用内存实现。

## 数据归属、权限、审计与临床安全

- DisplayPreferences 不是病历、处方或经营事实源；Medplum/ERPNext 边界未改变。
- `DISPLAY_PREFERENCES_READ/WRITE` 允许同范围医生、护士、管理员；不要求医师资格；跨诊所拒绝。
- 更新审计 `DISPLAY_PREFERENCE_UPDATED` 只记录 actor/role、tenant/clinic/principal、档位、版本、correlation 与引用哈希；不写患者标识或原始幂等键。
- 普通日志未新增患者正文或密钥。

## 诚实状态

- 证据等级：`TESTED`
- 候选状态：`AWAITING_VALIDATION`
- 独立复核：未执行，必须由非 `cursor@host` 主体针对 exact candidate SHA 完成
- 未 merge、未 push origin、未 deploy；不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
