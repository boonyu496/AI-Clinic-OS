# 单选事务快照证明边界

新协议请求原身份的 InnoDB consistent snapshot。成立条件是全部被导出表为 InnoDB 且 schema 稳定/无并发 DDL；后者本候选不证明。所有表（含合同外出现表）非 InnoDB 即拒绝，不过滤出错表求绿。13表只说明归档内合同覆盖，不证明账号不可见catalog。

不会产生/证明全实例读锁，不证明 DDL 排除、全局历史截面或精确服务端事务开始时间。旧R4/409时效、400、历史和整个411保持未证。原生参数和退出成功也不能替代这些未知。新消费者状态明确标注SCHEMA_STABILITY_UNPROVEN；R4值相等仅是值对账，不排除旧时点ABA。

新context必须含consistency_protocol，新审批种类及限制确认必填；不接受旧全局锁审批/context。限制策略不能通过参数或失败自动回退修改。30秒/128MiB/私有原件/host-only见证/审计/option清理/源与服务绑定保持。

当前账号真实导出权限与工具效果仍待另批实测；未发现或验证的新权限不补、不换身份、不重启。本轮没有SSH、ERP、DB/Redis、真实原生备份、实际private plan或新run。
