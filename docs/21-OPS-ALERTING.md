# 最小运营告警、值守与审计留存

状态：`DRAFT / SYNTHETIC_ALERT_OPS_ONLY`  
关联：T-04 `ACI-0201`；D-01/D-02 人员与运维模型；ACI-0137 试点看板  
证据上限：`TESTED`。本目录不得把状态写成 `CONTROLLED_PILOT_READY`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

这是给同一人兼任的诊所值班看的最小告警目录，不是公网监控平台，也不是 Kubernetes/Prometheus 装配。生产 webhook、短信和真实电话号码保持 WITHHELD。只接受 `SYNTHETIC_TEST_ONLY` 演练载荷。

## 1. 总闸

- 值守按已冻结 D-01/D-02：主值守 `principal-clinic-lead-01`，夜间替补 `alternate-escalation-contact-01`（21:00–08:00 Asia/Shanghai，仅停写，不含 L5）。
- 15 分钟确认是运行目标，不是已实测 SLA，也不是重开 D-02 的理由。
- 同一人兼任时仍须留下停写记录。
- 本切片不是生产告警已启用，也不勾选 T-04 完成。备份隔离恢复仍走 T-05。

## 2. 最小告警目录

| 告警 ID                                | 触发                                            | 默认动作                                     |
| -------------------------------------- | ----------------------------------------------- | -------------------------------------------- |
| `ALERT-AUDIT-FAIL-CLOSED`              | `*_AUDIT_FAILED` / `CLINICAL_AUDIT_UNAVAILABLE` | 停写并切纸质                                 |
| `ALERT-CLINICAL-WRITE-OUTCOME-UNKNOWN` | `CLINICAL_WRITE_OUTCOME_UNKNOWN`                | 停止受影响写路径；同一幂等键对账，不得换 key |
| `ALERT-STOCK-SYNC-UNKNOWN`             | `STOCK_POSTING_OUTCOME_UNKNOWN`                 | 同上                                         |
| `ALERT-BILLING-SYNC-UNKNOWN`           | `ERPNEXT_BILLING_OUTCOME_UNKNOWN`               | 同上                                         |
| `ALERT-BACKUP-FAILED`                  | 备份失败                                        | 停写并切纸质                                 |
| `ALERT-DISK-PRESSURE`                  | 可用空间 ≤5% 停写；≤10% 预警                    | 停写或安排扩容                               |
| `ALERT-CERT-EXPIRY`                    | ≤30 天预警；≤14 天停止新试点窗口                | 按 D-02 证书窗升级                           |

## 3. 留存

- 告警运营记录 append-only，默认保留 365 天。
- 只保存告警 ID、级别、动作、主体、correlation ID、结果码和时间。
- 不得保存患者姓名、证件号、电话、病历正文或密钥。
- 正式临床/收费/库存审计仍按 `docs/10-AUDIT-SPEC.md`；本目录不是第二套患者账。

## 4. 如何自检

```text
corepack pnpm test:alert-ops
```

该命令只证明目录、值守、升级、留存和合成演练可机检，不接通生产监控通道。
