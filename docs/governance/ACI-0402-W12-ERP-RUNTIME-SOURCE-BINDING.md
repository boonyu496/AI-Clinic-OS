# ACI-0402 W12 ERP运行版本与权限源码绑定

状态：BLOCKED / COLLECTOR_PREPARED_AND_CONTRACT_TESTED。沿399五步合同第一步、400补件source/runtime inclusion与VR040101 Git/runtime image未验证项接续，只有连接阻断观测与准备代码，没有当前ERP版本核证，不称IMPLEMENTED/INTEGRATION-VERIFIED。

## 已签收401 R1

AP040101按owner“ACI-0401复核通过，请签收，继续下一项”接受Cursor VR040101/source932f85b41000d5942aa220801ec499cceba69fc9全31路径，parent/review_base cf4dca0a89d5799f10260fbb61d57155ac6ba220、tree74a26311092742dfe6b7aac0c0baa4a4374cb6db，仅现有管理员原生配置观测。原unverified/范围外激活FAIL逐字保留，包括当时未owner签收的历史句；新AP记录现在签收，不回写旧报告。原401blocked source与400AP原证据不变。

## 本次范围与实际阻断

不是另开402重复空列表。下一核当前ERP后端容器ID、实际镜像ID/RepoDigests与启动状态，三已观测app源码目录的既有Git commit/tree及dirty状态，17个已绑定权限源文件rawhash。已准备字段白名单Docker inspect；不取Config.Env、密钥、数据库、Redis，不导入Frappe，不执行bench/business方法，不改Git配置或刷新index锁，子进程环境只PATH与GIT_OPTIONAL_LOCKS=0。镜像tag可变，ID本身也不证明可写源码层；当前sourcehash、Git工作树与容器前后状态需分别记录。Git元数据缺失、dirty、digest缺失、hash/容器漂移如实保留，不能推导runtime role/mergedhookcache完整性。

实际4次SSH均exit255，在banner交换前超时：既有临床代理路径2次、文档中经营机直连10秒1次及30秒1次。一次限定22端口TCP/banner检查：临床机连接且SSH banner可得；经营机TCP连接成功，但3秒内无SSH banner。能连TCP不代表SSH认证或Docker取证已执行；无法据此确定sshd、服务器负载、网络设备或具体故障原因。未修改网络/服务，不重启主机或容器，不改变安全组。只有最后一次30秒SSH stderr保存原字节，前3次在最小日志中从工具结果重构，未伪称完整原始四次日志。

没有收到runtime-source-private.json，当前image/Git/17源hash仍NOT_VERIFIED；没有ERP登录/GET、重复历史空查询或旧403请求，没有业务/临床/角色权限/配置写。准备脚本7项本地负例/传输契约只证明采集合同，不是远端执行证明；原401已接受60请求200保持原件，没有重跑。

## 安全下一步

先恢复现有经营机SSH服务可达性，再继续同402执行已准备只读采集器，收到原件后核17hash/三app Git/容器与image，不另造工单重复失败/空查询。当前没有授权重启、改网络、安全组、账号、赋权或源配置。SSH恢复需实际主机运维路径；不能因TCP22连通而宣称恢复，也不能把401签收当库存完整许可。

原Inventory实际角色/cache/合并hooks新鲜度、父单company、原子快照、全历史/预留、批次成本、审计事务/回退/具体库存写权及临床/Release继续保留。ERP经营/Medplum临床/Knowledge归属和授权/审计/医师确认不变，UI7/globalstyles/server原字节保持。零业务/API/schema/迁移/依赖/控制脚本变更。未PG/FHIR/临床E2E/build/remoteCI/push/merge/deploy或自行独立验收，GO_LIVE_WITHHELD。

## R1续做：当前运行容器与17个权限源实际核证

当前状态：AWAITING_VALIDATION，输出DRAFT（采集已执行，等待独立复核与owner最终签收）。上文BLOCKED及fa9c740af9fd99e3b3eeb233d3a3151d5f965477/37路径是原历史前置，原件、失败日志和401AP/VR保留。owner明确“继续完成ACI-0402”，沿原只读范围，不扩展为SSH配置或服务维修。

本轮直连SSH返回exit255/Connection closed；随后已有临床代理路径成功认证并执行真实白名单Docker/源码读取，无需改网络/服务。成功不证明直连恢复，不推断前次超时的根因，没有重启、改防火墙/安全组或赋权。经营容器处于running，前后container ID/image ID/启动时刻/restart count/配置引用等一致；随后版本取证仍与同一container/image/启动状态相符。只是在这些读时点一致，非原子快照。

当前Docker报告image ID sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54及一个RepoDigest；这是daemon提供的元数据，不是独立registry校验或整个可写层一致性证明。17个前次400/401绑定的权限源码文件，在当前容器中逐raw hash匹配17/17，前后读取一致；证明这些所选文件当前对应，不代表完整source tree、Python已加载代码/cache或其他未选文件。

三app目录均没有Git元数据，不能导出当前HEAD/tree/dirty。源码静态声明和bench apps catalog一致：frappe16.31.0、erpnext16.32.0、healthcare16.5.1，并与401原生app版本观察相同。image OCI revision标记60ee5e637adfff40fa403b32b14ad47c7767727c；bench catalog给erpnext81a6f97566b83609c3917404a560b673050e907d/v16.32.0及healthcarefe0af92825f3ad303dae4c6e241aa876ffd70841/v16.5.1，frappe commit/branch为空。都仅版本/提交声明，没有Git原件与完整构建provenance，不能升级为三app exact Git或clean tree已验证。

补充版本读取首两次因嵌套抽取脚本引号语法错误失败，只保留最后失败回执/实际脚本；首份临时未冻结回执被覆盖，不称全尝试均成功或全原始日志齐全。改为AST只读静态版本后重新实际读取成功；最终脚本与native回执hash绑定，嵌套程序compile回归通过。没有导入/执行Frappe初始化或业务规则，没有Env/秘密/DB/Redis访问或新ERP HTTP请求。

新增13项证据拒绝/漂移/版本声明及嵌套compile契约，与原准备采集器7项共20本地测试；mock仅证明采集/分类合同，实际Docker/17source/版本元数据原件另列。strict6/self/raw/治理25需求/完整source范围、原401AP全31/旧396FAIL及UI7原字节见R1 verification。独立复核应接受或拒绝这一当前运行所选文件与版本声明观测，不因Git元数据缺失隐式改范围，也不声称完整Git/cache或库存许可。

原Inventory实际role/cache/合并hookcache新鲜度、父单company、原子快照、全历史/预留、批次成本、审计事务/回退/具体库存写权与临床/Release仍待后继补齐。零业务/UI/API/schema/迁移/依赖/控制脚本变更，无库存/权限/配置写或发布；不重跑旧18/106/UI截图/PGFHIR/临床E2E/build/push/merge/deploy，不自行最终独立复核。GO_LIVE_WITHHELD。
