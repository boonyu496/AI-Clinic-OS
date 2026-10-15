# ADR-051：请求局部只观察与固定原生备份的补证

状态：DRAFT / ACI-0411-R2 / 待独立安全复核，未获部署授权。

## 背景和决定

VR041102对V1部署与24实样本有条件通过，整体REQUEST_CHANGES。缺角色/UserPermission
DB新鲜度、request-local/installed-appcache和全局历史一致性。owner明确同一411返修，
不直连DB/Redis、不清cache、不赋权、不重启ERP；必要设施先做可审候选。
在独立r2目录实现标准WSGI响应close前的固定scope观察、原生读取采集和离线回执验证；
另外实现已产原生备份的只读解析/版本对账，不产生数据库连接或执行dump命令。
V1八文件/旧APVR/24样本和原scope结论不改，R2不能追认旧409/411的局部值。

## 替代方案

原生17请求能取得版本化配置和真实安装顺序，但不能单凭它证明缓存新鲜度。
V1 post_request在原生close/destroy之后，追加键名不能取回request context。
直接Redis/SQL、cache getter MISS重建、vendor patch或debugger/hot injection不采用。
开启经营冻结或生成新全库备份均不在当前执行授权，不能为了补件自行运行。
已有备份即使hash稳定，仍缺生产作业/事务/DDL/完整性证明，不将其自动判作当前快照。

## 所有权、安全和临床影响

无新服务/数据库/跨系统直连，ERP仍为经营事实源，Medplum/FHIR仍为临床事实源。
新能力是限时受保护运维观察，不增加一般用户权限。原生Admin身份与原Inventory目标
严格区分，私有manifest固定操作者/方法/三Item，HMAC不能替代原生授权或临床确认。
只窥请求local已存在值和resident map，不调用resolver/DBRedis/hook；没有任意键或方法接口。
私有append-only签名回执失败不算成功，观察失败不阻断手工业务响应；临床审计不因此获证。
备份以已独立批准的原生job audit和raw hash为信任输入，不接受仅布尔声明或自造证明。
只投影原用户配置/三Item版本和不可逆业务表承诺，不能导出患者/历史行或成为下载所有路径。
非空UserPermission规则、旧快照版本不合和未知SQL格式均拒绝，不重写权限策略。

## 成本、兼容、迁移和回退

无业务API/schema/migration/运行依赖变更。签名小GET才增加局部投影/fsync；离线备份
读取限128MiB/语句8MiB，文件权限/同fd/hash/gzip严格核验，大规模原件须另审上限。
WSGI wrapper由正常启动入口加载，不改vendor或运行中函数。未来审定启用必须保留原
image/worker/thread/timeout/原配置与回退证据；现约束下不安装、不重启，不编造热切换。
撤销只需在另行获准窗口恢复旧WSGI入口；不清cache或回滚业务数据，旧证据继续保留。

## 已验证与仍缺

25unit和实际Linux Gunicorn23/preload/2worker/32签名样本+2身份GET，完整CLI链通过；
这是合成fixture。真实ERP只补了17次原生配置读取、15静态源、2份既有备份hash/头信息，
没有R2真实请求局部样本或获批一致性job原件。四项整体门禁仍开，修复候选先交独立安全复核。
