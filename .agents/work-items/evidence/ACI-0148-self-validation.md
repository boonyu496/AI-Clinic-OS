# ACI-0148 实施者自证（非独立复核）

- 时间：2026-09-09 16:42 +08:00
- 实施主体：`cursor@host`
- 起始基线：`delivery/dlv00-clean-baseline@92c0264f89d430934f8d97b7562d89f3c7947137`
- 分支 / worktree：`cursor/aci-0148-erpnext-refund` @ `C:\Temp\aci0148-erpnext-refund`
- 数据分类：仅合成 Customer、服务 Item、Sales Invoice 与 Payment Entry，无患者数据

## 已执行检查与结果

| 检查                                                                  | 结果                                                                                                                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitest run src/adapters/erpnext/erpnext-rest-billing-writer.test.ts` | PASS：1 file / 18 tests                                                                                                                                          |
| `vitest run src/testing/live/aci0148-erpnext-refund.live.test.ts`     | PASS：1 file / 1 live test；发票 100.00 过账，收款 40.00，退款 20.00 后欠款 80.00 / 净已收 20.00，重放退款单据数为 1，超退拒绝，净已收清零后作废，未收款发票作废 |
| bootstrap `ACI0148_ERP_FIXTURE_READY`                                 | PASS：为既有 `aci0147-integration@ai-clinic.local` 增加 `Accounts Manager` 并恢复 API secret                                                                     |
| `corepack pnpm --filter @ai-clinic/integration test`                  | PASS：94 files passed、5 skipped；633 tests passed、15 skipped                                                                                                   |
| `corepack pnpm --filter @ai-clinic/doctor-web test`                   | PASS：5 files / 35 tests                                                                                                                                         |
| `corepack pnpm -r --if-present run typecheck`                         | PASS：4 projects                                                                                                                                                 |
| `corepack pnpm -r --if-present run build`                             | PASS                                                                                                                                                             |
| `corepack pnpm exec eslint .`                                         | PASS：0 errors 0 warnings                                                                                                                                        |
| `corepack pnpm exec prettier --check`（本工单 TypeScript 候选）       | PASS                                                                                                                                                             |
| `corepack pnpm scan:sensitive-logs`                                   | PASS（含 self-test）                                                                                                                                             |
| `python ast.parse bootstrap-aci0148-lab.py`                           | PASS                                                                                                                                                             |

## 实验室证据边界

- fixture 复用 ACI-0147 锁定版本本机 loopback ERPNext 合成公司、Customer、非库存服务 Item、Item Price 与现金 Mode of Payment；本切片仅补充发票 cancel 所需 `Accounts Manager`，并在 User 保存后按同一派生规则恢复 API secret。API secret 从未跟踪实验室口令派生且未打印。
- 退款映射为 submitted `Payment Entry`（`payment_type=Pay`），操作散列 kind 为 `PAYMENT_REFUND`。适配器仅在精确范围、payload hash 和 `docstatus=1` 均确认后返回退款 `POSTED`。
- 作废针对原发票 identity 调用 Sales Invoice `cancel`。仅当净已收为零时允许；确认 `docstatus=2` 后才报告作废 `POSTED`。已作废重放保持幂等，不创建第二张财务单据。
- 金额在 Integration 内使用整数最小货币单位；写入 ERP 前转换为经校验的两位小数 JSON number，解析失败则关闭。
- 单元回归覆盖退款 create timeout 的 `UNKNOWN`、超退拒绝、未收款作废、仍有净收款时作废拒绝，以及已作废重放。
- live 测试覆盖真实 REST 部分退款、欠款回升、顺序幂等重放、同键异载荷冲突、超退拒绝、净已收清零后作废和未收款发票作废。未执行日结自动调账、并发压测、网络故障注入或真实 ERP 数据迁移。

## 数据归属、权限、审计与临床安全

- ERPNext 仍是收费、收款、退款与作废的经营事实唯一来源；Integration 不保存第二套账。
- adapter 接收服务端已建立的 tenant/clinic scope；真实凭据与 clinic/company/customer 映射未获授权，因此 production Billing Provider 与 server 保持未装配。
- 既有 billing route 的授权、审计、价目快照、作废/退款/日结领域规则未被绕过或改写。
- 未改处方签署、发药核验、FEFO、患者匹配或 Safety Engine 规则；未处理真实患者身份。

## 诚实状态

- 证据等级：`TESTED / SYNTHETIC ERPNext LAB`
- 候选状态：`AWAITING_VALIDATION`
- 独立复核：未执行，必须由非 `cursor@host` 主体针对 exact candidate SHA 完成
- 未 merge、未 push origin、未 deploy；不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
