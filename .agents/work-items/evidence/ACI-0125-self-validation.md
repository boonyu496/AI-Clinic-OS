# ACI-0125 自验证证据

- 执行主体：`codex@vm`
- 风险等级：HIGH
- 基线：`delivery/dlv00-clean-baseline@01989bc8fac9446cb4b76e6fa89848d896609b45`
- 隔离分支：`codex/aci-0125-erp-fefo`
- 候选提交：`6d55ac6576702130e9bda859f093c86ee5604032`
- 证据等级：`IMPLEMENTED_CANDIDATE / TESTED / AWAITING_INDEPENDENT_VALIDATION`

## 已实现

1. 新增 ERPNext inventory reader port 与验证 adapter；所有响应按不可信输入验证，并核对 tenant、clinic、ERP Item scope。
2. 新增 Item 级版本化单位换算 contract。`PURCHASE` / `DISPENSE` 来源单位直接换算到 `baseStockUnit`，使用正十进制字符串与 BigInt 精确运算，不使用 binary floating point、不链式换算、不隐式舍入。
3. 新增只读 FEFO 模型：按诊所本地日期排除过期、隔离、召回、零量和基础单位不一致批次；同效期按 Warehouse、Batch Number、Batch ID 确定性排序。
4. 新增 `GET /v1/inventory/erp-items/:erpItemCode/fefo-preview`。复用服务端 `INVENTORY_STATUS_READ` 授权；跨范围在读取诊所资料或 ERP 前拒绝。
5. 新增 ADR-014 与 ERP、Integration、测试文档。两组相异的盒/板/片合成比例只用于证明按 Item 隔离，不是生产药品数据。

## 实际验证

| 检查                            | 结果                                                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| ACI-0125 定向 Vitest            | PASS：3 files，18 tests                                                                                         |
| 全量 workspace Vitest           | PASS：Integration 67 passed / 3 skipped files，467 passed / 2 skipped tests；Doctor Web 3 files / 23 tests PASS |
| 全量 workspace typecheck        | PASS：3 packages                                                                                                |
| 全仓 ESLint                     | PASS                                                                                                            |
| 全量 workspace production build | PASS                                                                                                            |
| 本次触碰文件 Prettier           | PASS                                                                                                            |
| `git diff --check`              | PASS                                                                                                            |
| 全仓 Prettier                   | FAIL：基线已有 9 个治理/证据文件格式不一致，本候选未改写这些越界文件                                            |
| production dependency audit     | FAIL：基线已有 `fast-uri` 公告，共 10 项（8 high、2 moderate）；本候选未改依赖树                                |

定向覆盖包括：两个 Item 的相异盒→片/板→片比例、精确 Decimal、映射缺失/冲突/未生效/过期/跨 Item、非规范数量拒绝、快照时效与范围验证、诊所本地日期、效期当天、过期/隔离/召回/零量/基础单位不一致排除、库存不足、确定性 tie-breaker、Provider 故障脱敏和跨租户先行拒绝。

## 数据、权限、审计与安全边界

- ERPNext/Marley 仍是批次、效期、库位和库存数量唯一事实来源；本候选不持久化余额，不创建第二库存事实源。
- 路由只读，不执行预留、Stock Entry、Stock Ledger Entry、发药或收费。读取没有患者临床正文，普通错误响应不暴露 Provider 原始错误。
- 当前仅沿用 `INVENTORY_STATUS_READ` 的 Doctor 读权限；护士或发药写权限未在 ACI-0126 获批前开放。
- 换算无法唯一建立时返回 `UNIT_CONVERSION_NOT_ESTABLISHED` 且不分配批次；来源未配置、范围不匹配、快照无效或诊所时区缺失时失败关闭。

## 未验证和后续门禁

1. 没有真实 ERPNext/Marley transport、DocType、凭据或合成实验环境，故不是 `INTEGRATION-VERIFIED`。
2. 未验证真实 OIDC principal、PostgreSQL、浏览器 E2E、发药/退药/库存扣减、并发预留或生产部署。
3. 真实 Item 的盒/板/片比例尚未提供；必须由药房运营责任人逐 Item 批准并在 ERPNext 验证。测试比例不得进入生产。
4. 高风险候选必须由非 `codex@vm` 主体（预定 `antigravity@host`）逐文件复核并签发 ValidationReport；实施者不能最终验收。
5. 未经项目所有者另行批准，不得 merge、push 或 deploy。
