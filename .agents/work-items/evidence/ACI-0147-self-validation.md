# ACI-0147 实施者自证（非独立复核）

- 时间：2026-09-09 14:42 +08:00
- 实施主体：`cursor@host`
- 起始基线：`delivery/dlv00-clean-baseline@5fee1038c9e1bba6720dd397f539b795fd03e630`
- 分支 / worktree：`cursor/aci-0147-erpnext-billing` @ `C:\Temp\aci0147-erpnext-billing`
- 数据分类：仅合成 Customer、服务 Item、Item Price、Sales Invoice 与 Payment Entry，无患者数据

## 已执行检查与结果

| 检查                                                                                          | 结果                                                                                          |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `vitest run src/adapters/erpnext/erpnext-rest-billing-writer.test.ts`                         | PASS：1 file / 10 tests                                                                       |
| `vitest run src/testing/live/aci0147-erpnext-billing.live.test.ts`                             | PASS：1 file / 1 live test；发票 100.00 过账，收款 40.00 后欠款 60.00，重放单据数为 1，超收拒绝 |
| bootstrap `invoice_hash_index` / `payment_hash_index`                                         | PASS：`custom_ai_clinic_operation_hash` 均为 unique                                           |
| `corepack pnpm --filter @ai-clinic/integration test`                                          | PASS：93 files passed、5 skipped；624 tests passed、15 skipped                                |
| `corepack pnpm --filter @ai-clinic/doctor-web test`                                           | PASS：5 files / 35 tests                                                                      |
| `corepack pnpm -r --if-present run typecheck`                                                 | PASS：4 projects                                                                              |
| `corepack pnpm -r --if-present run build`                                                     | PASS                                                                                          |
| `corepack pnpm exec eslint .`                                                                 | PASS：0 errors 0 warnings                                                                     |
| `corepack pnpm exec prettier --check`（本工单 TypeScript 候选）                               | PASS                                                                                          |
| `corepack pnpm scan:sensitive-logs`                                                           | PASS（含 self-test）                                                                          |

## 实验室证据边界

- fixture 在锁定版本、本机 loopback ERPNext 内创建固定合成公司、Customer、非库存服务 Item、Item Price、现金 Mode of Payment，以及仅具 `Sales User` + `Accounts User` 的 API 用户；API secret 从未跟踪实验室口令派生且未打印。
- 收费映射为 submitted `Sales Invoice`，收款映射为已分配的 submitted `Payment Entry`。适配器仅在精确范围、payload hash 和 `docstatus=1` 均确认后返回 `POSTED`。
- 金额在 Integration 内使用整数最小货币单位；写入 ERP 前转换为经校验的两位小数 JSON number，解析失败则关闭。
- 单元回归覆盖 create timeout 的 `UNKNOWN`，以及 submit timeout-after-success 后由 `queryInvoice` 只读解析为 `POSTED`。
- live 测试覆盖真实 REST 发票过账、部分收款、欠款对账、顺序幂等重放、同键异载荷冲突和超收拒绝。未执行退款/日结、并发压测、网络故障注入或真实 ERP 数据迁移。

## 数据归属、权限、审计与临床安全

- ERPNext 仍是收费、收款与应收的经营事实唯一来源；Integration 不保存第二套账。
- adapter 接收服务端已建立的 tenant/clinic scope；真实凭据与 clinic/company/customer 映射未获授权，因此 production Billing Provider 与 server 保持未装配。
- 既有 billing route 的授权、审计、价目快照、作废/退款/日结领域规则未被绕过或改写。
- 未改处方签署、发药核验、FEFO、患者匹配或 Safety Engine 规则；未处理真实患者身份。

## 诚实状态

- 证据等级：`TESTED / SYNTHETIC ERPNext LAB`
- 候选状态：`AWAITING_VALIDATION`
- 独立复核：未执行，必须由非 `cursor@host` 主体针对 exact candidate SHA 完成
- 未 merge、未 push origin、未 deploy；不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
