# ACI-0354 受控激活与完整本地构建工件验证

状态：DRAFT / READY_FOR_IMPLEMENTATION。实施者codex@host，2026-10-10。映射V1 W02/W24 REL-01/REL-03 B0；一次集中完成本地受控激活、全工作区验证/构建、实际产物及迁移绑定与离线恢复验证，不重复前驱完整盘点。

AP035301按直接所有者授权接受 `12b9ba37b1b71f7b415f1672a2809f66ad9d0c48` / VR035301：Parent c6cca468f3214709275fbfb4ecb4d97bfecc4258、review_base c4488b8f948f86b5f48bb6fbf591d65c705d612a、tree b70021e94ace6aa7decdc3f84905ff91e4acdd19；523路径raw/self/Git核对，独立122与原实施161合同/12拒绝分列。旧接受冻结与原件不改。

隔离selector.activation_acceptance_ref仅绑定本registry自己的AP035301，注册表原字节、35接受43必交876业务163控制、214原件35审核工单234来源边保持。prior-active-selector.json保存激活前原件，共享selector不改。新后继0354仍需自己的独立复核和owner接受，不能借AP035301接受后继；本地source gate解锁不授权部署。

验证矩阵：实际acceptedScope及release source gate PASS43/876；13真实AP/VR/Git拒绝和既有六套Linux/root161合成合同；fresh clean exact本地克隆、frozen-offline依赖安装和原完整corepack pnpm verify（含build，不改源码/断言/timeout/依赖）；实际web/integration编译文件和73 migration原件逐hash绑定source/tree及既有接受来源；本地编译zip、完整源码及接受原件bundle独立无alternates恢复/fsck/全部hash和损坏/篡改拒绝。具体结果完成后写入implementation-tests和tests，不先宣称通过。

本地编译索引使用LOCAL_COMPILED_ARTIFACT语义，分别列出build_source（新本地exact候选，独立接受待定）与accepted_behavior_source（已接受12b9，业务/控制字节等价证明）；AP035301不冒充签收新构建SHA。不会伪造生产镜像ID、工件签名、正式发布manifest、配置知识规则实际版本、生产DB恢复或运行回读。73迁移仅原件绑定，不执行迁移。

Medplum临床事实、ERP运营事实、知识所有权、医师确认/tenant/权限/审计保持。无业务/控制/schema/API/migration/依赖变更、无remote写入/CI触发/merge/push/deploy/SSH/Provider/Patient/生产DB/Clinic服务操作。W04/W12正式来源许可、W11实体设备/真实ASR/auth/runtime及W06/W08/W09等依赖不跳过；GO_LIVE_WITHHELD，GitHub Pro OPTIONAL_NOT_A_GATE。

后继自身独立复核及owner接受之后，按真实外部条件推进已登记的软件/发布任务，不继续生成重复inventory。回退为暂停本新本地候选使用，保留prior-selector及新旧原件与故障日志；不移旧tag、不删用户文件、不改DB。

## 完成结果与证据边界

本地activation/source release gate实际PASS43/876，13真实拒绝和Linux/root161合同通过。fresh clean/no-alternates checkpoint `5c71110d8aaf75b65c674a327eedeb0b3930cf37` 原完整verify首次Integration两项5000ms超时FAIL保留；原两个文件44项单独PASS无参数覆盖，安静同exact源/依赖/配置重新执行完整原命令PASS，2328通过/94跳过、含typecheck/完整build。首次超时的根因未证实，本轮没有改断言、timeout、worker设置或源码；环境敏感测试稳定性仍需独立复核关注，不写成已修复程序bug。94项依现有配置跳过；真实数据库/平台边界仍未验证。

实际编译web 10、integration 1054文件及73迁移共1137文件逐hash绑定；本地编译包实际恢复/全部字节回读、损坏zip拒绝、重算hash的错source与漏迁移索引仍因原始index绑定拒绝、实际JS篡改检测通过。完整source bundle带36freeze refs，无alternates/fsck/234来源214原件35工单回放；AP035301对新build SHA明确ACCEPTANCE_BINDING拒绝，active local source scope仅证明43项纳入，不代签新source。

本0354 IMPLEMENTED / LOCAL_FULL_VERIFY_BUILD_ARTIFACT_RESTORE_TESTED，待不同AI以12b9为review_base fresh exact累计复核及自身owner签收。已接受12b9行为与新构建source876业务/163控制逐字节等价；新build checkpoint和最终治理候选不同，后续正式发布仍须从其最终批准的clean exact integrated source重新绑定实际镜像/工件、配置知识规则、签名/恢复/发布批准及运行回读，不能复用本包作为生产证明。
