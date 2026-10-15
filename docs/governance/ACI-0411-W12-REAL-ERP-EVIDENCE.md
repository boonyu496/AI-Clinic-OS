# ACI-0411 W12 真实 ERP 部署与取证

状态：**已部署已审候选，真实运行态取证与缺口对账已执行，AWAITING_VALIDATION**。
本记录接续部署前软件包，不能改写其历史状态或作为实施者终验。

部署源码 ec968f7d2e27c0d1ae4aed8fd57e8c20eaa6964c，全49路径/8个Python源与
VR-041101绑定；owner授权DEPLOY-041101。独立复核PASS只限部署前软件安全。
实际后端保留固定digest镜像、2个gthread worker/每个2线程/timeout120、原数据卷。
启动仅加Gunicorn配置和manifest两个环境项、不可变代码只读挂载和私有run挂载。
预检无同名配置/hook，合并配置减去这四项后与原配置完全相等。仅重建backend，
其他服务ID/image/start/restart保持；未重载frontend。健康ping200/pong，回退原配置已备。

## 实际证据

原Inventory API凭据留在既有integration容器内，签名proof只在SSH链路/内存中传递。
保留已审sid采集器不改；本次附原生node:http适配器并显式设Host。第一批fetch的
12个身份GET均200但零回执，已判失败并保留。更换传输后两批24个GET均200且同原身份，
24份HMAC回执与独立proc清单、nonce、时间、scope、source、generation逐一关联，
覆盖2/2真实worker。两个map每份均healthy/resident/unexpired，跨worker/两批投影相同。
第一批失效原因仅根据传输变化推断Host处理差异，没有dump实际请求头。

前后各35次原生管理读取（各1次登录），除时间/correlation外选定配置完全相等；
10个doctype有效meta与live配置一致，scope内User Permission和DocShare均0。
活动Permission Query及所有活动Server Script两窗原生count/list均0，resident脚本投影亦空。
另18次原生Permission Inspector请求（1login/17GET），3原Item同Inventory均6有效角色/read true。
绑定当前20个相关静态源文件、28个doc_events函数引用，既审5个adapter源码hash保持。
管理员GET与正常auth/dispatch可能更新会话、缓存、访问日志；没有业务库存/权限/临床写，
也没有DB/Redis直连、cache getter/clear、框架resolver或任意脚本执行。

## 五项对账与剩余边界

详见runtime/gap-reconciliation.json，保留400原始要求逐字原件。已解决真实服务worker
resident merged hooks/script map未采集这一具体缺口；原角色/权限/脚本资料也已当前重取。
这仍不能证明角色和User Permission缓存与DB新鲜度、request-local doc_events展开、
enabled-app列表自身cache、全局原子或可版本化完整历史导出。五项严格总体门禁仍为
NOT_SATISFIED，408分类器与旧readiness原件不改，历史/订单导出没有执行或自动授权。
脚本0仅限上述scope和窗口；没有脚本就不伪造脚本内容hash。

15分钟manifest到期自动拒绝观察，不重启或清缓存续期。代码保持只读安装；私有回执
和过期manifest在受控主机保留供独立HMAC复算，真实key不进入仓库/本地公开证据。
后续修复角色/UserPermission观察范围或历史一致性须在同一411登记新候选并审范围，
不能改已审8py或把经营冻结当作默认取证手段。

## 复核交付

请以runtime/candidate.json的完整SHA/parent/tree/路径绑定为准审本运行阶段，
与原部署source区分。私有访问说明C:/Temp/ACI-0411-runtime-private-review.md；
最终独立复核结论尚未生成。敏感scope/角色/源配置/缓存投影仅放私有原件，仓库保留hash与计数。
无API、schema、迁移或依赖变更；临床事实仍属Medplum，运营事实仍属ERPNext。
本次不是生产就绪、整体历史放行或411所有者最终签收，GO_LIVE_WITHHELD。
