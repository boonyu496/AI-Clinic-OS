# ACI-0331 发布就绪与正式构建输入只读核对

状态：DRAFT / READ_ONLY_AUDIT_COMPLETE / AWAITING_VALIDATION。W02/W24 REL-01/REL-03前置子项；原0330/exact c4a6ca637b289a5c5de1346a31783ff20f56bdb3已按直接所有者授权登记AP-033001与freeze。原0330 metadata与0329控制分别接受，不等于正式构建或生产批准。本候选只读核对，待其他AI独立复核。

## 当前可证明的范围

独立VR-033001重跑70合同PASS/0skip；上一实施96 PASS与独立70分开保留。新核对使用冻结源内执行队列及总账（30需求、8批次），并核真实AP-033001/VR/raw/self与当前scope20必交项/873业务路径。两次输出raw SHA256一致：ac508bfabc365a913f2960f746d99efb69ae5d548473df0596a3d2cff72a9c9f。B0的3项软件接受登记齐备，但计划production_business_deployment=false；远端CI/合入状态未核验，不称B0已在CI或主机正式发布。

## B1阻断（3项登记软件接受、7项不满足完整接受）

| 任务                   | 冻结源状态              | 必须补齐                                                                    |
| ---------------------- | ----------------------- | --------------------------------------------------------------------------- |
| W04 诊断目录/回读      | TESTED，完整W04 PARTIAL | 有权提供方官方现行全量原件、许可/诊所适用及医师纳入；实际FHIR Condition回读 |
| W06 处方原操作恢复     | NOT_STARTED             | W04/W05满足后登记最小原键保存/丢应答恢复修复和安全/审计/FHIR验证            |
| W08 接诊/药品选择/确认 | NOT_STARTED             | W04/W06/W07满足后按已接受交互合同补UI/API实际走查                           |
| W09 收费绑定/金额      | NOT_STARTED             | W06/W07满足后患者/Encounter绑定、minor units与ERP对账                       |
| W10 已签方发药/回读    | NOT_STARTED             | W06/W09满足后医师确认、ERP FEFO/账本、原键恢复与审计                        |
| W11 手机采音版本       | TESTED，完整W11 PARTIAL | 自测/合成补测与软件接受之外，实体设备、真实ASR/privacy/OIDC/runtime验证     |
| W23A 角色/范围/审计    | NOT_STARTED             | W03/W10满足后四角色真实范围/会话撤销/审计失败负例                           |

W03/W05/W07登记软件OWNER_ACCEPTED，实际生产部署未证明。完整W12仍PARTIAL，不越过W13/W16；其余批次逐任务状态/依赖及下一动作均见readiness-result.json，不削减全30需求或20个已接受项。

## F01：正式源码接受凭单可达性缺口

AP-033001真实有效但签收后产生，原接受Git树c4a6ca637b289a5c5de1346a31783ff20f56bdb3中没有该AP路径。当前deploy/verify先要求HEAD与manifest.source.commit_sha一致且cleanSource干净，然后deploymentPreflight在该同一源码root按repo://引用读取AP及VR/raw链。用Git ls-tree证明路径不在原树，并对该缺文件的源码投影实际调用readRef得到ENOENT。证据级别是exact Git与文件合同；未登录Linux、未执行真实deploy，不能称真实生产复现。

定位：infra/operations/release/release-production.mjs:411,554；.agents/scripts/release-gate.mjs:489,61。将签收AP再次提交会产生新的SHA，不能让旧AP自动接受新SHA；不能用gitignore隐藏凭单、降级cleanSource或伪造签收解决。

最小返修为单独受控W02/W24控制后继：分离干净构建源码与不可变接受原件保管根；验证保管目录/路径/权限和所有raw/self/AP/独立VR/actor/hash/精确source/tree，受可信发布批准绑定，不信任任意外部JSON。控制程序变化须新版本与独立接受/激活链，原scope/代码/AP/VR/tag不改。实施前冻结来源合同与向后兼容，必要合同变更明确登记，不在本只读工单中改代码。

必补测试：真实干净exact源码+完整外部原件正例；错SHA/tree/主体/哈希/缺原件/路径逃逸/可写目录/未绑定批准拒绝；脏树拒绝；读取失败不得进入部署；原96门禁、source-only及控制漂移回归。通过后仍需真实配置、批次、备份/操作和运行验证。

## 构建/生产输入

本次授权输入只有精确源码、AP/VR与冻结计划总账。真实versions配置/知识规则、release_id、工件manifest/镜像字节、适用批次业务发布批准、签名DEPLOY_APPROVAL/OPERATOR/BACKUP_RESTORE/SUPPLY_CHAIN/VERSION_READBACK/PRODUCTION_VERIFICATION未提供本候选绑定原件；不是宣称外部世界不存在这些材料。本机Docker仅本地socket只读能力检查：UNAVAILABLE；未启动/停止服务，不修Docker，不构建。生产Linux/root、TLS域名/当前受控回滚包、backup restore、知识/规则回读和远端CI/保护分支均未验证。

## 下一步与边界

先由不同AI核对本只读发现及exact证据，通过后领取F01最小控制后继；资料提供方并行补W04/W12，实际纳入/安全/人工工作流满足才进入W06及后续B1链。不能因为本地来源门禁PASS或Docker可用就上线。无业务/控制/schema/API/迁移/依赖/真实Patient/FHIR/ERP/provider/生产DB/SSH或build/push/merge/deploy，Medplum临床/ERP运营/知识归属、医师确认/权限/租户/审计不变，GO_LIVE_WITHHELD。
