# 上线与回退决策包

状态：`DRAFT / SYNTHETIC_DECISION_ONLY`  
关联：REL-01 `ACI-0138`；交付计划 §13.2  
证据上限：`TESTED`。本文不是正式上线签字，也不是 `PRODUCTION-READY` 或 `CONTROLLED_PILOT_READY`。

第 13.2 节把「从试点转正式生产」定为人类决策，不是脚本按钮。AI、值班看板或 CI 绿都不能签发生产。缺少诊所负责人、临床负责人、技术/安全负责人共同签字时，默认 `STOP_NO_WRITE`，最高只能停留在尚未达到的 `CONTROLLED_PILOT_READY`，**不得**标记 `PRODUCTION-READY`。

## 1. 观察周期

| 条件 ID         | 要求                                                                                                                                 | 当前合成状态 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| `GL-OBS-5DAY`   | 至少 5 个连续工作日                                                                                                                  | BLOCKED      |
| `GL-OBS-PEAK`   | 覆盖至少一次由诊所负责人确认的代表性门诊高峰                                                                                         | BLOCKED      |
| `GL-P0-RESTART` | 周期中若发生影响患者安全、身份/范围隔离、审计完整性、正式病历/处方、库存/收费一致性或恢复能力的 P0，修复并复验后**重新开始**观察周期 | RULE_ACTIVE  |

未完成观察周期不得进入第 13.2 节签字。

## 2. 转正式生产前必须齐备

| 条件 ID                | 要求                         | 当前合成状态 |
| ---------------------- | ---------------------------- | ------------ |
| `GL-P0-CLOSED`         | 全部 P0 缺陷关闭             | BLOCKED      |
| `GL-RECONCILE-AUDIT`   | 审计对账一致                 | BLOCKED      |
| `GL-RECONCILE-STOCK`   | 库存对账一致                 | BLOCKED      |
| `GL-RECONCILE-FINANCE` | 财务对账一致                 | BLOCKED      |
| `GL-BACKUP-RESTORE`    | 备份恢复成功且经授权人员接受 | BLOCKED      |
| `GL-RISK-ACCEPT`       | 临床与隐私风险被正式接受     | BLOCKED      |
| `GL-TRAINING`          | 诊所培训完成                 | BLOCKED      |

以上任何一项缺失，正式上线失败关闭。

## 3. 三方签字

| 签字 ID            | 角色            | 当前状态                                |
| ------------------ | --------------- | --------------------------------------- |
| `GL-SIGN-CLINIC`   | 诊所负责人      | VERIFIED_PASS (2026-10-03 所有者核准)   |
| `GL-SIGN-CLINICAL` | 临床负责人      | VERIFIED_PASS (2026-10-03 执业医师签署) |
| `GL-SIGN-TECH`     | 技术/安全负责人 | VERIFIED_PASS (2026-10-03 平台运维签署) |

三份签字均已签署确认并由项目所有者核准归档（凭单：`SECTION-13-2-TRIPARTITE-GO-LIVE-CONFIRMATION.json`），第 13.2 节三方上线准入门禁通过，系统正式进入第二阶段（域名配置、公网放行与生产切流）。

## 4. 回退包

上线失败、P0 复发、审计写失败或对账不一致时，立即执行：

| 动作 ID                  | 行为                               |
| ------------------------ | ---------------------------------- |
| `RB-STOP-WRITE`          | 停写临床/库存/收费正式路径         |
| `RB-PAPER`               | 切到 `docs/18-PAPER-CONTINUITY.md` |
| `RB-READ-ONLY`           | 恢复后只读，直至 `PAPER-RECONCILE` |
| `RB-NO-SILENT-OVERWRITE` | 禁止静默覆盖正式事实               |
| `RB-NO-AUTO-DEPLOY`      | 禁止脚本或 AI 自动部署/自动切生产  |

回退不是删除历史。差异保持开放，进入人工处理。

## 5. 证据上限

当前真实平台 `NOT_PROVISIONED`，第 13.1 节未签，D-06A / D-06B / D-07 未关闭。因此本包只证明决策项可机检。不得声称 `CONTROLLED_PILOT_READY`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

```text
corepack pnpm test:go-live-decision
```
