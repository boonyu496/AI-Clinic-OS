# ACI-0332：F01接受凭单保管根可达性返修

状态：DRAFT / IMPLEMENTATION_CANDIDATE / AWAITING_VALIDATION。2026-10-09；实施者codex@host。W02/W24 REL-01/REL-03独立控制后继，基线4c2a3263a1f5ae6efc77d82b8f4c00b7f6aa050e。原0331只读发现VR-033101独立PASS，登记VALIDATED_CANDIDATE，未代签所有者接受。新0332须独立复核与接受，旧AP/VR/tag/registry/selector/custody保留。

## 根因与最小合同

原deploy/verify先核cleanSource(root, source SHA)，后又在同一root读取事后产生的AP/VR，签收原件不在原Git树内。原F01纯文件ENOENT保留，返修以真实POSIX文件/Git、明确合成AP/VR/签名与工件合同回归，未执行真实生产deploy或容器构建。

新增可选documents.source_acceptance_custody（三字段schema_version/root/index_ref）；source_acceptance_ref继续原repo://格式，但在使用外部模式时相对指定保管根解释。清洁源码root、HEAD/SHA/tree/lock与acceptedScope检查不改；deploy和verify复用同一releaseSourcePreflight，所有来源/批准/备份验证在任何部署切换、容器动作或写回执之前完成。

外部模式要求：

1. DEPLOY_APPROVAL可信签名新增绑定source_acceptance_custody_sha256，即index_ref所指清单原字节SHA256。签名绑定同一manifest、实际源SHA/tree和完整范围；缺绑定或只有一个模式字段不能退回旧路径。
2. 保管清单custody-index.json含schema_version=1.0.0、source(commit_sha/tree_sha)、acceptance_ref、files(所有AP/VR/授权/证据相对路径与raw SHA256)、自身canonical integrity_sha256。清单自身不放进files避免自引用。实际文件集必须恰好等于files+index；AP与VR引用图也必须恰好覆盖files，禁止漏原件、额外或未绑定原件。
3. Linux原生保管根在源码外且不互相嵌套。root所有、目录/每个文件都无任何写位（建议目录0555、原件0444）；祖先root所有且不可由group/world替换，允许root所有的sticky /tmp用于受控台架。软链/硬链别名、逃逸、未知类型、可写或非root拥有拒绝。每原件最多8MiB、最多4096文件含index、目录深度受限。Windows不接受此POSIX生产模式。
4. 沿原checkAcceptance保留AP raw/self、VR raw/self、PASS和精确候选、主体分离、所有者身份、完整引用哈希；额外核AP tree与manifest/source Git tree一致。AP不得用外部路径信任任意JSON。分类/注释等既有证据元数据保留。
5. read失败/超时或解析异常返回稳定SOURCE_CUSTODY_UNREADABLE；cause保留在内部，CLI只输出错误码/message，不打印原件或底层诊断。拒绝不会写源码、制作工件或切换部署。

portable index的hash受所有者签名绑定，root绝对位置是本机操作路径；同一原件可移到另一个满足权限/来源隔离的根，不能换字节。不要把这些实现字段加入医生/护士页面。

## 向后兼容与准备

没有custody字段且签名没有custody digest时，保留旧源码相对接受原件路径与原校验；旧manifest仍1.0.0、build/deploy/verify CLI参数不变。新增模式必须由授权签名者生成含清单digest的新批准；普通管理员或Agent不能伪造签字。生产准备由授权操作员保管真实完整原件、复算清单并收紧权限，签名主体再审批同一manifest和index hash；本任务不装配主机根、不创建真实密钥/签名或真实批准。

签收原件从源码目录移到外部，不增加数据库/服务/平台连接、不改变数据所有权，不改既有独立验证和安全制度。这是加法运维文件合同；不是source接受自动升级为部署批准。

## 实施验证与边界

原F01回归先在旧代码看到ENOENT红灯，再在新真实共享来源前置中通过；源Git前后干净且SHA/tree/lock相同。新Linux/root POSIX套件覆盖正例、签名/digest/URI/source/tree/主体/原件/路径/软硬链/权限/可替换祖先/缺失/未知/脏树/读取失败负例。AP/VR/批准/备份和工件都是明确合成合同，文件权限/Git/函数入口是真实执行，不是生产备份/临床/第三方验收。原96门禁保留重跑；严格schema、lint/format、工单/总账/共享保全与exact pin见证据。

CI加法接入39项POSIX/root测试（GitHub临时runner的sudo Node，仅创建/清理本测试/tmp目录），既有CI入口保留；远端CI和保护分支仍NOT_VERIFIED。开发Linux Node v22.14.0仅放C:/Temp，由官方SHA256核验，不加npm或生产依赖，不改WSL全局安装、不启停Clinic服务。

新控制字节尚未被独立接受；最终实际来源门禁应拒绝用旧AP-032901激活新增控制路径/变更。下一非实施者按exact新候选/基线逐路径复核，然后所有者接受，另一个受控控制版本/metadata激活后继才允许选用；不能改变旧registry或移旧tag来造PASS。正式build/deploy仍须批次、真实源/知识规则/配置、恢复、可信操作/供应链与真实运行证据。

无Patient/FHIR/ERP写入、医师确认或权限/租户/审计/临床规则变化，无schema DB迁移、Provider或新服务。B1七阻断、完整W04/W12 PARTIAL及GO_LIVE_WITHHELD保持；不build/push/merge/deploy/SSH，不制造真实资料/许可或最终验收。

## 回滚与后续

保留原控制/metadata接受提交和AP/VR/tag；需要回滚时通过受控后继恢复整套旧控制与对应源/selector，不能在新业务源上盲用旧registry。外部原件及签名批准不能覆盖/删除。旧路径兼容不绕过F01，也不能用gitignore藏AP。原0331只读报告历史保持，后继链接本0332说明，不改写原报告为已修。

本次修复预防点：事后形成的签收证据不应耦合到被接受的源码Git树；源码事实与接受原件各自冻结，并在同一部署前置中做精确绑定，避免循环依赖。
