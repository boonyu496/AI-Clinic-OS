# 境内异地备份隔离恢复

状态：`DRAFT / SYNTHETIC_OFFSITE_RESTORE_ONLY`  
关联：T-05 `ACI-0202`；D-02 成都主运行 + 上海加密备份；ACI-0134 本机 PostgreSQL 恢复实验室  
证据上限：`TESTED`。本目录不得把状态写成 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

这是上海 `ap-shanghai` 加密备份的隔离恢复与跨系统对账策略，不是已接通的对象存储或生产 KMS。15 分钟 RPO / 4 小时 RTO 只是目标。真实 COS、托管密钥和实测生产 RPO 保持 WITHHELD。只接受 `SYNTHETIC_TEST_ONLY` 信封。

## 1. 总闸

- 主运行成都 `ap-chengdu`，异地备份上海 `ap-shanghai`。不要回头改 D-02。
- 临床（Medplum）、经营（ERPNext/Marley）和 Integration 映射/审计必须分开备份，不得混成第二事实源。
- 恢复进隔离实验室后保持停写；纸质期间事实须人工对账。禁止 last-write-wins 静默覆盖。
- 人类授权后才允许在合成演练中恢复写入，仍不是生产写入恢复。
- 本切片不是 T-05 完成，也不是上海备份已装配。

## 2. 恢复流

| 流                          | 事实源                     | 禁止                          |
| --------------------------- | -------------------------- | ----------------------------- |
| `MEDPLUM_CLINICAL`          | Medplum/FHIR               | 不得写入 ERP 或本地第二患者库 |
| `ERPNEXT_OPERATIONAL`       | ERPNext/Marley             | 不得写成临床事实              |
| `INTEGRATION_MAPPING_AUDIT` | Integration 映射/幂等/审计 | 不得替代上述两套账            |

## 3. 如何自检

```text
corepack pnpm test:offsite-restore
```

该命令只证明拓扑针脚、分系统信封、隔离只读恢复、对账失败关闭和禁止宣称生产 RPO 可机检。ACI-0134 的本机 PostgreSQL 加密往返仍走 `pnpm test:recovery-drill`。二者都不连接上海 COS。
