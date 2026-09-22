# ADR-020：今日任务板投影口径

- **状态：** `Accepted — ACI-0131 domain; ACI-0170 production_verified assembly candidate; ACI-0183 follow-up overlay candidate`
- **日期：** 2026-09-08；修订 2026-09-11（ACI-0170）；修订 2026-09-12（ACI-0183）；修订 2026-09-22（ACI-0259）
- **关联工作包：** OPS-01 ACI-0131 / ACI-0170 / ACI-0183 / ACI-0259
- **决策依据：** 项目所有者书面指令「继续执行ACI-0131」。交付队列人类门禁为「无」。契约版本自 ACI-0183 起为 `aci0183-today-board-v2`。候选仍须非实施者独立复核。真实 Medplum/ERPNext 合成联调环境仍不得因本切片声称 `INTEGRATION-VERIFIED`。

## 背景与问题

首页长期显示「暂无可安全聚合的待处理事项」，医生无法在一个工作视图看到待接诊、待签病历、待签方、待收费、待发药和异常。若把任务板做成第二套患者记录、收费账本或库存余额，会破坏 `AGENTS.md` 的数据归属与过账不可变边界。

## 决策

1. **任务板是工作视图，不是系统的记录源。** `sourceOfTruth` 固定为 `PROJECTION_NOT_SYSTEM_OF_RECORD`。临床事实仍在 Medplum；经营事实仍在 ERPNext；发药/库存过账仍在既有 Integration 工作层。
2. **只保存最小引用。** 投影行包含 tenant/clinic、营业日、任务种类、来源种类/标识、encounter/patient 引用、开关状态与可选异常码。禁止写入病历正文、处方行、金额、药品名或库存数量。
3. **P0 聚合桶。** `WAITING_INTAKE`、`NOTE_UNSIGNED`、`RX_UNSIGNED`、`CHARGE_PENDING`、`DISPENSE_PENDING`、`FOLLOW_UP`、`EXCEPTION`。异常码限于 `PRINT_FAILED`、`INVENTORY_EXCEPTION`、`RECONCILIATION_FAILED`。ACI-0131 明确排除待随访；ACI-0183 仅以读取时叠加补齐该桶，不新增临床或财务状态机。
4. **关闭项不进入今日板。** 只展示当前 tenant/clinic 下的 `OPEN` 引用。营业日按 `Asia/Shanghai`。`WAITING_INTAKE`、`NOTE_UNSIGNED`、`RX_UNSIGNED`、`CHARGE_PENDING`、`DISPENSE_PENDING` 若仍为 `OPEN` 且营业日不晚于看板日，则跨日结转到今日板，以便未完成接诊从今日板恢复。`FOLLOW_UP` 与 `EXCEPTION` 仍只展示看板当日。未来营业日与已关闭行不进入今日板。任务板仍不是 Encounter 状态机；完成接诊后应关闭对应投影，否则未关闭的候诊行也会被结转。
5. **权限。** 同范围医生、护士与诊所管理员可读取。AI 拒绝。护士仍不能签方。
6. **审计 fail-closed。** `TODAY_BOARD_READ` 审计失败返回 `503`，不返回待办。审计不记录姓名、正文或金额。
7. **未配置 fail-closed。** 无 `DATABASE_URL` 时生产路径保持 `UnconfiguredTodayTaskBoardProvider`。首页保留安全空态，不编造待办。
8. **ACI-0170 生产组成。** `DATABASE_URL` 存在时，`production_verified` 装配 Postgres 投影仓储、只读组装器与 append-only 读审计。任务板仍不是系统的记录源。Quick Visit 创建 Encounter 后尽最大努力投影 `WAITING_INTAKE`；投影失败不得阻断接诊。
9. **ACI-0183 待随访叠加。** 当日 `requested` 且按 `Asia/Shanghai` 到期的 FHIR Task 在读取时并入 `FOLLOW_UP` 桶。Medplum/FHIR Task 仍是唯一随访事实源。禁止把随访 upsert 进 `ops_today_task_projection`。叠加走 ClinicalGateway `listFollowUps`，不走 `FollowUpApplicationService.list()`，以免额外 `FOLLOW_UP_LIST` 审计拖垮整板。模块关闭、网关缺失或叠加抛错时跳过随访桶。板面只含标识，不含 `displayName`、备注或自由文本。`FOLLOW_UP_MODULE_ENABLED` 默认仍为 false。

## 备选方案与取舍

| 方案                              | 结论 | 原因                                         |
| --------------------------------- | ---- | -------------------------------------------- |
| 把任务板做成第二套 Encounter 列表 | 拒绝 | 破坏临床事实归属                             |
| 投影中缓存 SOAP/处方/金额         | 拒绝 | 变成第二病历或第二套账                       |
| 本切片实现待随访（ACI-0131）      | 拒绝 | 超出当时队列垂直结果；由 ACI-0183 另切片完成 |
| 把随访写入投影表                  | 拒绝 | 会变成第二套 Task 事实源                     |
| 叠加失败则整板 503                | 拒绝 | 随访不可用不该阻断接诊看板                   |
| 新增待办状态机驱动正式医疗行为    | 拒绝 | 状态机配额为 0；正式动作仍走原路径           |

## 数据、权限、临床安全与运营影响

Patient/Encounter/病历/处方仍以 Medplum 与既有工作层为准。收费与日结仍以 ERPNext 协调视图为准。任务板失败不得阻断直接接诊、手工病历、签方、收费或发药。护士可读板，仍不能签方。

## 迁移、回滚与验证证据

- 新增 `0017_create_ops_today_task_projection.sql`；回滚为 `DROP TABLE ops_today_task_projection`（仅共享环境接受前）。
- development/test 可使用内存投影仓储；无 `DATABASE_URL` 时生产路径保持未配置 fail-closed。
- ACI-0170 新增 `0025_create_ops_today_task_board_audit.sql`；回滚为 `DROP TABLE ops_today_task_board_audit_event`（仅共享环境接受前）。
- ACI-0170 在 `DATABASE_URL` 存在时装配 Postgres 投影与读审计；Encounter 创建后的 `WAITING_INTAKE` 投影失败不得阻断接诊。
- ACI-0183 不新增迁移。随访叠加是读取时视图，回滚为关闭 `FOLLOW_UP_MODULE_ENABLED` 或撤掉 extra-tasks 装配。
- ACI-0259 不新增迁移。读取时按域规则结转仍为 `OPEN` 的接诊进度任务；回滚为恢复营业日等值过滤。完成接诊后若投影未关闭，候诊行会被结转，这是既有投影缺口被放大后的剩余风险。
- 验证：七类聚合、关闭项排除、跨日未完成接诊结转、随访/异常仍按当日、未来日排除、跨诊所隔离、严格 schema 拒绝临床/金额字段、医生/护士/管理员可读、AI 403、审计失败 503、叠加失败仍返回投影桶。不声明生产就绪或 INTEGRATION-VERIFIED。
