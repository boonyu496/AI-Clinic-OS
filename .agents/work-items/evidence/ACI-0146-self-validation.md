# ACI-0146 实施者自证（非独立复核）

- 时间：2026-09-09 13:43 +08:00
- 实施主体：`codex@host`
- 起始基线：`delivery/dlv00-clean-baseline@32939270fe30da40d15c997a730e0648cd672515`
- 分支 / worktree：`codex/aci-0146-erpnext-stock-posting` @ `C:\Temp\aci0146-erpnext-stock-posting`
- 数据分类：仅合成公司、物料、批次和库存，无患者数据

## 已执行检查与结果

| 检查                                                                                                     | 结果                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `vitest run src/adapters/erpnext/erpnext-rest-inventory-writer.test.ts src/routes/stock-posting.test.ts` | PASS：2 files / 18 tests                                                                                          |
| `vitest run src/testing/live/aci0146-erpnext-stock-posting.live.test.ts`                                 | PASS：1 file / 1 live test；30→27→30，重复操作只有一张 Stock Entry，同键异载荷与负库存失败关闭                    |
| MariaDB `information_schema.STATISTICS` 只读查询                                                         | PASS：`custom_ai_clinic_operation_hash` 的 `NON_UNIQUE=0`                                                         |
| `corepack pnpm --filter @ai-clinic/integration test`                                                     | PASS：90 files passed、6 skipped；612 tests passed、16 skipped                                                    |
| `corepack pnpm test`                                                                                     | PASS：Integration 612、Doctor Web 35；既有条件跳过 16                                                             |
| `corepack pnpm typecheck`                                                                                | PASS                                                                                                              |
| `corepack pnpm build`                                                                                    | PASS                                                                                                              |
| `corepack pnpm lint`                                                                                     | PASS                                                                                                              |
| `corepack pnpm scan:sensitive-logs`                                                                      | PASS（含 self-test）                                                                                              |
| `corepack pnpm validate:deployment-security`                                                             | PASS（development/test scope）                                                                                    |
| `corepack pnpm scan:loopback-ports`                                                                      | ENVIRONMENT BLOCKER：检测到主动运行的 ERPNext/Medplum/OIDC 合成实验室 loopback 端口；未停止其它任务容器来制造通过 |
| Python AST parse / `git diff --check`                                                                    | PASS                                                                                                              |
| `corepack pnpm format:check`                                                                             | BASELINE BLOCKER：13 个本工单未修改的既有文件格式漂移；本工单变更文件单独 Prettier 检查通过                       |

## 实验室证据边界

- fixture 在锁定版本、本机 loopback ERPNext 内创建固定合成公司、库位、Item、Batch 和仅具 `Stock User` 的 API 用户；API secret 从未跟踪实验室口令派生且未打印。
- `DEDUCT` 使用 submitted `Material Issue`，`RETURN` 使用 submitted `Material Receipt`。适配器仅在精确范围、payload hash 和 `docstatus=1` 均确认后返回 `POSTED`。
- 单元回归覆盖 create timeout 的 `UNKNOWN`，以及 submit timeout-after-success 后由 `queryMovement` 只读解析为 `POSTED`。
- live 测试覆盖真实 REST 扣减、顺序幂等重放、只读对账、退回、同键异载荷冲突和负库存拒绝。未执行并发压测、网络故障注入或真实 ERP 数据迁移。

## 数据归属、权限、审计与临床安全

- ERPNext/Stock Ledger 仍是库存经营事实唯一来源；Integration 不保存第二套余额，也不直接修改 Bin。
- adapter 接收服务端已建立的 tenant/clinic scope；真实凭据与 clinic/company/warehouse 映射未获授权，因此 production server 保持未装配。
- 既有 stock-posting route 的授权、审计、MedicationDispense 写入与补偿编排未被绕过；本切片只替换 `ErpNextInventoryWriter` 基础设施端口实现。
- 未改处方签署、发药核验、FEFO、患者匹配或 Safety Engine 规则；手工临床流程不依赖本实验室。

## 诚实状态

- 证据等级：`TESTED / SYNTHETIC ERPNext LAB`
- 候选状态：`AWAITING_VALIDATION`
- 独立复核：未执行，必须由非 `codex@host` 主体针对 exact candidate SHA 完成
- 未 merge、未 push origin、未 deploy；不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`
