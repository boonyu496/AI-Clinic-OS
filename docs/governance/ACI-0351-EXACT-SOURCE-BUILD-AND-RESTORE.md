# ACI-0351 精确已接受源本地构建与离线恢复

状态：DRAFT / LOCAL_BUILD_AND_SOURCE_RESTORE_TESTED / AWAITING_VALIDATION。2026-10-09T22:14:36.729283+08:00，codex@host。映射V1 W02/W24 REL-01/REL-03 B0；不越过业务任务的临床资料前置。

## 签收及构建范围

AP035001依据直接owner“复核通过，请签收，继续执行下一项任务”，接受唯一 `0eec72752d06df103b157b75fe4eabb4ea4f893f`（Parentc604cb29、review_baseb7e8a583、treef0d9a42b、原37路径/独立VR035001自哈希和原件核对）。独立实际13拒绝与122合同，原161为实施证据分列。新freeze保留旧tag；AP035001不接受本0351后继或授权发布。

fresh专属源码副本C:/Temp/clinic-aci0351-build-0eec7275检出精确接受源，原始无env/旧dist，从frozen lock离线装配依赖。原已接受源两次默认完整verify失败原件保持，单独pnpm build通过。新后继仅vitest.config.ts maxWorkers2，fresh exact新checkpoint的原完整pnpm verify退出0，源与tree、原接受源6212份及新源6229份tracked字节及前后clean核对；2328项workspace测试通过、94项涉及未配置环境的测试跳过，不能视作真实PG/Provider/浏览器/实体设备验证。依赖审计原输出4 moderate、0 high/critical（本次阈值high通过），不作零漏洞声明或混入依赖升级。

实际web产物10文件、integration产物1054文件及73迁移SQL逐份hash，lockfile/source/tree与39必交/876业务/31接受/163控制保持绑定。录音隐私修复来源TS与本次编译JS哈希专列，未运行migration或服务。见tests/build-result.json和material-index.json；本地原包C:/Temp/clinic-aci0351-offline-materials分开绑定原接受源与新后继源/树；含source.bundle、successor-source.bundle、local-build.zip、build-index、source-materials及真实外置AP原件，不入Git大型二进制。

## 失败与复验记录

首轮完整pnpm verify保留FAIL，UI357通过/10失败（7文件，5000ms测试或1000ms异步DOM截止）；后端1907通过/94跳过，固定处方安全50通过。最小MedicalPrescriptionPad2测试独跑全绿、367前端测试maxWorkers2全绿，仅诊断，不替代原命令或扩大超时。原接受源默认完整verify重跑仍2个UI失败；不改其冻结源。范围补充scope-amendment沿owner继续下一项的W02/W24授权，将唯一开发测试配置maxWorkers设2；保留pre-amend原工单/请求和所有FAIL。不改断言/timeout/运行代码/依赖或删失败测试，新独立后继fresh clean原完整pnpm verify PASS含build。首次新checkpoint漏自己handoff索引，治理拒绝后只补索引再跑，原失败也保留。并发限制明确取代资源不稳定的默认worker数，新后继需独立复核/own owner AP，不能借AP035001自动接受。见tests/diagnosis及两份原日志，不能只引用后续绿测。

## 离线恢复及拒绝验证

Git bundle封装精确接受源和34 freeze refs，实际独立POSIX路径/var/tmp/clinic-aci0351-offline恢复，HEAD/tree/clean、fsck及全部freeze验证；无alternates或外部object store依赖。真实AP035001及VR/owner授权4原件置于外部root-owned只读保管目录，专用custody-index绑定源/tree/raw，接受后的AP不强塞原候选树。

原门禁实测正例接受当前source AP，6实际拒绝：缺custody绑定、错源、旧AP接受新源、缺部署签名、可写custody和篡改AP原件；另包hash与index自哈希篡改拒绝。unsigned上下文只测试读取合同，未创建部署签名。实际编译zip恢复2201文件全hash匹配，未知路径/目录穿越检查、坏zip与修改JS均被检测；原接受源bundle和AP index共同绑定；新后继bundle独立恢复，原AP接受新源拒绝ACCEPTANCE_BINDING，新test config依旧清单拒绝SCOPE_SOURCE_BYTES，故不能冒称新源已接受。两套web/integration编译产物每一文件hash实际相同（successor_compiled_equals_accepted_source=true），运行源码未变。初次successor bundle仅有branch对象而漏freeze标签advertisements，实际guard在缺tag处拒绝；另建successor-source-with-freeze.bundle带全部34原freeze，旧包/旧index与原FAIL保留，重新离线读入原标签后原guard正确拒绝新未接受配置。见native-build-initial-failure和material-index-initial-missing-successor-tag-refs；未改原tag或弱化断言。恢复harness初始误把registry自身后继错误码用于当前source与固定registry字节不一致；按既有函数465行合同纠正为精确SCOPE_SOURCE_BYTES（仍只接受这一错误码），原错误期望保留，非改生产门禁或放宽断言。没有启动运行实例，不能证明容器镜像/runtime或生产DB恢复/RPO/RTO。

## 保全、未验证及下一步

原registry/selector/custody/AP-VR/tag与39项全部必交不改，共享HEAD/index/源码/控制/旧原件保全，仅隔离新后继dev vitest.config.ts加maxWorkers2；W11实体/真实ASR/runtime、W04/W12 PARTIAL及W06/W13/W16依赖，临床许可/真实配置知识规则/签名/生产恢复/实际镜像/runtime和具体发布授权分别保持。GitHub Pro OPTIONAL_NOT_A_GATE，不阻断开发测试交付发布，旧403/托管保护UNVERIFIED保留。

本地构建包标识LOCAL_COMPILED_BUILD_NOT_FORMAL_RELEASE，缺实际镜像、生产非秘密配置版本与部署签名；不冒充现有正式release schema的可部署manifest。仅治理证据与本地编译验证，运行代码/控制/schema/API/migration/依赖0变更，仅后继dev测试配置1文件变更；Medplum/ERP/知识/医师确认/tenant/权限/审计保持。无remote Git操作/CI触发/merge/push/deploy/SSH/Provider/Patient/生产DB/Clinic操作；依赖审计访问包注册库不是Clinic访问。

下一不同AI以接受0eec为review_base fresh exact累计复核AP035001/原37与本构建/恢复证据、实际package hash和源AP外置绑定，保留初次FAIL/默认并发风险与94skip，PASS交owner接受本0351。随后按真实前置继续W02/W24具体受控准备或已授权软件切片，不推导线上操作。回退暂停本候选/材料使用并保留失败/包/源与旧接受原件；未改DB，无DB回退动作。GO_LIVE_WITHHELD，B0/B1 RELEASE_PENDING。
