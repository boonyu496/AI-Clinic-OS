# 真实边界故障注入目录

状态：`DRAFT / SYNTHETIC_MATRIX_RECORDED_LIVE_WITHHELD`  
关联：T-09 `ACI-0206`；合成矩阵 `ACI-0187`；既有 `clinical_write_intent`  
证据上限：`TESTED`。不得写成 `INTEGRATION-VERIFIED` 或 `PRODUCTION-READY`。

ACI-0187 已覆盖本地合成可靠性。本切片只列出仍缺的真实 PostgreSQL/Medplum/ERPNext 故障注入，不新造第二套 durable outbox，也不把合成 PASS 当成 live 完成。

## 1. 总闸

- 正式病历、Condition、Encounter 完成、签方、发药、库存、收费：超时成功、重复、乱序、审计 outcome 失败、并发、断网。
- 同一幂等键必须可对账；冲突失败关闭；禁止自动修复。
- live 平台注入保持 WITHHELD。本切片不是 T-09 完成。

## 2. 仍缺的 live 注入

| 注入 ID                         | 业务边界       | 故障类型          | 当前状态 |
| ------------------------------- | -------------- | ----------------- | -------- |
| `NOTE_TIMEOUT_AFTER_SUCCESS`    | 正式病历       | 超时成功          | WITHHELD |
| `CONDITION_DUPLICATE`           | Condition      | 重复投递          | WITHHELD |
| `ENCOUNTER_OUT_OF_ORDER`        | Encounter 完成 | 乱序              | WITHHELD |
| `SIGN_AUDIT_FAILURE`            | 签方           | 审计 outcome 失败 | WITHHELD |
| `DISPENSE_CONCURRENCY`          | 发药           | 并发              | WITHHELD |
| `STOCK_NETWORK_PARTITION`       | 库存           | 断网              | WITHHELD |
| `BILLING_TIMEOUT_AFTER_SUCCESS` | 收费           | 超时成功          | WITHHELD |

目标平台：PostgreSQL、Medplum、ERPNext。合成矩阵仍以 ACI-0187 为准，不在本切片重写。

## 3. 如何自检

```text
corepack pnpm test:live-reliability
```

合成矩阵仍走 `pnpm --filter @ai-clinic/integration run test:t09-reliability`。本命令不连接真实平台。
