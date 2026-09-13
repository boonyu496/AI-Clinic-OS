# ACI-0204 T-07 历史导入自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`（非 `cursor@host`）
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0204-t07-migrate`
- 隔离分支：`cursor/aci-0204-t07-migrate`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- D-06A 保持 `EMPTY_START`。患者、药品目录、库存批次、期初欠款现在不得导入。
- 所有者最小集合与真实文件导入仍 WITHHELD。
- 校验和不一致 `STOP_NO_WRITE`；匹配账本跳过；空账本只允许合成 schema。
- 禁止自动合并、last-write-wins、对账自动修复、PHI 入库和已共享迁移 DOWN。
- 未收集真实姓名/电话/证件号，未重开 D-06A，未勾选 T-07 完成。

## 实际检查

- `corepack pnpm --filter @ai-clinic/integration run test:historical-import`：1 file / 7 tests PASS。
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选源码与文档 Prettier：PASS。
- 治理三检：`check-governance.mjs` PASS；`check-work-items.mjs` PASS；`check-handoffs.mjs` PASS（tasks=71）。

## 未运行、未证明或未授权

- 未导入真实患者、药品、库存或欠款名单。
- 未改写 ACI-0135 实验室脚本。
- 未自我最终验收、merge、push 或 deploy。
- T-07 复选框保持未勾选。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

T-07 复选框不得关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
