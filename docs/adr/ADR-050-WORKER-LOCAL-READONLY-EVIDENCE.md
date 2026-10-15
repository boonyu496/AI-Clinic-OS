# ADR-050：worker 内只观察的权限缓存取证

状态：DRAFT — ACI-0411 已获实施指令；待独立安全复核和 owner 部署决定。

## 背景与决定

ACI-0400 的五项权限/一致性要求仍未满足。410查找未确认充分原生导出路径。
新进程、配置表、静态源或仅 Redis 都不能代表既有 worker 的进程内 ClientCache。
实施独立目录的 Gunicorn 标准 hooks 适配器，仅对短时签名的固定原生身份 GET
作当前 worker 内驻留缓存投影，回执写私有目录。此为新的运维特权读取能力，
不属于一般员工或临床 UI。它不添加 FHIR/ERP 跨系统连接，也不把 ERP 数据复制
为另一系统事实源。实际装入服务前先独立安全复核与 owner exact SHA 部署决定。

## 替代方案

- 静态源/Server Script 配置导出：不足以证明已加载缓存。
- 新 bench 或直接 Redis：不能代表现有各 worker，且不在本实施边界内。
- 临时 API Server Script、vendor patch、运行中 debugger/dump：不采用。
- 继续寻找未证实 API：不能替代具体可执行取证实现。

## 数据所有权与权限、安全

ERP经营、Medplum/FHIR临床、Knowledge知识所有权保持。固定 manifest 来自400/401
冻结 scope 与原用户，服务端受保护文件不能由 HTTP 改 user/doctype/method/key。
短时 HMAC 是 owner 授权运维 capability，不是原用户角色授权。原用户身份由
原生 GET 响应与 nonce/worker 回执对账；不能把仅200或管理员权限当原用户证据。
无新 HTTP 端点；不读取 cookie 内容到回执、不取患者/业务全文/全量缓存。
append-only私有文件/HMAC/worker-start/代际绑定，审计失败不得当成功证据。
本回执不是正式临床审计验证；独立复核要核对实际部署/导出主体与审批引用。

## 临床安全与完整性

不修改权限、租户隔离、医生确认、库存或正式医疗动作。观察器故障不影响原生
手工业务请求；证据验收失败关闭。MISS不重建，不运行脚本/hook/cache getter。
保留tuple key/wildcard/有序映射，不把空投影用于放行。
只获得当前worker驻留样本；角色DB新鲜度、请求local展开、跨worker原子性和400
其余要求仍须真实证据，不修改408分类器或冻结验收标准绕过阻断。

## 运行成本、迁移与回退

无schema/migration、新服务、数据库、队列或依赖。标准 hook 的敏感读取与少量
私有fsync仅在短时有效签名请求发生。新增配置需要审实际参数和已有hook组合；
若需reload，形成新generation，不追认历史worker。不能未经复核安装。
回退恢复此前冻结配置/启动参数与同一 ERP image，按批准窗口reload；私有证据
保留，session/key到期撤销，不删除历史记录或操作DB/Redis。

## 验证和未决事项

11个本地测试；隔离 Linux Gunicorn 23.0.0 两worker/8GET/签名回执/外部proc覆盖/
0600与拒绝覆盖、宽权限拒绝已实际执行。该程序是合成缓存，不是 ERP。
真实ERP设施未装入，独立安全复核、部署授权、真实原件与400逐项闭环均未完成。
ACI-0411保持开放运行阶段；代码复核不得当整个工单终验。
