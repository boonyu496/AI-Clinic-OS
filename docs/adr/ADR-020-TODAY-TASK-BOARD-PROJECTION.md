# ADR-020：今日任务板投影口径

- **状态：** `Accepted — ACI-0131 domain; ACI-0170 production_verified assembly candidate`
- **日期：** 2026-09-08；修订 2026-09-11（ACI-0170）
- **关联工作包：** OPS-01 ACI-0131
- **决策依据：** 项目所有者书面指令「继续执行ACI-0131」。交付队列人类门禁为「无」。契约版本 `aci0131-today-board-v1`。候选仍须非实施者独立复核。真实 Medplum/ERPNext 合成联调环境仍 `NOT_PROVISIONED`，本切片不得声称 `INTEGRATION-VERIFIED`。

## 背景与问题

首页长期显示「暂无可安全聚合的待处理事项」，医生无法在一个工作视图看到待接诊、待签病历、待签方、待收费、待发药和异常。若把任务板做成第二套患者记录、收费账本或库存余额，会破坏 `AGENTS.md` 的数据归属与过账不可变边界。

## 决策

1. **任务板是工作视图，不是系统的记录源。** `sourceOfTruth` 固定为 `PROJECTION_NOT_SYSTEM_OF_RECORD`。临床事实仍在 Medplum；经营事实仍在 ERPNext；发药/库存过账仍在既有 Integration 工作层。
2. **只保存最小引用。** 投影行包含 tenant/clinic、营业日、任务种类、来源种类/标识、encounter/patient 引用、开关状态与可选异常码。禁止写入病历正文、处方行、金额、药品名或库存数量。
3. **P0 聚合桶。** `WAITING_INTAKE`、`NOTE_UNSIGNED`、`RX_UNSIGNED`、`CHARGE_PENDING`、`DISPENSE_PENDING`、`EXCEPTION`。异常码限于 `PRINT_FAILED`、`INVENTORY_EXCEPTION`、`RECONCILIATION_FAILED`。待随访不在本垂直结果内。不新增临床或财务状态机。
4. **关闭项不进入今日板。** 只展示 `OPEN` 且属于当前 tenant/clinic/营业日的引用。营业日按 `Asia/Shanghai`。
5. **权限。** 同范围医生、护士与诊所管理员可读取。AI 拒绝。护士仍不能签方。
6. **审计 fail-closed。** `TODAY_BOARD_READ` 审计失败返回 `503`，不返回待办。审计不记录姓名、正文或金额。
7. **未配置 fail-closed。** 无 `DATABASE_URL` 时生产路径保持 `UnconfiguredTodayTaskBoardProvider`。首页保留安全空态，不编造待办。
8. **ACI-0170 生产组成。** `DATABASE_URL` 存在时，`production_verified` 装配 Postgres 投影仓储、只读组装器与 append-only 读审计。任务板仍不是系统的记录源。Quick Visit 创建 Encounter 后尽最大努力投影 `WAITING_INTAKE`；投影失败不得阻断接诊。

## 备选方案与取舍

| 方案                              | 结论 | 原因                               |
| --------------------------------- | ---- | ---------------------------------- |
| 把任务板做成第二套 Encounter 列表 | 拒绝 | 破坏临床事实归属                   |
| 投影中缓存 SOAP/处方/金额         | 拒绝 | 变成第二病历或第二套账             |
| 本切片实现待随访                  | 拒绝 | 超出队列垂直结果                   |
| 新增待办状态机驱动正式医疗行为    | 拒绝 | 状态机配额为 0；正式动作仍走原路径 |

## 数据、权限、临床安全与运营影响

Patient/Encounter/病历/处方仍以 Medplum 与既有工作层为准。收费与日结仍以 ERPNext 协调视图为准。任务板失败不得阻断直接接诊、手工病历、签方、收费或发药。护士可读板，仍不能签方。

## 迁移、回滚与验证证据

- 新增 `0017_create_ops_today_task_projection.sql`；回滚为 `DROP TABLE ops_today_task_projection`（仅共享环境接受前）。
- development/test 可使用内存投影仓储；无 `DATABASE_URL` 时生产路径保持未配置 fail-closed。
- ACI-0170 新增 `0025_create_ops_today_task_board_audit.sql`；回滚为 `DROP TABLE ops_today_task_board_audit_event`（仅共享环境接受前）。
- ACI-0170 在 `DATABASE_URL` 存在时装配 Postgres 投影与读审计；Encounter 创建后的 `WAITING_INTAKE` 投影失败不得阻断接诊。
- 验证：六类聚合、关闭项排除、跨诊所隔离、严格 schema 拒绝临床/金额字段、医生/护士/管理员可读、AI 403、审计失败 503。不声明生产就绪或 INTEGRATION-VERIFIED。
