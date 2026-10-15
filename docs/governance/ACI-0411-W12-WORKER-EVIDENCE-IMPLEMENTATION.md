# ACI-0411 W12 worker只观察取证实现

状态：**SOFTWARE_IMPLEMENTED / SOFTWARE_TESTED / PREDEPLOYMENT_SECURITY_REVIEW_PENDING**。
**ACI-0411整体未完成，真实ERP取证缺口未闭环**。实现位于
`infra/operations/aci-0411/`，不是另一份待写代码的方案。下一阶段继续同一工单。

AP041001接受VR041001/source6ad541606678144369984b9a4f3c618a04c95c92全39，
parent/review_base20194450cd3533eff561e16cc18598fb6cc4e646、treec4e327260008d5715c0e07efd2930d833e3353e3。
原unverified/范围外FAIL逐字保留；该签收只对应410查找/方案，不批准新增设施部署。
411基于证据HEADffe3a85ffa68246420d0f6cded160dcff0dc9776。

## 已实施与自验

实现受保护run准备器、Gunicorn标准hooks适配器、resident-only投影、固定原生身份GET
采集器、离线HMAC/worker/身份/时间/请求回执逐一对账工具、11个本地测试及可重跑Linux
集成fixture。没有新HTTP导出端点，不改vendor或应用路由，不调用框架resolver/DBRedis/
清cache/任意method/script。固定Host/scope、15分钟run、短时证明、nonce防重放、
0600/O_EXCL/O_NOFOLLOW和0700回执目录、数量/大小限制，MISS/过期/不健康/布局不符拒绝。
保留doc_events tuple key与wildcard顺序。回执失败不能报成功；观察器初始化失败不妨碍
原生业务worker启动，写入失败不改变已完成的原生请求。

实际在既有后端容器的独立临时目录启动Gunicorn23.0.0的合成WSGI app，2worker/2thread/
回环8104，8GET200与两个worker全部签名回执、独立proc子进程清单一一匹配。
0600/拒绝覆盖、宽权限manifest与目录拒绝、准备器私有写与错误原件hash拒绝通过。
没有导入Frappe或连接ERP/DBRedis；这不是ERP运行态集成。测试前后既有ERP三个进程
PID/start_tick/命令摘要相同，只证明所查进程身份未变，不证明cache/业务状态不变。
初轮系统Python无Gunicorn，次轮配置import早于--pythonpath，两次stderr保留；修复使用
既有venv及显式配置import路径。后续按代码改变复测，只有最终源hash匹配结果用于本候选。

另只读捕获当前Frappe全局ClientCache布局与Gunicornconfig/base/gthread共5源，Frappe两源
与已接受410字节相同；原始源不是已加载进程证明。原件及全部迭代引用见implementation-evidence。
官方hook说明：[Gunicorn设置](https://gunicorn.org/reference/settings/#post_request)。

## 部署前独立复核与实际缺口

新增运维特权观察器必须先审ADR050、源、安全/权限/隐私/并发和实际启动差异，再由owner
对exactsource决定部署；当前未安装、reload、重启ERP或修改其启动配置。按根AGENTS高风险
主体分离及已签收410export-plan，实施者不能绕过此门禁来宣称实机已验。
本次交付独立安全复核，不是请求把整个411终验签收。部署/运行阶段继续411，不新开方案工单。

runtime-gap-reconciliation逐字列400五要求，目前五项NOT_SATISFIED；软件有真实多worker
集成不等于实际ERP取证完成。驻留样本不证明DB新鲜度、请求local doc_events展开、跨worker
原子快照、409旧时点或随后历史导出的一致性。即使取证器PASS也不能改408分类器或自动放行。

独立安全复核后，按本目录README在审定run/generation、同站点固定prefix/Host、既有原用户
session和外部worker窗口清单下采集真实ERP原件；MISS不主动重建。若需reload形成新generation，
不可追认409旧状态。将实际loaded map与角色/权限/脚本来源hash、查询适用性和一致性方法逐项
对账，完成后在同一411再作最终独立运行态复核。未知仍须保留，不能用fixture替代。

## 影响与验证边界

ERP经营、Medplum/FHIR临床、Knowledge所有权及权限/审计/医生确认不变；仅新增既有infra
目录中的运维代码与ADR，无业务/UI/API/schema/迁移/依赖改变。诊断文件是私有运维审计，
不是临床审计验证。11local/真实Linuxfixture、strict6/schema/self/raw/治理25需求/fullscope
见verification。旧UI7/397-410原件/旧APVR保持。未实际ERPcacheexport、PG/FHIR/临床E2E、
业务build/remoteCI/push/merge/deploy；未重复未改的26/106UI测试或截图。GO_LIVE_WITHHELD。
