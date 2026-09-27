from pathlib import Path
p=Path('apps/doctor-web/src/api/encounter-start-recovery.test.ts');s=p.read_text(encoding='utf-8').replace('fetch.mock.calls[1][','fetch.mock.calls[1]![').replace('fetch.mock.calls[2][','fetch.mock.calls[2]![');p.write_text(s,encoding='utf-8')
p=Path('docs/05-INTEGRATION-CONTRACT.md');p.write_text(p.read_text(encoding='utf-8')+'''
## ACI-0285 / CLIN-CORE-01 根因返修合同（候选，待独立复核）

- Patient 搜索逐个验证资源类型、ID、tenant/clinic tag；一条异常资源使整批失败关闭，不把外部过滤器成功当范围证明。Patient 条件创建的既有结果必须匹配原登记载荷；改载荷同键返回 409。Encounter 条件创建及核对必须匹配原操作 tag、精确 Patient subject、范围、in-progress 状态与有效开始时间。
- 人工确认回执签发/绑定与对应审计在同一 PostgreSQL executor 的同一事务内提交。必需审计异常回滚，缺少事务能力失败关闭；COMMIT 回复丢失是 OUTCOME_UNKNOWN，不宣称已回滚。历史未审计回执不能绑定或恢复成已验证操作。
- 新增兼容端点 POST /v1/patients/:patientId/confirm/reconcile（PATIENT_CONFIRM_EXISTING）与 POST /v1/encounters/start/reconcile（ENCOUNTER_CREATE）。均重新执行现有服务端授权，使用原 actor、tenant/clinic、Patient、Idempotency-Key；Encounter 核对另需原 confirmationId。不能用新键核对其他操作。
- 核对只搜索外部既有资源，不创建 Patient/Encounter。返回 SUCCEEDED 或 CONFIRMED_ABSENT 前必须追加读取核对审计；发现既有 Encounter 后允许修复原本地绑定和今日接诊投影。已附接的引用与平台查询不一致时仍为 OUTCOME_UNKNOWN。CONFIRMED_ABSENT 保留原绑定，仅允许原键重试；不授权新 UUID。
- 外部创建成功后本地附接失败、网络中断或响应异常，创建端点返回 503 ENCOUNTER_START_OUTCOME_UNKNOWN，保留持久绑定，禁止同 actor/Patient 用新回执另起未决操作。前端在模块内存保留最小患者引用、回执与原键，展示原操作编号、禁用新写并提供核对/原键重试。跨页面有效，不写敏感 browser storage；刷新/退出丢失内存引用时只能进入受控人工核对，服务器未决绑定仍阻止该 actor/Patient 新建，不声称支持刷新后自动恢复。
- Patient/Encounter 临床事实仍仅在 Medplum，Integration 仅持最小流程引用与审计，不增加 ERP 写入。创建接诊角色保持现有动作目录；VR-028501 R1-F07 与工单 forbidden_actions 的冲突尚未获得所有者裁定，不宣称此条已关闭。正式病历确认、签方和接诊完成仍要求既有合格医生授权。
- 新迁移 0064 只加范围内操作键唯一索引及追加核对审计表，不重写既有迁移/历史行。历史重复键使迁移失败，必须先受控盘点；不得自动删除或改写冲突。应用回滚保留审计表和操作索引；旧版顺序审计实现存在已知缺陷，不应直接恢复高风险写入口。真实 PG、Medplum/Dex、浏览器证据未取得时分别标 NOT_RUN，不解除生产门禁。
''',encoding='utf-8')
p=Path('docs/10-AUDIT-SPEC.md');p.write_text(p.read_text(encoding='utf-8')+'''
## ACI-0285 患者确认与接诊原操作核对审计（候选）

确认签发、Encounter/Appointment 请求绑定与各自 PATIENT_CONFIRMATION_* 审计共用数据库事务；审计失败不得遗留可用回执/绑定。恢复核对读取原确认/绑定审计证据，并在返回结果之前向 patient_confirmation_reconciliation_audit_event 追加 PATIENT_CONFIRMATION_RECONCILED 或 PATIENT_CONFIRMATION_ENCOUNTER_RECONCILED。该表只提供 INSERT 方法，保存 UUID、actor/role、tenant/clinic、Patient/confirmation/Encounter 最小引用、原操作散列、FOUND/ABSENT、correlation_id、UTC 时间；不存姓名、电话号码、FHIR JSON、原始幂等键。每次核对追加事件，不覆盖原确认或绑定事件；核对审计失败不返回成功/不存在结论。外部结果未知保留原引用，不伪造成功审计，不删除可能成功的临床记录。

0064 的历史影响：索引验证既有行唯一性；核对审计表初始为空。没有自动修复/删除历史数据。应用回滚保持此表及既有审计；需撤销 schema 时只能在未被共享接受、审计表为空且人工确认无活动原操作的受控数据库迁移窗口处理，已有审计数据不得 DROP。该候选未执行物理数据库迁移。
''',encoding='utf-8')
