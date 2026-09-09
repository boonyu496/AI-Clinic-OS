# ACI-0149 实施者自证（非独立复核）

- 时间：2026-09-09 18:28 +08:00
- 实施主体：`cursor@host`
- 起始基线：`delivery/dlv00-clean-baseline@90e4c80c31c91d2cf1998d793ad9dd9035c9b258`
- 分支 / worktree：`cursor/aci-0149-erpnext-daily-close` @ `C:\Temp\aci0149-erpnext-daily-close`
- 数据分类：仅合成 Customer、服务 Item、Sales Invoice 与 Payment Entry，无患者数据

## 已执行检查与结果

| 检查                                                                     | 结果                                                                                                                                                 |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitest run src/adapters/erpnext/erpnext-rest-billing-writer.test.ts`    | PASS：1 file / 23 tests                                                                                                                              |
| `vitest run src/testing/live/aci0149-erpnext-daily-close.live.test.ts`   | PASS：1 file / 1 live test；空日零值、发票 100.00 / 收款 40.00 / 退款 20.00 后净已收 20.00 欠款 80.00、差异 0 且不调账、跨 scope 隔离、作废计入 1 笔 |
| bootstrap `ACI0149_ERP_FIXTURE_READY`                                    | PASS：复用 `aci0147-integration@ai-clinic.local` 并恢复 API secret                                                                                   |
| `vitest run src/adapters/erpnext/erpnext-rest-inventory-writer.test.ts`  | PASS：1 file / 9 tests                                                                                                                               |
| `corepack pnpm --filter @ai-clinic/integration test`                     | PASS：92 files passed、8 skipped；636 tests passed、18 skipped                                                                                       |
| `corepack pnpm --filter @ai-clinic/doctor-web test`                      | PASS：5 files / 35 tests                                                                                                                             |
| `corepack pnpm -r --if-present run typecheck`                            | PASS：4 projects                                                                                                                                     |
| `corepack pnpm -r --if-present run build`                                | PASS                                                                                                                                                 |
| `corepack pnpm exec eslint .`                                            | PASS：0 errors 0 warnings                                                                                                                            |
| `corepack pnpm exec prettier --check`（本工单 TypeScript 候选）          | PASS                                                                                                                                                 |
| `corepack pnpm scan:sensitive-logs`                                      | PASS（含 self-test）                                                                                                                                 |
| `python ast.parse bootstrap-aci0149-lab.py`                              | PASS                                                                                                                                                 |
| 治理三检 / 部署安全 / 恢复 / 迁移 / 彩排 / 试点监控 / 上线决策 self-test | PASS                                                                                                                                                 |

## 实验室证据边界

- fixture 复用 ACI-0147/0148 锁定版本本机 loopback ERPNext 合成公司、Customer、非库存服务 Item、Item Price 与现金 Mode of Payment；本切片只恢复 API secret，不新增经营写入单据类型。API secret 从未跟踪实验室口令派生且未打印。
- `queryDailyClose` 只使用 GET。已过账收费来自 `docstatus=1` 发票 `grand_total`；净已收为 `grand_total - outstanding_amount`；退款来自分配到当日发票的 submitted Pay Payment Entry。
- `varianceAdjusted` 恒为 false。差异只显示，不写 GL、不锁账、不自动调差。
- 金额在 Integration 内使用整数最小货币单位；无法精确解析 ERP 金额则失败关闭或返回 `UNKNOWN`。
- 单元覆盖空日零值、部分收款与退款聚合、作废笔数、跨租户失败关闭和 timeout `UNKNOWN`。
- live 测试覆盖真实 REST 空日、部分收款/退款后的日结对账、只读重放、跨 scope 隔离和作废笔数。未执行自动调账、并发压测、网络故障注入或真实 ERP 数据迁移。

## 数据归属、权限、审计与临床安全

- ERPNext 仍是收费、收款、退款与日结的经营事实唯一来源；Integration 不保存第二套账。
- adapter 接收服务端已建立的 tenant/clinic scope；真实凭据与 clinic/company/customer 映射未获授权，因此 production Billing Provider 与 server 保持未装配。
- 既有 billing route 的授权、审计、价目快照、作废/退款/日结领域规则未被绕过或改写。
- 未改处方签署、发药核验、FEFO、患者匹配或 Safety Engine 规则；未处理真实患者身份。

## 诚实状态

- 证据等级：`TESTED / SYNTHETIC ERPNext LAB`
- 候选状态：`AWAITING_VALIDATION`
- 独立复核：未执行，必须由非 `cursor@host` 主体针对 exact candidate SHA 完成
- 未 merge、未 push origin、未 deploy；不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
