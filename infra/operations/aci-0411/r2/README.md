# ACI-0411 R2 请求局部证据与原生快照读取

状态：IMPLEMENTED / SOFTWARE-TESTED / PREDEPLOYMENT_SECURITY_REVIEW_PENDING。
同一411返修；保留V1八文件和runtime旧证据。R2没有装入ERP；不能把合成fixture当实际补证完成。

## 已实现的执行路径

`request_evidence.py` 是标准WSGI middleware：只包裹固定签名GET的响应迭代器，在完整响应
消费完毕、调用原生iterator.close之前观察。实际Frappe源码的ClosingIterator在close时运行
after_response任务和destroy；V1 post_request更晚，因此丢失请求local。R2不改vendor、
不替换函数、不注入调试器，也不调用缓存getter/DB/Redis/hook/script。
普通未签名或无效签名请求直接走原application，原body/header/状态保持。诊断错误静态日志，
不阻断手工请求；缺回执使证据验证失败。preload后在worker内重取PID/starttick。

固定原用户/三原Item/租户诊所/站点prefix和四个方法，manifest来自400/401/397和15源的
raw hash。观察目标是该用户在当前请求已驻留的roles/UserPermission哈希表值、已展开
doc_events_hooks、get_installed_apps原函数的request_cache值，以及同一时点resident app_hooks。
只get已存在dict，不调用defaultdict工厂；MISS不可填充或当空。UserPermission只输出目标
doctype投影及全值摘要，其他用户、患者规则原文不输出。local展开与resident tuple/wildcard/
回调顺序比对。安装应用顺序保留；apps_on_bench不能冒充installed列表。

允许GET：身份（原Inventory）、三Item get_doc_permissions（原Inventory）、固定虚拟
Permission Inspector/debug（三Item/原Inventory目标，现有Administrator操作者）、原生
get_installed_app_order（现有Administrator）。这只是观察能力，不替原生授权；不赋权。
方法、query、主体/目标、Host、nonce、时间、scope全签名，不能改任意doctype/user/method。
固定15分钟/每worker32、0700目录/0600/O_EXCL/O_NOFOLLOW、独立R2域分离HMAC。

`native_collect.py` 使用已有受控Admin短时session文件，不登录、不扫描口令、不重定向。
每个连接跑三目标Inspector及apps全部四项，最多8组/32签名请求，另2个未签名Admin身份GET。
只用回环8000或8104；直接8000更易保持worker连接，8104代理可能重分配。
覆盖必须由独立外部proc inventory与逐请求回执核定，不能凭HTTP200或连接数放行。

`snapshot_evidence.py` 只读已经产生的原生.sql.gz，不执行SQL、不调用数据库客户端、
不生成备份。必须先有独立批准的native-job审计原件hash，含正确scope/原三Item与单位、
实际producer source、完成状态、single_transaction、DDL排除、无非事务表、完整性和时间。
这些是外部真实证明义务，不能由本程序、操作者自拟JSON或单独--single-transaction源码代替。
真实job审核未到，不能为已有备份补造该回执。

读取器校验原件前后hash/同fd、0600/无symlink、大小上限、gzip/SQL边界，拒绝部分备份、
未知语句/表达式/危险version comment、非InnoDB表、截断、缺表/原用户/原Item/单位或scope。
只投影原用户/角色/权限/安装顺序/三Item版本；业务表仅生成计数/哈希承诺，不导出历史行。
原生备份的多gzip成员格式可读。解析器是保守子集，遇到不支持格式给失败，不猜值。

`verify_evidence.py` 复算签名、nonce/身份/query/source/时间/代际和所有worker的三Item+apps
覆盖；缺一项、值分歧、local展开不同即拒绝。`compare_snapshot` 比较native snapshot和
版本化配置/实际缓存；非空UserPermission需原生链接/祖先展开证据，本版本明确拒绝，
不重写第二套权限算法。三Item/User/profile版本不匹配或应用顺序不同亦拒绝。
返回的是“与固定快照/配置的值一致”，不自动证明live DB新鲜度、全局当前一致性或历史授权。
后续历史读取若采用该方法，必须固定同一原件及cutoff，不能换回多次live分页却沿用证明。

## 可重跑的软件检查

Linux/Python3.11以上；依赖仅Gunicorn23测试运行器，业务无新增依赖：

```sh
python -B infra/operations/aci-0411/r2/test_evidence.py
python -B infra/operations/aci-0411/r2/linux_fixture.py
```

25个unit；实际WSL Gunicorn23的preload/2worker/32签名GET+2身份GET、私有回执和
native_collect→verify CLI链通过。合成状态不导入Frappe/不连接ERP；不是ERP局部值证据。

## 审后操作接口（本轮禁止安装、reload或重启）

准备器CLI接受 --contract/--subject/--original-items/--source-index，各配同名-sha256，
以及 --root/--generation/--cache-prefix/--site-host。root必须全新；不会安装或调用ERP。
WSGI候选入口是 `request_evidence:create_app()`，保留父目录冻结worker_snapshot.py。
实际启用需另审新的精确source、启动差异和挂载；factory要求ACI0411_R2_MANIFEST。
初始化/源布局错误仅停取证，返回原native application，不妨碍正常worker服务。
现有服务无法在不切换WSGI入口的情况下启用R2；当前owner禁止重启，不执行部署。

审后固定原件的离线CLI：

```sh
python r2/native_collect.py --manifest PRIVATE --session PRIVATE --port 8000 --out PRIVATE_NEW
python r2/verify_evidence.py --manifest PRIVATE --transcript PRIVATE --inventory PRIVATE --observer-source-sha256 REVIEWED_SHA256
python r2/snapshot_evidence.py --manifest PRIVATE --original-items-file FROZEN_397 --archive PRIVATE_SQL_GZ --archive-sha256 APPROVED_SHA256 --job-receipt PRIVATE_AUDIT --job-receipt-sha256 APPROVED_AUDIT_SHA256 --out PRIVATE_NEW
```

inventory的generation/workers/before/after来自维护方外部proc，不能由样本自己宣告覆盖。
过期manifest仅离线复算；新run不能借旧授权自动续期。真实key/cookie/原始投影/SQL内容
仅受控私有路径，输出摘要不含它们。没有全量下载端点、SQL执行器、迁移、队列或新服务。
ERP经营/Medplum临床归属、原生权限/审计/医生确认保持。当前400门禁/历史BLOCKED保持。
