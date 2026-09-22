# ACI-0262 FEFO 分配身份排除动态 TTL 漂移

- 工单：ACI-0262
- 记录时间：2026-09-22 14:50 GMT+8
- 执行身份：cursor@host（接续 `codex@host` 已起草的最小产品修复）
- 状态：本地软件切片 `TESTED`；未冻结 SHA；未部署；未 push；`GO_LIVE_WITHHELD`

## 授权

所有者书面指令：「授权工单FEFO 修复。」记录为 `APR-ACI0262-FEFO-ALLOCATION-IDENTITY-REPAIR-20260922`。

## 缺陷与修复

VR-026101 确认：Reader 每次实时读取会生成新的 `validUntil`，而发药 POST 把完整 allocation identity 做 `JSON.stringify` 严格相等，因此仅 TTL 时钟漂移就会返回 `409 FEFO_ALLOCATION_MISMATCH`，核验无法持久化。

本切片把相等比较改为业务身份字段：`sourceVersion`、`asOfDate`、批次 ID/号、库位、效期、分配基础数量、基础单位、换算表版本。`validUntil` 仍写入提交载荷作为 TTL/追溯字段，但不参与身份相等。POST 仍必须实时重读 ERP。

## 验证

Integration 全量 Vitest：205 文件中 14 跳过，1442 passed / 36 skipped。新增 3 项：仅 `validUntil` 漂移允许核验、其余业务身份字段继续失败关闭、GET 推荐 POST 核验时 Reader 被调用 2 次。未登录临床测试主机，未 POST 发药/库存。

## 未做

- 未 live POST 发药、扣库或结束接诊
- 未部署、未 rebuild Integration、未改 Nginx/DNS/公网 80/443、未 push
- 实施者不得自验收

## 剩余风险

现网仍是旧 Integration，合成发药 POST 在部署前仍会 409。本切片未冻结 exact SHA；独立复核前不得验收。
