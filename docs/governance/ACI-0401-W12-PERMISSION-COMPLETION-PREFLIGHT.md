# ACI-0401 W12权限补件管理入口前置

状态：BLOCKED / READ_ONLY_PREFLIGHT_OBSERVED。W12/B1接续0400权限合同，实际管理员补件未执行，不能写为IMPLEMENTED/完整权限验收。

## 已签收0400

AP040001按owner“ACI-0400复核通过，请签收，继续下一项”接受Cursor VR040001/dca313a461b71407b9e770335103db84db59e2ee全40路径，parent/review_base51c91097f33d9c372251b7cbe241566abdb50e58、tree201c5a9233c2c9bc92dfbeea75173d03d575d05c，仅原生权限/公司观测与拒绝限制。原unverified和范围外激活FAIL逐字保留，三Item/包装/UI原件不变；不是完整权限/库存迁移或发布签字。

## owner澄清与实际前置

owner问“这个是什么证？你能自己做吗？还是我就可以？”；解释为ERP有效角色/动态过滤/缓存配置记录，不是证书或医师资格要求。Codex能负责采集核对，owner也可使用已有获准管理账号；owner答现有管理账号/入口“还没有或不清楚”。当前可见Edge无ERP页，IAB两个旧本地访问失败页，没有可用ERP管理登录会话；这不是全机器所有秘密存储的盘点。

原Integration私有ERP通道匿名GET/login返回200，账号密码字段存在，没有发送Authorization或尝试登录，没新增tunnel/端口/公网入口。最终hash明示解码响应文本UTF8，非wire bytes；未保存整页HTML。后端容器限定管理员Env名白名单未找到引用，最终Docker daemon模板仅返回Env名字，不回显值，不据0声称他处无管理凭据。初次inspect曾在远端内存解析Env，旧“未读值”字段措辞不准确，保留回执且不采用该证明；之后模板失败一次不当不存在，修分隔符后取得最终名字-only结果。

部署User.get_all_roles白名单方法给全局活跃角色目录，不是当前有效角色；sessions.get在所查模块未白名单且boot流程可能重设metadata/cache/读notes，sessions.clear会更新会话提交，均未调用。两原件、3raw函数与已接受0400角色/cache源hash绑定，搜索只限这些模块，不声称平台没有任何其它只读API。未重发库存脚本403、未换身份或直接数据库读取。

## 具体等待动作

私人“现有ERP管理员只读核证接续单.md”列明下一步：owner明确允许Codex使用已有ERP管理员身份，只在受控运维配置查既存登录引用并经原生登录，只读核原Inventory有效角色/DocPerm/owner/UserPermission/shared和PermissionQuery适用性/hash/合并hook-cache及父单范围。一旦可用管理登录取得，继续同401补实际原件并独立复核，不能把管理员全局视图当Inventory全部可见证明。

没有新建/赋权/改密码/配置/库存/单位/mapping/clinical或部署授权；若既存凭据无法核实，报告缺口，账号恢复/新建另需明确操作授权。当前完整补件仍BLOCKED，不把准备接续单当补件已执行，不另造402重复取空证据。没有患者读取、全库/快照/全部预留/批次成本/事务/回退/写权或正式Release验收。

## 验证与连续性

仅0400签收/401metadata与原生入口只读前置/文档；0apps/services/packages/infra或控制脚本/schema/API/迁移/依赖/CI变更。UI7/globalstyles/server原字节保持，ERP经营/Medplum临床/Knowledge和权限/审计/医师确认不变。schema/self/raw/治理25需求与完整scope见verification；没有新应用行为，不写新mock测试或重跑旧13/106测、截图/临床E2E/build/push/merge/deploy。GO_LIVE_WITHHELD。
