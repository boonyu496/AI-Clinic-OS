# 限量真实试点监控看板

状态：`DRAFT / SYNTHETIC_MONITOR_ONLY`  
关联：REL-01 `ACI-0137`；交付计划 §12、§13.1  
证据上限：`TESTED`。本看板不得把状态写成 `CONTROLLED_PILOT_READY`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

这是给诊所负责人/技术值班看的最小信号表，不是新的患者系统，也不是公网监控平台。只接受 `SYNTHETIC_TEST_ONLY` 载荷。出现身份证号或大陆手机号形态必须失败关闭。

## 1. 总闸

- 试点未启动。人类门禁「试点启动签字」未签署。
- D-06A / D-06B / D-07 未关闭。
- 写路径保持停止，直到第 13.1 节清单与 D-07 均由人类签字。
- P0 事件计数必须可见；不为了好看而清零。

## 2. 信号

| 信号 ID                 | 含义                           | 当前合成状态 |
| ----------------------- | ------------------------------ | ------------ |
| `MON-LIVENESS`          | 进程存活，不代表可写临床       | SYNTHETIC_OK |
| `MON-READINESS`         | 受保护 readiness；失败则停写   | SYNTHETIC_OK |
| `MON-AUDIT-FAIL-CLOSED` | 审计写失败时高风险动作失败关闭 | SYNTHETIC_OK |
| `MON-SENSITIVE-LOGS`    | 普通日志无密钥/患者对象        | SYNTHETIC_OK |
| `MON-TLS`               | 入口 TLS/secret 契约           | SYNTHETIC_OK |
| `MON-BACKUP-DRILL`      | 最近隔离恢复演练               | SYNTHETIC_OK |
| `MON-MIGRATION-LAB`     | 最近迁移实验室                 | SYNTHETIC_OK |
| `MON-P0-REHEARSAL`      | 最近合成全流程彩排             | SYNTHETIC_OK |
| `MON-PAPER-DRILL`       | 最近纸质连续性演练             | SYNTHETIC_OK |
| `MON-D06A`              | 真实数据盘点/迁移授权          | BLOCKED      |
| `MON-D06B`              | 设备型号与测试设备             | BLOCKED      |
| `MON-D07`               | 试点人员与观察安排             | BLOCKED      |
| `MON-GATE-131`          | 第 13.1 节试点启动包           | BLOCKED      |
| `MON-STOP-WRITE`        | 停写闩                         | LATCHED      |
| `MON-P0-INCIDENTS`      | 未关闭 P0                      | ZERO         |

## 3. 值班动作

1. 任一受保护信号失败：停写、切纸质、通知当日支持联系人。
2. 恢复后先只读，完成 `PAPER-RECONCILE`，再由授权人员放行写入。
3. 看板不能签发处方、发药、收费或患者合并。
4. 上线/回退决策属于 `ACI-0138`，不在本看板按钮里完成。

## 4. 如何自检

```text
corepack pnpm test:pilot-monitor
```

该命令只证明配置与禁止动作可机检，不启动真实试点。
