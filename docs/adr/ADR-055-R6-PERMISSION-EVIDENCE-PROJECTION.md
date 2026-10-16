# ADR-055：同一归档的权限证据离线投影（R6-R2）

状态：**DRAFT / ACI-0411 R6-R2，待独立复核**。本记录是 [ADR-054](ADR-054-R6-NON-SNAPSHOT-OBJECTS.md) 的后继；ADR-054、已审源 `7fd09d24`、VR-041104/105/106 与 run `aci0411_r5_4fdcb27622135510394b25dc` 原件保留，不追认、不覆盖。已拒候选 `f0dc35ad`、`9c48125a` 及 VR-041107/108 同样保留。

## 上下文

ACI-0400 第 2、3 项（DocPerm/Custom DocPerm/DocShare 与 Permission Query 脚本）不在 R6 的 13 张合同表内，此前无证据。owner 2026-10-15T23:31 授权：用已保留的同一不可变归档离线读取这些表，不新 run、不连库。

## 决定（含 R6-R2-R1、R6-R2-R2、R6-R2-R3 返修）

- `project_archive` 增加可选 `collect_tables`；不传时返回值与已审版本逐字段相同（既有回归保持）。收集时同时返回各表的列清单，供缺列检测。
- 合同 doctype 固定为原权限合同（raw SHA-256 `3dd3c58d17c3dbd50d4ac713ef6285bae6a6221b2da24c9667c0515d0d06d52b`）的 exact `target_doctypes`：Item、Stock Ledger Entry、Bin、Stock Reservation Entry、Sales Order、Purchase Order、Material Request、Company、Warehouse、Server Script。调用方必须传入合同绑定 `{contract_raw_sha256, target_doctypes}`；哈希不符、缺项、多项、替换、重复、非文本或多余键均失败关闭（`PERMISSION_CONTRACT_BINDING_MISMATCH`），输出携带 `contract_binding`。R6-R2-R1 从快照表 `TABLES` 推导的十项（混入 User、Has Role、User Permission、DefaultValue，漏 Bin、Company、Warehouse、Server Script）作废：快照表是备份消费范围，不是权限核证合同。
- 字段严格校验：四张证据表的必需列必须齐全，缺列失败关闭；布尔列（如 `disabled`）必须为 `'0'` 或 `'1'`，NULL 或非法值失败关闭。逐行语义校验参与判定的值：`script_type` 必须是 Frappe Server Script 的五个选项之一（DocType Event、Scheduler Event、Permission Query、API、Workflow Task），NULL、空或未知值失败关闭（`UNKNOWN_SERVER_SCRIPT_TYPE`）；启用的 Permission Query 的 `reference_doctype` 与每条 DocShare 的 `share_doctype` 必须是无首尾空白的非空文本，否则失败关闭（`NULL_OR_BLANK_DOCTYPE_REFERENCE`）。API、Scheduler Event、Workflow Task 等不参与 doctype 判定的类型不要求 `reference_doctype`；已禁用的 Permission Query 不适用，其 `reference_doctype` 不参与判定。不把无法判定当作“零条适用”。
- `permission_query_scripts_enabled_total` 只计启用的 Permission Query 脚本（R6-R2-R1 误计全部启用 Server Script，已更正）；`permission_query_scripts_for_contract_doctypes` 是其中目标属于合同 doctype 的子集。
- 新 `permission_projection.py` 输出行数与按固定字段的承诺哈希，以及合同 doctype 范围内的计数：启用的 Permission Query 脚本总数与命中数、DocShare 总数与命中数、范围用户的 User Permission 数量。
- 输出明确 `absence_scope=CONTRACT_DOCTYPES_ONLY_NOT_GLOBAL`：计数为零只说明这些 doctype 上没有，不证明全局不存在。不返回角色名、分享对象或脚本正文。
- 不改导出参数、审批、协议、启动器、process guard 或 R2 冻结源。

## 表结构稳定的旁证（同轮、只读、非证明）

同一授权下，对 MariaDB 数据目录做了只读元数据扫描：1926 个文件、997 个 `.frm`，在 dump 窗口（2026-10-15T14:54:35.238Z 至 14:54:37.691Z，含 1 秒余量）内及之后 mtime/ctime 变化均为 0；`ddl_recovery.log` 未在窗口内更新。审计时钟与主机文件系统时钟以 `guard.json` 的 mtime 对齐到同一秒。

**这只是事后文件时间戳旁证，不能补齐“无并发 DDL”条件**：它不是数据库元数据锁证明，不能排除不落盘或已回滚的 DDL，也不能回溯到 R4/409 时点。因此 `proof_boundary` 的 `concurrent_ddl_absence_proven`、`schema_stability_proven` 保持 `false`，该前提仍 NOT_SATISFIED；要满足它须另有锁窗口或 DDL 冻结的主动证据，本旁证不替代。

## 备选

新 run 重导：owner 明确要求不新 run，且归档已含这些表，拒绝。直连数据库查询：违反工单禁令，拒绝。

## 数据归属、安全与临床影响

ERP 仍为经营真相源；投影只在主机临时目录读归档，读后删除，不写审计、不连库、不导出业务行。临床、租户、权限规则与审计不变量不变。

## 成本、迁移与回退

无迁移、依赖、服务或部署变化。弃用本后继即退回 ADR-054，不涉及数据回滚。

## 证据

R6-R2-R2 WSL 合成测试：权限投影 14 项（原合同 set equality 与十项逐一命中、域外目标、合同绑定漂移、未知/空适用性值、Permission Query 总数只计启用的 Permission Query、缺列与非法 `disabled`）通过，既有 19+8 项保持通过（root 下 41 项 0 skip）。

R6-R2-R1 主机只读干跑用的是错误的十项范围，其“DocShare 2 行均命中合同 doctype”等适用性结论作废，不得沿用；四表行数与承诺哈希不依赖范围，仅作对照。原合同范围下的同一归档适用性回执尚未重出，须在 owner 授权的只读重投影后另行记录。干跑不是作业成功。详见 `.agents/work-items/evidence/ACI-0411/r6-r2/`。

## R6-R2-R3：VR-041109 F05 后继

仅补齐 ACI-0400 已绑定原生 schema 的第五类型 Workflow Task（server_script.json raw SHA-256 3379a8fe6b56636a3542714ad4f7617cf54fd1d7d1ddcfd825071507c903e718）。它是合法非 Permission Query，启用或禁用均不增加 PQ total/applicable，也不要求 reference_doctype。NULL/空/未知类型与非法 disabled 仍失败关闭。新增完整五项集合比较、Workflow Task 启用/禁用、混合计数与非法 disabled 回归；本地合成检查只作为实施者自测，原 VR-041109/父候选 8f3e30cf 保留，后继须交其他 AI 独立复核。

本次不重投影真实归档，不运行 native job，不改原合同、旧回执或 DDL 证明边界。原合同同归档适用性回执仍 NOT_RUN，400 五项 NOT_SATISFIED、历史 BLOCKED、GO_LIVE_WITHHELD。

## R6-R3：原身份的归档读规则配置依据

VR-041111 已独立复算原合同同归档四表观察；本次 owner 确认复核通过并要求继续。已证的归档截面观察通过新差距后继记入，原报告和差距原件保留，400 第 2/3 项仍为部分证据，不升级为已满足。

下一软件切片 `configured_read_basis.py` 仅统计同归档原身份的配置候选：绑定原合同十项目标和原 scope 的 canonical SHA-256，校验 User、Has Role、DocPerm、Custom DocPerm 的列和值，按原生来源中普通用户的显式角色与固定自动角色得到归档候选角色集，分别统计两张权限表的 level 0 角色匹配、read 行及 if_owner 行。不返回角色名、用户身份或原始权限行。

两张权限表分别展示，绝不相加代替原生 Custom DocPerm 的替换语义；本切片也不选择实际加载的 metadata。原生语义来源仍是 ACI-0400 已绑定的 permissions.py（raw 473ff424611e2056df3cf88bf0adbd023b5cf820857d97538c0f717cd6597ae0）与 model/meta.py（raw 08d79824ae6a6fef9ce9e67c5abbbc2e5bd37b85bf11b06c6b1b4f2cf0a72445），仅记录来源 hash，不复制 vendor 源码或实现第二套业务权限算法。

输出始终为 `ARCHIVE_CONFIGURED_READ_RULE_CANDIDATES_ONLY`，`authorization_decision=NOT_PERFORMED`；有效角色、profile 完整性、实际 ownership、User Permission 原生展开、controller/hooks/cache、当前库新鲜度均未证明。正数不是授权，零不是拒绝，空表不是完整读权限结论。已有 DDL/schema/history 等 false 标志原样保留。

这是同一 ACI-0411 第 2 项证据的准备软件；不改已有消费者、R2、启动器、服务或业务 API，无新依赖、迁移或部署。本轮只做本地合成测试并冻结候选，须其他 AI 独立安全复核后再决定新消费者的主机只读执行，不借前次已耗用的归档投影许可直接运行新代码。


## R6-R6：保留原生接口实际序列化的权限行

VR-041116 仅核证既有两批原生响应的六字段相等。旧采集器未保留的字段无法离线补回；本后继在同一 ACI-0411 实现下一次受控读取可使用的消费模块，不继续把六字段相等扩大为完整权限证明。原版本与证据保留，新模块须独立安全复核，真实执行尚未授权或发生。

`native_permission_metadata.py` 复用原合同十目标绑定，以已授权 reader 接口调用前后两个既有 Administrator 身份 GET，以及每目标 `frappe.desk.form.load.getdoctype`、`frappe.core.page.permission_manager.permission_manager.get_permissions` 各一次，共22次固定路径读取。不登录、不查找凭据、不接受任意URL/方法或域外目标。reader 负责原生鉴权、Host/TLS、超时、重定向限制和传输层大小约束；本模块校验返回结构与消费大小，不把调用者传入的 scope/hash 当成授权证明。

未来实际执行前，调用方仍须按新 exact source 的执行范围绑定原合同 raw、原scope、原三Item与单位、运行源/服务代际及已有身份；用既有受控 native configuration 前后核对用户/物品范围。该执行封装不在本软件中假装完成。本轮没有新的运行或部署许可，不沿用已耗用的 native run，也不读取旧密钥或session。普通原生GET可能触发框架用户设置、cache或审计行为，不能声称新调用全局零DB变动。

私有返回值保留两种来源实际序列化的权限行全部字段、原顺序、重复行和NULL，并记录完整响应体承诺；关联DocType字典允许合法空格名称。只对权限行顶层字段名、最低字段形状、可选parent、JSON深度/数量/字节约束校验，不转默认值、不合并两表、不做native选择算法。缺失permissions/message、错误target/parent/身份、非200、非法值或越界均失败，不能输出“零条”。已观测空数组仍记0，不代表权限拒绝或全局缺席。

常规日志只可使用 summary；private_evidence 含角色和原始权限行，未来执行必须存入单独受控私有回执，不能公开提交或打印。摘要仅行数、字段名和承诺，不含主体、角色或权限行原值。scope输入副本在调用前固定；没有业务API、数据库连接、依赖或服务变化，经营归属和原生权限/审计边界保持。

该软件仅解决“采集器丢弃已返回字段”的缺口；没有证明数据库未序列化列齐全、native Custom DocPerm替换执行、原主体实际读权、owner/UP展开、cacheDB新鲜度/ABA、旧409、DDL/schema、归档同窗或历史读取。全部相关放行标志保持false，authorization_decision=NOT_PERFORMED。新测试均用合成reader，不是ERP集成。

原生来源只作接口/边界依据，不复制vendor实现：ACI-0400 load.py raw 4e69f92b1249e7e8fc7dbc001fe1eb03e1b3ccdd5a9cd7eea461d59ce5524b6e；ACI-0409 permission_manager.py raw 7e51a9b7868c770f35434e4979868f5dc02ff473f79aa19be3aaa15e3cc7f0d8；meta.py raw 08d79824ae6a6fef9ce9e67c5abbbc2e5bd37b85bf11b06c6b1b4f2cf0a72445。保留normal flags/cache及替换分支限制，不以源码存在替代真实执行证明。


## R6-R7：新采集器的一次性执行封装

VR-041117 只通过R6-R6消费软件，没有批准真实执行。本后继补齐reader传输、原始输入与原三Item/User前后范围、原生源码/进程代际、一次性尝试和私有回执约束；不改已审消费模块、native configuration或业务服务。实际collector调用仍NOT_RUN。

`permission_native_reader.py`仅连同一既有ERP容器的127.0.0.1:8000，以固定Host erp.internal和明确提供的既有短时Administrator session读取；不登录、不扫描凭据、不接受URL/POST或重定向。无外部明文传输路径，loopback段本身不声称TLS。allowlist仅原合同两权限接口、身份、installed-app顺序、原User与原三Item、原用户完整User Permission的count/list。UP原始配置为空，若变非空直接停止，不扩大读取/原生展开范围。每响应2MiB、全程32MiB、至多64请求；正常固定链54请求。

`permission_execution.py`只允许既有UID1000。三份输入raw绑定ACI0397原items、R4无key的capture与原配置窗口；其摘要和scope从既有独立复核链派生，不接受替换user/items。前后分别调用已审native_configuration窗口，原用户/三Item版本、角色/profile、空UP和apps顺序必须仍等于冻结原配置。原19份native source与三Gunicorn进程身份/命令承诺在读取前后匹配预采context；本身不读取DB/Redis或调用hook/cache resolver。

manifest绑定source文件、scope、原软件review、代际、nonce、唯一private parent和截止时间；外部owner决定另绑定新封装review与整个manifest摘要，不允许把软件PASS当执行许可。独立父进程在120秒截止后只终止本次新建取证子进程，最多2秒TERM及1秒KILL等待，不接触ERP worker。既有socket超时不能替代该父进程watchdog，慢速头/响应体也受父进程截止约束。模块仅对自己的新私有目录作O_EXCL一次性claim；无全局业务锁。失败/超时/过期/漂移均不自动重试或更换身份。

私有parent必须UID1000/0700/绝对无symlink，新attempt目录0700，started/failed/receipt/summary及父guard记录0600、O_EXCL/O_NOFOLLOW、fsync与receipt读回。receipt最多8MiB。开始记录失败时不发HTTP，完成记录失败不能返回成功。失败保留状态/请求状态数，不含错误正文、Cookie或token。session原件不写入回执，也不删除调用方原件；未来operator只能提供审定临时副本并按owner批准的生命周期收回本次副本。

容器receipt成功仅标记CONTAINER_COMPLETE_AWAITING_EXTERNAL_HOST_WITNESS_AND_INDEPENDENT_REVIEW。已授权operator仍须在固定经营机/固定backend上核10服务ID/image/start/restart/health前后同批准context，记录外部dispatch及本容器receipt摘要；本模块明确host_services_verified_by_this_module=false。预采的相等仅是两个观察点相同，不证明间隙无变或ABA。执行包中的该外部步骤沿用已审service_state只读入口，不要求部署、root切换、重启、赋权或数据库读取。

本次只做现有服务/原生source/proc只读预采和软件测试，无ERPHTTP。预采调用已审service_state，其内部加载Docker inspect元数据再投影；不提取/使用/持久化Env或credential值，不把这一事实写成字节级未触及Docker内部Env。当前状态不能替代实际执行时的前后核对。

新增UID1000测试使用合成HTTP边界和真实POSIX私有文件/父子进程，原73项在root环境单独回归，不换root执行新envelope。没有新依赖声明、API、数据库、迁移、provider、服务或临床/经营动作。输出保持原消费模块的全部false证明标志；native选择/Custom替换、当前授权、owner/UP、cacheDBfreshness/ABA、旧409、DDL/schema/全历史仍未证。

## R6-R8：委托选择既有会话的单次私有副本（待独立复核）

owner在VR-041118后授权实施者代办最佳会话方案。本后继仅解决operator未指定session文件的问题，不改R6-R7九份运行源码、十目标、原三输入、User/Item配置窗口、UID1000、请求预算、watchdog或证据等级。原proposal、空截止模板和未执行状态均保留，不把VR-041118改写为新范围的执行许可。

已知原件只取此前R4实际认证脚本明确写入的 `/var/lib/clinic-os/aci0411/r4-deployment-a964340d/existing-admin-session.json`，不搜索其他session或密码，不自动登录、续期、重置密码或注销服务器session。原件当前是否存在、是否有效、服务端到期时间均未核实；后续如缺失、格式错误、首次身份GET不是Administrator或收到拒绝，按原单次约束停止，无备用身份或重试。本后继明确改变原proposal的“不得复用旧session”前置条件，必须由其他AI审本新增范围，并由owner接受该确切后继后才落地新delegation与执行manifest；本次不落地APPROVED记录。

新增selected_session.py只由原host operator读取上述固定root/0600/单链接/无symlink原件，再经既有SSH及docker exec私有stdin交给现有容器UID1000。值不进argv、普通日志或仓库。UID1000在原manifest唯一parent下创建selected-session/0700和新文件0600，started及复制读回成功后调用原execute_guarded。准备和采集各自O_EXCL，任一失败保留claim；同批准不能换parent或重复准备。

finally只删除本次创建且inode、owner、单链接和字节仍匹配的私有副本，不删除或撤销调用方原件。清理失败或完成审计失败不得返回成功，保留失败回执和人工清理路径。正常仍54 GET，无新增ERP认证请求；不以删除副本证明服务器session过期或撤销。新delegation绑定整个manifest、VR-041118 raw、新独立review raw、本helper raw和唯一原件路径。

未选用密码登录路线：上游[Frappe v16认证源码](https://raw.githubusercontent.com/frappe/frappe/version-16/frappe/auth.py)显示login可能清理用户cache，且配置可使登录清除其他session。因此不能把常规登录泛称无副作用。该上游分支只是风险参考，不是当前安装源码证明；本机拟核对认证源码的SSH连接超时并已停止。未选用草案与初轮17项合成检查摘要保留在r6-r8/password-login-not-selected，不纳入候选或执行路径。

15项实际Linux UID1000私有文件/fork与模拟ERP测试，以及6项实际root/合成原件选择测试分别执行。它们验证复制/清理/拒绝/审计/单次约束，不证明当前真实session有效或真实ERP取证成功。无新依赖、迁移、API、平台连接、业务规则或临床/库存/财务动作；host外部witness和其他AI独立复核仍必需，五项要求、历史与GO_LIVE门禁保持。

## R6-R9：原生会话取得方案返修（DRAFT，未实施认证执行器）

R6-R8实际前置已确认固定原件在R4收尾清理，原批准和失败保留。owner要求修正会话取得方案。本后继不修改已接受会话副本软件，不复用停止的nonce/路径/窗口；选择独占Administrator认证窗口内的单次原生登录、原UID1000采集和仅本次SID的POST登出。详细门禁、安装源码承诺、未知策略与生命周期、timeout-after-success、CSRF及清理未确认规则见[会话取得修正方案](../governance/ACI-0411-R6-R9-SESSION-ACQUISITION.md)。

本轮实际只读取得六份当前安装源码及声明凭据文件root/0600元数据，未读凭据内容，无ERPHTTP。安装版logout只允许POST，Guest身份接口受whitelist拒绝；密码登录确会清用户cache，条件满足时可清其他同账号session，且服务端TTL未核值。因此禁止把普通登录说成零副作用或短期TTL。独占窗口未确认时不登录；不临时改策略、关闭MFA、重新创建旧session文件或扫描备用凭据。

该文档仅为DRAFT方案，认证执行器NOT_IMPLEMENTED，没有新的APPROVED/nonce/deadline。方案、实施和独立复核都不替代新的确切登录执行批准；旧PASS/旧批准不能扩大到新的POST或原生副作用。400五项、历史与GO_LIVE门禁不变。

## R6-R10：按VR-041120审定方案实施认证执行器（软件候选，真实认证未运行）

本后继依据owner接受VR-041120后继续的指令，新增native_authentication.py与authenticated_observation.py及两组测试。R6-R9的NOT_IMPLEMENTED是当时方案阶段快照；本候选实施并自测，不代表独立软件验收或登录许可。原九份运行源码、原停止执行/批准、旧PASS及原件清理记录不改。

新的外层manifest绑定VR120 raw、未来软件review、原VR118/117、冻结九源、两新源、R6-R9六份安装源码hash、原十服务context承诺、原scope与三个输入、nested collector与唯一parent。owner批准另绑定整个manifest与软件review，须逐项为JSON true明确确认独占Admin窗口、没有必须保留的共享会话、原生cache/session/hooks/审计副作用及未知TTL/清理风险。旧停止的nonce和parent/子目录拒绝；新截止必须是该次新决定epoch+1800，不能延长。没有当前APPROVED或确认窗口。

host仅在authorized_password通过新门禁后选择既有声明字段；真实UID1000消费者只接受私有stdin密码，不接受session输入。开始O_EXCL/私有审计成功后才登录；原生HTTP只允许login POST、identity GET、logout POST、verify GET。每个认证调用以专用进程POSIX SIGALRM总截止最多12秒，保留既有alarm而拒绝嵌套；不只依赖socket timeout。原collector保留父进程120秒watchdog。正常58请求/最大68；认证body限16KiB，header总大小在stdlib解析后检查16KiB，不声称传输层在读取header前就截断。原32MiB观察预算保持。

SID必须来自本次无Cookie登录的唯一合法Set-Cookie，重复/缺失/Guest不猜。拿到后在解析body/状态前保留内存归属并立即私有写入/读回，以便body失败或超时仍能定向清理。200挑战/302/身份错误不运行采集器；SID未知而请求可能到达服务器时记录SESSION_CREATION_OUTCOME_UNKNOWN，不扫描或重试。所有认证响应正文、Cookie、口令、CSRF和原异常文本都不进入日志/结果。实例在取证前后重核代际/源码，外部host服务witness仍不可省略，容器状态不自称验证host。

已知SID的finally使用独立24秒清理尾段，仅POST当前SID、不指定user/force，不造Origin或绕过CSRF。核验须为403/PermissionError且原SID已被框架回退到Guest cookie，拒绝200/Guest、500、其他错误、仍有原SID或矛盾的Administrator身份；这是安装源码推导并由mock验证的保守合同，真实HTTP未证。只有核验完成才删除匹配inode/owner/nlink/字节的本次私有副本。未确认或私有审计失败不返回成功，保留本次凭据供另行批准的定向收尾；不能把删除文件当服务端TTL。SIGKILL/主机故障可阻止finally，缺失完成记录同样属于未确认，不能保证自动清理。

Linux UID1000新35项真实私有文件/fork/信号与mock HTTP、root新11项临时合成凭据选择测试分别PASS/0skip；正常用例贯通原54 GET及四次认证。原始initial/final/final2日志保留。真实口令、策略/共享session、动态hook、MFA、CSRF、TTL和真实登出仍未核；没有SSH、真实认证/ERPHTTP/DBRedis。无API/迁移/新依赖或业务规则改动。实施者不自终验，下一步由其他AI审完整后继差异；owner另批具体proposal与独占窗口后才执行，所有400/历史/GO_LIVE门禁不变。

## R6-R11：复用既有实现，修正实际包闭包与运维异常收尾（软件候选）

2026-10-16 owner要求执行下一步，并先搜索已有成果以免重复。先核主库refs、E盘后继链、相关旧worktree、保留草案/测试/复核：完整R6合同 `r6/job_contract.py`（raw ff8318397dd68e2d8629b84f63a2292321989d8170ba7f9feeb8ef385c84b856）及认证/采集器都已存在；原r1运维草案及合成测试同样可复用。本后继不重写合同、解析器、认证器或业务模块。

此前固定11文件包选了R5合同，而R6投影需要R6符号；完整仓库又可能解析到同名R5投影，导致仓库内测试和精简包不一致。新后继保持11文件规模，把合同文件改为既有R6版本；相关模块明确使用 `r6.job_contract`、`r6.archive_projection` 和 `r2.snapshot_evidence` 的限定导入，入口显式建立自身路径，不依赖PWD、R5前置路径或同名模块缓存。合同/快照标志、租户及原输入、GET范围、预算、审计、UID1000和确认门禁语义保持；旧R5/R6模块及旧版本字节不改。新collector源和认证外层绑定须分开冻结为新的精确后继，不能借旧VR或旧包hash放行。

运维适配器从上一轮first-party r1草案复用，作为可调用且导入不执行的 `operator_host.py` 进入新候选；没有新服务、连接配置、常驻进程或自动执行CLI。固定backend、临时路径形式、11文件/5私有文件集合及原见证helper hash，拒绝两个已停止observation。仍需实际新owner门禁和已审认证器才能读声明口令。原始诊断只进私有文件，公开记录仅exit/hash/count；异常时冻结原失败phase，认证派发超时先记录UNKNOWN再写诊断，完成/审计失败不得升级成功，未知结果不因finally覆盖或日志失败丢失。Docker客户端退出/超时不能证明容器执行已结束。没有重试、扫描session、改TTL/CSRF或赋权。

验证以实际精简包冷启动、模块file/hash来源、预载旧模块的反例及完整异常→finally→回执为主，复用既有Linux UID1000和相关投影/凭据回归。无真实原始输入、口令、ERP、DB/Redis或云操作。普通缓存和日志落D；仅POSIX权限/UID/fork测试在既有Ubuntu原生临时目录执行（其WSL磁盘已在E），不能用DrvFS chmod结果冒充Linux权限。原始失败run/控制/模板/回执保持，旧执行批准不复用。本候选不证明ERP认证、权限完整性、400五项、历史或整体411完成；GO_LIVE_WITHHELD。

无数据归属、业务API、迁移、依赖、权限政策或临床确认改变。回退是弃用新候选，继续保留旧不可变软件和证据；当前没有任何运行服务变更需要回退。
R6-R11执行控制还须将新独立软件review同时绑定collector、envelope和outer approval，拒绝历史VR-041117/118/120/121 raw被重绑成新源码批准；PLAN_REVIEW只保留历史方案沿袭。认证器和host适配器均拒绝已经消耗的两个observation/parent。新真实review尚未产生时只能保留null/PENDING的新控制草案，不能用合成测试review值物化执行批准。