# ACI-0343 完整范围激活与干净集成源码整包准备

状态：DRAFT / AWAITING_VALIDATION；实施codex@host。映射最终实施方案V1 W02/W24 REL-01/REL-03/B0，同一交付链集中完成受控激活、整套本地验证、离线恢复和全需求批次就绪材料。不是正式发布或生产批准。

## 原签收及受控激活

AP-034201/freeze接受原0342 `e59dceb54f027e17bba0aaa0a28dd67bc0d2372b`，独立VR-034201/antigravity@host PASS，205路径、原Parent d055345664842de150fcd047797576a2308ff0e1/tree9d2efb96d4b80ec898962cc6c539867e642f8255/raw/self均核验。独立81项合同与原实施161/9拒绝分列。本新版本自身仍待另一AI复核和所有者，不以原AP接受新源码SHA。

仅隔离selector的activation_acceptance_ref从null接入本registry自己真实AP-034201，其余selector字段、原registry/原件根/旧版本/AP/VR/tag不变。完整24真实接受/32义务/875业务及163控制字节保留，1038源码控制输入不改。真实check-release-gate已返回PASS accepted_items=32 evidence=LOCAL_SOURCE_ONLY no_deploy=true。共享selector保持原状态，未在共享脏树构建或激活。

12实际AP/VR/Git拒绝在任务专属clone逐项验证通过：漏接受/必交/业务、registry篡改、原件篡改、错来源AP、未知业务、用旧盘点AP激活、缺自身AP、控制漂移、activation AP原件变化与未提交selector。探针只在命名clinic-aci0343-real-negative-fixture的任务专属副本执行负例，不在共享或源工作树执行，不伪造AP或签名。

## 整套本地验证

干净checkpoint `667a27eef3a045044899a69dcfa990d32c7b7133`/tree `e83259c8e2e08cd74d5f5255fe46f36d1a30561d`执行corepack pnpm verify，exit0：治理/总账/安全扫描与自测、依赖audit、全格式/lint、typecheck、应用测试和本地build完成。应用合计2328 PASS、77 SKIPPED；77是未提供真实DB/第三方等边界配置而未执行的测试，不称真实PostgreSQL/Medplum/ERP/OIDC/ASR或E2E通过。source-lint仍保留38冻结文件/129历史诊断，不删baseline或降低规则。Linux/root/Node24.20.0的既有161合同全PASS/0skip，显式合成签名/工件合同与真实来源探针分开。初次检查因本新handoff缺验证状态/日志章节失败，补齐合同后全套重跑成功，原失败记录保留。

本地build输出hash单列为LOCAL_VERIFICATION_ONLY，不是正式release镜像或上线包；1064份既有local dist已在任务专属目录保存并复算原hash。构建不是从共享脏树产生，最终metadata封存相对checkpoint的业务/控制字节相同；最终候选重新执行来源/治理/格式/lint/精确ledger，不声称full verify执行的SHA等于后续metadata SHA。

## 自包含源码及真实原件恢复

任务材料C:/Temp/clinic-aci0343-offline-materials/source.bundle为30487775字节，SHA256 153fcf0dc543502f38f29ae82cc432b9002a3af0580eba1ee4f9035e61fb6910；仅包含本checkpoint和26冻结ref及其完整Git对象，Linux独立仓库clone/bundle verify/fsck/完整SHA-tree/tag匹配、clean且无alternates或原对象依赖。恢复耗时只是本机源码演练，不是生产RTO/RPO。损坏bundle和变更index在恢复前被hash拒绝。

真实AP-034201及完整4目标AP/VR/MD/所有者授权图以原URI/raw/selfhash保管，native custody目录root所有且只读；index另1份，共5文件。既有sourceAcceptance实际合同能从原e59接受树之外读取它；缺binding/可写目录/用旧index或旧AP批准本新checkpoint均拒绝，缺真实部署签名为SIGNED_DOCUMENT_MISSING。测试用unsigned digest上下文只验证读取合同，从未生成批准/签名或交给deploy。完整registry所有早先原件仍在原342 custody，不以这4份代替它。

封存后另提供本最终Candidate的自包含bundle与独立恢复结果，外部final-check绑定其SHA/tree/hash；本候选内部上述全verify/恢复证据明确绑定checkpoint，不冒充生产DB备份、恢复回执或source owner接受。

## 全范围就绪与剩余门禁

readiness/result.json绑定冻结queue/ledger快照：全30执行卡、8批次、32必交保留，逐项给出实施/发布登记、依赖、责任与缺口；不把旧PARTIAL升级。B0 production_business_deployment=false；完整W04/W12 PARTIAL，W06/W13/W16不越依赖。此轮未刷新remote0337/0338历史证据，也未写远端/触发CI。

剩余8类门禁：本343独立VR与自身所有者source接受；newSHA真实remoteCI/保护与受控集成；W04官方完整原件/许可/临床纳入与真实FHIR回读；W12真实药品原件/许可/知识会签；实际配置/知识/规则版本；真实发布工件/批次/DEPLOY_APPROVAL等签名；生产DB写入停止/backup/restore/rollback；授权现场与API/browser/FHIR/ERP/审计/角色运行验证。责任与最小下一步逐项见readiness/README.md。

下一不同AI按review_base e59完整复核整包Candidate、唯一selector字段、32/875/163、原件/标签/1038字节、12实际拒绝、161合成、2328/77及fullverify真实checkpoint、两份bundle各自SHA和独立恢复、30/8未丢项。PASS交所有者；本整包被接受后，登记具体remote集成/必需CI门禁任务及外部原件/实际运行准备，避免重复拆开本轮已完成的metadata/源码恢复步骤。

Medplum临床/FHIR、ERP运营和知识归属、医师确认/tenant/权限/审计不变。无业务/控制/schema/API/迁移/依赖变化，无正式release build/deploy、远端写入/CI触发/push/merge/PR/SSH/Provider/Patient/生产DB或Clinic服务操作。旧接受版本和共享HEAD/index/业务控制/AP/VR/tag保护；共享ledger历史引用/依赖缺口另记录，未用隔离ledger覆盖。GO_LIVE_WITHHELD。
