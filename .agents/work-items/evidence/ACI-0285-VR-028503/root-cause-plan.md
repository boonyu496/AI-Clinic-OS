# ACI-0285 第三轮失败后的根因修复计划

执行者：codex@host。被审对象：95a897f6cce3b8521d800037d0b7d87f9f5ec047。

本次继续沿 CC-00～CC-07 与 R1-F01～R1-F07，不新增产品功能。原候选失败结论不会被修复后结果覆盖。

| 原要求 | 根因及后果 | 最小修复 | 验证与关闭标准 |
| --- | --- | --- | --- |
| CC-00 / R1-F01 | active WorkItem→AgentOutput 与 AgentOutput→矩阵哈希不匹配；原日志缺失；TaskRequest/AgentOutput 不符合完整 Schema。候选无法完整复算。 | 保留历史报告原件；使用本次真实命令输出替代 active 缺失证据；按最终 LF 字节从叶到根重算引用及自哈希；修正 required 字段、枚举和额外字段。提交后在第二个干净检出复算全部 active 引用。 | 完整 Draft202012Validator 0 错误；active 引用原件存在且字节 SHA 全匹配；候选可干净 detached 还原。 |
| CC-03 / CC-07 / R1-F07 | WorkItem 已采纳 A，TaskRequest 仍禁止登记角色创建，矩阵摘要仍声明裁决未完成；权限文档正文状态与索引矛盾。 | 同步 TaskRequest 的 forbidden_actions/acceptance_criteria 与已记录裁决；修正 active 矩阵摘要与数字；权限文档明确 BASELINE 仅为合同，不代表运行验证。 | 合同一致性断言；登记允许 DOCTOR/NURSE/CLINIC_ADMIN；无资格医生、护士、管理员不可确认病历、签方或完成；平台管理员/错范围拒绝。 |
| CC-00 / CC-07 主体分离 | 受控工单及矩阵明确 codex@host 为前轮生产修复者，因此 codex@host 不得签整个候选的独立 PASS。 | 保留真实实施身份；创建无循环引用的实施/待复核身份清单；separation_status=NOT_RUNTIME_VERIFIED；维持 AWAITING_VALIDATION，下一位非作者复核。 | 不伪造独立完成；最终交付 exact Candidate/immediate Parent/baseline/changed_paths；由非 codex/cursor/antigravity 的主体另行验收。 |

生产行为、数据归属、权限、安全检查、API、迁移与临床规则均不修改。授权来自用户“复核不通过就制定修复计划执行修复”；仅本次合同/证据修复，不 merge/push/deploy。

真实 PostgreSQL、Medplum/Dex 和浏览器 E2E 未验证，不以更多 mock 弥补；所需后续条件为受控合成环境和相应访问授权。保留 GO_LIVE_WITHHELD 与 GL-OBS-5DAY。
