# ACI-0411 R2 四项取证返修

状态：**IMPLEMENTED / SOFTWARE-TESTED / PREDEPLOYMENT_SECURITY_REVIEW_PENDING**。
VR041102的部署取证范围CONDITIONAL_PASS、整体REQUEST_CHANGES原件保留。未关闭411。

本轮新增8个Python运维文件，位于infra/operations/aci-0411/r2，原8文件字节不改。
已实现WSGI close前局部观察、原生固定读取、独立R2签名回执/验证、原件准备器和
只读原生备份解析/配置版本对账，不是仅登记返修或再写未实现的方案。

## 真实补件

- 17次原生请求（1次既有Admin登录、16GET）全部200；三原Item scope/单位核对、
  User.modified/角色/profile及完整原用户UserPermission两窗相等。后者不再限10个doctype，
  count/list仍0；真实原生安装应用顺序有3项。这些是配置读证，不自动证明缓存新鲜度。
- 三次有界静态源读取共覆盖15个固定文件，核WSGI ClosingIterator/destroy、Local/contextvar、
  RedisWrapper请求cache、request_cache与原生安装顺序入口。原生备份producer默认有
  --single-transaction/--quick/--lock-tables=false，源码不能代替特定备份的作业事实。
- 已有原生备份目录8文件，其中2个sql.gz；仅读取这两个原件的raw hash和头注释，
  不复制SQL、不解析业务行、不新建备份。缺独立批准的原生作业/DDL/完整性证明，未判快照通过。
- 结束时实际10个服务ID/image/start/restart与旧部署记录相同；后端healthy，既审8py一致，
  没有R2环境或挂载。本轮没有重启、清缓存、赋权或请求库存/临床写；原生认证/dispatch仍可能
  更新会话、缓存、日志及执行原有hooks，不能宣称全业务无任何副作用。

## 新设施与验证

观察器在原生响应close前读原用户roles/UserPermission请求驻留值、local展开doc_events、
installed-app request cache，并和同窗resident merged hooks核tuple/wildcard/顺序。
MISS/错误actor/源布局变化/部分响应/签名失败不能作为补证。正常请求和诊断写失败仍能完成
原生响应，缺回执由offline verifier拒绝。完整覆盖每个实际worker的三目标与apps请求。

备份读取器只消费独立已批准且hash固定的native-job审计+原件；同fd/权限/hash/gzip/
字面量SQL解析/表覆盖/InnoDB/原三Item scope单位和版本检查。只投影配置和业务表哈希承诺，
没有SQL执行/DB连接或导出业务行。与native配置和实际局部值对账；非空UserPermission
需原生链接/祖先展开证明，拒绝猜测。任何返回值均不自动授权历史。

25unit通过；WSL真实Gunicorn23/preload/2worker/32签名GET+2身份GET、0700/0600及
native_collect→verify CLI管道通过，状态全部合成，不是ERP局部样本。早期import解析到V1
和一次跨worker方法覆盖不足失败已保留；修复局部import路径和按持久连接采完整四操作组，
验证仍要求全部worker全部方法，不删测试、不放松覆盖。

## 四项现状

1. 角色：真实版本化配置已补；实际请求驻留采集器已实现，待安装前独立安全复核，当前未获R2实样本。
2. UserPermission：原用户全规则count/list及版本已补；驻留值和snapshot比对已实现，实际freshness未证明。
3. request-local/installed-app：原生安装顺序已读；新的正确观察时点/局部值/merge对账已实现并有软件集成证据，实际局部样本待。
4. 全局历史一致性：已有2个原件已绑定；不可变备份补证方法已写成读取器/版本比对，但真实job审计与一致性证明尚缺。

四项均不得改成整体已满足；400五项/408旧分类器、历史BLOCKED、GO_LIVE_WITHHELD保持。
现有服务必须切换WSGI入口才能用R2，当前owner明确不重启ERP，所以本轮不装入、不热注入。
下一位Cursor先独立审完整R2候选及实际补件/25unit/2worker32样本/备份解析反例，
结论需明确PREDEPLOYMENT_SECURITY_ONLY，不用软件PASS签收整个411；之后仍在同一工单补实样本。

详见r2/independent-review-request.md、r2/candidate.json及ADR051。
无业务UI/API/schema/migration/依赖变化；ERP/Medplum/Knowledge所有权、权限审计/医生确认保持。
