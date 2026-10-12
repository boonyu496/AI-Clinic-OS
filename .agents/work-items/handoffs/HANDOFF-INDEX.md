# WorkItem Handoff Index

状态：CURRENT GOVERNANCE INDEX
核对基线：delivery/dlv00-clean-baseline@93f1db322a44efe14718eaccccf3266430e91ddb
核对时间：2026-09-12
当前治理候选：ACI-0187～ACI-0197 已独立复核（VR PASS）并经所有者最终验收合入交付基线

本文件只提供当前导航，不替代 WorkItem、ValidationReport、owner-final-acceptance 或 AI-HANDOFF.md。状态冲突时按 AGENTS.md 的真相链重新核对。重写前的重复/陈旧索引已完整保存在 ../evidence/ACI-0185-pre-reconciliation-handoff-index.md，Git 历史未删除。

## 当前未关闭 WorkItem

| ACI-0316 | ACCEPTED | W02 B0本地发布门禁候选；70+38 PASS；实际Docker/远端/生产未验证，待独立复核。 |

| ACI-0315 | ACCEPTED | W01逐文件软件汇聚/兼容后继自测完成；真实提出器/安全/采音/药品UI与桌面标准大字预览；1785+338+50 PASS，40原环境SKIP；待exact独立复核/签收，不合入/push/deploy。 |

| ACI-0314 | AWAITING_VALIDATION | R2 exact候选37b860b359e9b38fd2b36c30c641aff40ba9fbab，Parent35428b94278d3ad40f4ddd38a4dfc4691f713ee5；原VR-031401 CONDITIONAL_PASS保留；33路径闭包/detached25测试PASS，待反重力最终独立复验、真实签收与正式CI；无共享合入/push/deploy。 |

| ACI-0313 | AWAITING_VALIDATION | Muse三报告现状复核、55核验条目/57原范围、30执行卡/8发布批次及需求到生产闭环最终方案V1；作者已自复核，待非实施者治理复核；未业务返修/部署。 |

| ACI-0312 | AWAITING_VALIDATION | 正式站只读复盘、57项范围及点名功能差异、R0–R7完善计划与已签收冻结规则；待非实施者复核，未业务返修/部署。 |

| ACI-0311 | ACCEPTED | VR-031102 独立复核 PASS；AP-031101 项目所有者最终验收；手机采音端与医生工作台真实双向漫游同步与患者姓名脱敏（SCRIBE-01）全链路及 R2 缺陷闭环完成验收；授权部署上线 https://clinic.boonai.cn/ |
| ACI-0310 | ACCEPTED | VR-031002 独立复核 PASS；AP-031001 项目所有者最终验收；「药品与库存」UI 全量重设计（Phase P1~P4）及返修闭环完成验收并已发布生产环境 https://clinic.boonai.cn/ |
| ACI-0309 | IMPLEMENTED_CANDIDATE | R8 报告为实施者发布准备草案；其依赖的 ACI-0308 原候选复核 FAIL，暂不得发布；GO_LIVE_WITHHELD。 |
| ACI-0308 | AWAITING_VALIDATION | 原候选 37154210 独立复核 FAIL / REQUEST_CHANGES，见 VR-030801；返修分支仅完成部分失败关闭，待新 exact SHA 非实施者复核；GO_LIVE_WITHHELD。 |
| ACI-0307 | IMPLEMENTED_CANDIDATE | R2 医生端 320px 响应式与看板接诊目标恢复实施候选；等待独立复核；GO_LIVE_WITHHELD。 |
| ACI-0306 | IMPLEMENTED_CANDIDATE | R1 患者身份与诊断签署误导修复实施候选；等待独立复核；GO_LIVE_WITHHELD。 |
| ACI-0305 | ACCEPTED | VR-030504 独立复核 PASS；AP-030501 项目所有者最终验收；老医生实操走查交互断层治理、向导抽屉解耦、发药动线重构、安全事实防竞态重评与废弃代码彻底清理完成验收；未生产发布，生产保持 GO_LIVE_WITHHELD。 |
| ACI-0304 | ACCEPTED | VR-030401 独立复核 PASS；AP-030401 项目所有者最终验收；门诊处方笺重塑、就地开方与零猜测安全用量完成验收；未 push，生产保持 GO_LIVE_WITHHELD。 |
| ACI-0303 | ACCEPTED | VR-030301 独立复核 PASS；AP-030301 项目所有者最终验收；响应所有者指令完成 P1 临床安全门禁（用量矛盾强阻断、过敏冲突扫描与阻断、医师执业身份门禁）、向导按钮纠偏与登录/TOTP MFA UI 现代化统塑重塑；通过人类门禁签收。 |
| ACI-0302 | ACCEPTED | VR-030219 独立复核 PASS；AP-030202 项目所有者最终验收；REL-03 / G3-01 全系统整套上线演练准备与实机演练（模式 A 方案治理、F01-F03 闭环与 320px 窄屏适配）通过人类门禁验收；未 push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0301 | ACCEPTED | VR-030104 独立复核 PASS；AP-030101 项目所有者最终验收；REL-02 / G2-01 全系统生产范围逐项齐套审计、物料清单编制与发布候选冻结（176202dc）完成验收；未 push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0300 | ACCEPTED | G1-05-C（MIG-BACKUP-01）数据备份恢复演练实测通过；AP-030001 项目所有者最终验收；G1 阶段 18 项全部收官；GO_LIVE_WITHHELD 严格有效。 |
| ACI-0299 | ACCEPTED | AP-029901 项目所有者最终验收；VR-029902 独立技术复核 PASS；G1-05-A（A11Y-UX-01）A11Y 三档字体服务端同步、320px/200% 视口无水平死锁与触控目标完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0298 | ACCEPTED | AP-029801 项目所有者最终验收；VR-029803 独立技术复核 PASS；G1-02-B（SCRIBE-H5-01）移动端 H5 扫码录音采音、知情同意撤回与音频分片保留生命周期完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0297 | ACCEPTED | AP-029701 项目所有者最终验收；VR-029701 独立技术复核 PASS；G1-02-A（SCRIBE-FIX-01）讯飞语音转写 26601/26610 云端阻断修复、错误码脱敏与真机现场联调完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0296 | ACCEPTED | AP-029601 项目所有者最终验收；VR-029602 独立技术复核 PASS；G1-01-C（PLAT-NET-01）反向代理 443 单端口收敛、TLS 终结与内部数据库/平台端口屏蔽完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0295 | ACCEPTED | AP-029501 项目所有者最终验收；VR-029509 独立技术复核 PASS；G1-05-D（OPS-PAPER-01）停写机制、纸质连续性与只读补录对账演练完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0294 | ACCEPTED | AP-029401 项目所有者最终验收；G1-05-B（OPS-TASK-01）今日任务板、日结借贷平衡对账单与随访任务完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0293 | ACCEPTED | VR-029303 独立技术复核 CONDITIONAL_PASS；AP-029301 项目所有者最终验收；G1-04-D（OPS-BILL-01）门诊收费、部分付款（挂账/应收记账）与日常支出记录完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0292 | ACCEPTED | VR-029203 独立技术复核 CONDITIONAL_PASS；AP-029201 项目所有者最终验收；G1-04-B（DISP-FEFO-01）发药核验、扫码复核与 FEFO 批次效期匹配完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0291 | ACCEPTED | VR-029104 独立技术复核 CONDITIONAL_PASS / AWAITING_HUMAN_GATE；AP-029101 项目所有者最终验收；G1-04-C（STOCK-POST-01）ERPNext 药品物料显式映射与库存实时过账完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0290 | ACCEPTED | VR-029002 独立技术复核 CONDITIONAL_PASS；AP-029001 项目所有者最终验收；G1-04-A（RX-SIGN-01）医生显式签方与正式处方受控打印（含大字版）完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0289 | ACCEPTED | VR-028903 独立技术复核 PASS；AP-028901 项目所有者最终验收；G1-03-C（SAFE-ENGINE-01）确定性 Safety Engine 规则层与特殊人群/中医药安全拦截完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0288 | ACCEPTED | VR-028804 独立技术复核 PASS；AP-028801 项目所有者最终验收；G1-03-B（KNOW-PROP-01）真实知识提出器替代合成提出器完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0287 | ACCEPTED | VR-028702 独立技术复核 CONDITIONAL_PASS（KR-00～KR-06 软件边界全通，R1-F01～R1-F04 闭环）；AP-028701 项目所有者最终验收；G1-03-A（KNOW-RULE-01）三类用药规则包会签规约、防篡改状态机与 docs/31 口径修订完成验收；中药/跨药种待真实医师会签，空 pairwise 弃答；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0286 | ACCEPTED | VR-028603 独立技术复核 PASS（CC-00～CC-07 全通，R2-F01 闭环）；AP-028601 项目所有者最终验收；G1-02-D（CLIN-DX-01）正式病历独立确认与诊断确认状态机完成验收；未 merge/push/deploy，GO_LIVE_WITHHELD 严格有效。 |
| ACI-0285 | ACCEPTED | G1-02-C（CLIN-CORE-01）真实 Medplum 平台合成患者建档/消歧、No-Appointment Quick Visit 与 Encounter 读写实施完成并经 AP-028501 最终验收通过。 |
| ACI-0284 | ACCEPTED | VR-028402 独立复核 CONDITIONAL_PASS；AP-028401 项目所有者最终验收；G1-01-B（IAM-SCOPE-01）四类内部工作台鉴权隔离、邀请制与会话即时吊销已闭环；GO_LIVE_WITHHELD 严格有效。 |
| ACI-0283 | ACCEPTED | VR-028310 独立复核 PASS；AP-028301 项目所有者最终验收；G1-01-A（IAM-PROD-01）平台管理员账号初始化、OIDC/MFA 与真实凭据托管实机装配已闭环；GO_LIVE_WITHHELD 严格有效。 |
| ACI-0282 | ACCEPTED | VR-028201 独立复核 PASS；AP-028201 项目所有者最终验收；G1-00 最终生产系统工单队列与端到端依赖图（18项子工单）编制完成；未 push、未部署；GO_LIVE_WITHHELD、GL-OBS-5DAY 严格有效。 |
| ACI-0281 | ACCEPTED | VR-028101 独立复核 PASS；AP-028101 项目所有者最终验收；G0-02 受控政策裁决闭环，采纳 Option B 上线路径并全文批准 6 大基线冲突处置，发布 ADR-039；未 push、未部署；GO_LIVE_WITHHELD、GL-OBS-5DAY 严格有效。 |
| ACI-0280 | ACCEPTED | VR-028008 独立复核 PASS；AP-028001 项目所有者最终验收；exact candidate `8b0fd09` 接受；57 项生产范围闭环账本（48 必交 / 9 排除，40 阻断 / 17 非阻断）静态交付闭环；未 push、未部署；GO_LIVE_WITHHELD、GL-OBS-5DAY 严格有效。 |
| ACI-0279 | ACCEPTED | VR-027902（cursor@host）对 exact SHA `4debdb0e` CONDITIONAL_PASS；项目所有者最终验收（AP-027901）；候选 4debdb0e 合入本地 main。§13.1-02 现场手签原件留存待办，试点保持 GO_LIVE_WITHHELD。 |
| ACI-0278 | ACCEPTED | VR-027815 / AP-027801 仍验收已合入的 b1efd2e。未合入候选 5739a79c 的 VR-027816 为 CONDITIONAL_PASS。23:25 只读回读确认清单内镜像身份和四个文件哈希；/app/dist 另有 998 个覆盖路径未证明来源。§13.1-03 维持 UNVERIFIED_REAL_INTEGRATION / WITHHELD，真实试点保持 GO_LIVE_WITHHELD。 |
| ACI-0277 | ACCEPTED | VR-027704 独立复核 PASS（状态逐项对齐，docs/26 与 SECTION-13-1 一致）；项目所有者正式下达最终验收（AP-027701）。真实试点保持 GO_LIVE_WITHHELD。 |
| ACI-0276 | ACCEPTED | VR-027604 exact SHA fa393d4 独立复核 CONDITIONAL_PASS，项目所有者本轮直接授权验收并核认模态契约（AP-027601）；本地 main 已含候选。服务器部署目标与连通性待确认；GO_LIVE_WITHHELD。 |
| ACI-0275 | ACCEPTED | VR-027604 exact SHA fa393d4 独立复核 CONDITIONAL_PASS，项目所有者本轮直接授权验收并核认模态契约（AP-027501）；本地 main 已含候选。服务器部署目标与连通性待确认；GO_LIVE_WITHHELD。 |
| ACI-0274 | ACCEPTED | VR-027604 exact SHA fa393d4 独立复核 CONDITIONAL_PASS，项目所有者本轮直接授权验收并核认模态契约（AP-027401）；本地 main 已含候选。服务器部署目标与连通性待确认；GO_LIVE_WITHHELD。 |
| ACI-0273 | AWAITING_VALIDATION | 视觉 UI 设计 Agent 跨 AI 提示词与本机 Codex Skill 候选已创建；仅完成结构、格式和实施者静态推演，待其他 AI 独立复核；尚无本轮员工端视觉巡检或新设计方向验收。 |
| ACI-0272 | ACCEPTED            | VR-027202 对 exact candidate 2f77f99 独立复核 PASS（cursor@host）；AP-027201 项目所有者最终验收并授权合入本地 main；现场行动包双模适配、值守电话脱敏与告警未验证标识生效；现场走查与 §13.1/13.2 人类签署仍待完成，GO_LIVE_WITHHELD |
| ACI-0271 | ACCEPTED            | VR-027104 对 exact candidate `72b67ac3` 独立复核 PASS；AP-027101 项目所有者最终验收并授权合入本地 main；T-05 报告字节/候选 SHA/脚本哈希、格式门禁与 changed_paths 均通过。现场走查与 §13.1/13.2 人类签署仍待完成，GO_LIVE_WITHHELD |
| ACI-0270 | ACCEPTED            | VR-027007 PASS（cursor@host，candidate `99a4445`）；AP-027001 所有者最终验收并授权合入本地 main；pg_hba.conf 认证层锁定验证通过；生产持续 RPO 未测量，上海 COS/KMS 维持 WITHHELD；GO_LIVE_WITHHELD |
| ACI-0269 | ACCEPTED            | VR-026901 PASS（codex@host）；AP-026901 所有者最终验收。双机 exact digest 与运行容器身份、env 单行 pin、Compose、Integration 7/7、Dex、ERP 本机/隧道 ping、公网端口和 DNS 负例独立实测通过；未开公网、未改 DNS；GO_LIVE_WITHHELD |
| ACI-0268 | ACCEPTED            | VR-026801 PASS（codex@host）；AP-026801 所有者最终验收。本地 digest `sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54` 钉扎；上游 872 源文件一致、容器运行时、BOM 与 18 项平台测试通过；未 push、未部署；GO_LIVE_WITHHELD |
| ACI-0267 | ACCEPTED            | VR-026704 PASS（cursor@host）；AP-026701 所有者最终验收。本地 digest `sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139` 与 exact SHA 8a94193048b9 干净重建吻合，5 处 CRLF 漂移消除；软件目录 BOM PASS；未 push、未部署；GO_LIVE_WITHHELD |
| ACI-0266 | ACCEPTED            | VR-026601 PASS（cursor@host）；AP-026601 所有者最终验收；本地 N1 RC 冻结于 SHA `10fec9f` + ESLint/Prettier 忽略叠加；40/40 哈希保持；未 tag、未 push；GO_LIVE_WITHHELD                                                                                             |
| ACI-0265 | ACCEPTED            | VR-026502 PASS（cursor@host）；AP-026501 所有者最终验收；README 台账 40/40 精确匹配；7+1 环境模板与 56 项迁移台账对齐；未 push；GO_LIVE_WITHHELD                                                                                                                      |
| ACI-0264 | ACCEPTED            | VR-026401 PASS；AP-026401 所有者最终验收；合成 Encounter 已由 in-progress 流转为 finished；收费/发药/扣库记录保持一致；未 push；GO_LIVE_WITHHELD                                                                                                                |
| ACI-0263 | ACCEPTED            | VR-026301 PASS；AP-026301 所有者最终验收；exact SHA `f3cf017@sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc` 临床合成主机部署通过；todayBoard=configured；公网 80/443 DROP；未 push；GO_LIVE_WITHHELD                                  |
| ACI-0262 | ACCEPTED            | VR-026201 PASS；AP-026201 接受 exact SHA `f3cf017` 并记录本地治理合入；FEFO 仍实时重读 ERP；未部署、未 push、未 live 发药/扣库；GO_LIVE_WITHHELD                                                                                                                |
| ACI-0261 | ACCEPTED            | VR-026102 PASS；AP-026101 所有者最终验收；合成发药核验(id: 6429ec61)与扣库(id: 4541f6db, MAT-STE-2026-00005)落库；Encounter 保持 in-progress；未结束接诊；未 push；GO_LIVE_WITHHELD                                                                             |
| ACI-0259 | ACCEPTED            | VR-025901 exact SHA `6133114` 独立复核 PASS；AP-025901 所有者验收并授权本地合入；未部署、未 push；GO_LIVE_WITHHELD                                                                                                                                              |
| ACI-0260 | ACCEPTED            | VR-026001 PASS；AP-026001 接受 exact SHA `61331142` 合成主机部署；Integration-only；todayBoard=configured；公网 80/443 DROP；未 push；GO_LIVE_WITHHELD                                                                                                          |
| ACI-0258 | ACCEPTED            | VR-025801 失败关闭证据独立复核 PASS；AP-025801 所有者验收并授权本地合入；收费/发药/扣库 POST 未发生；未 push；GO_LIVE_WITHHELD                                                                                                                                  |
| ACI-0257 | ACCEPTED            | VR-025703 live FEFO GET-only PASS（codex@host）；freeze 27c9f2b 静态门禁 PASS（antigravity@host）；AP-025701 所有者最终验收并授权本地合入；product SHA `3d90d08` 未改；未 push；GO_LIVE_WITHHELD                                                                |
| ACI-0256 | ACCEPTED            | VR-025601 PASS / AP-025601 ACCEPTED；同一镜像对齐 `CLINIC_ERP_TENANT_ID`/`CLINIC_ERP_CLINIC_ID` 为 `CLN-PROD-001`/`CLN-MAIN-001`；收费 GET 200；治理引用已于 `7110ef5` 对账；未 push；GO_LIVE_WITHHELD                                                          |
| ACI-0255 | ACCEPTED            | exact SHA `3d90d08` Doctor Web 已用生产 OIDC + CLN-PROD-001/CLN-MAIN-001 重打包；VR-025502（copilot）/ VR-025503（antigravity）全部 PASS；所有者验收 AP-025501；未 push；GO_LIVE_WITHHELD |
| ACI-0254 | ACCEPTED            | exact SHA `3d90d08` Doctor Web 已用生产 OIDC 编译期环境重打包并切换 `current` 为 `aci0254-3d90d08-oidc-20260921`（`index-DEpMKIjJ.js`）；VR-025402 PASS；所有者验收 AP-025401；已验收治理记录已按 2026-09-21 所有者授权合入本地 main；未 push；GO_LIVE_WITHHELD |
| ACI-0253 | ACCEPTED            | exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03` 已在本地 main；VR-025301 / AP-025301 完成；Integration digest `sha256:01a8cfaf…0f70da` 仍运行；Doctor Web 现网静态包已由 ACI-0255 切换；未 push；GO_LIVE_WITHHELD                                          |
| ACI-0252 | ACCEPTED            | VR-025201 PASS（antigravity@host）；AP-025201 所有者最终验收并合入；CLN-PROD-001 / CLN-MAIN-001 现网 ACTIVE + PLATFORM_VERIFIED；生命周期审计与外部绑定核验通过；医师不变量零篡改；未知诊所仍 423；零患者写入；GO_LIVE_WITHHELD                                 |
| ACI-0251 | ACCEPTED            | VR-025107 PASS；AP-025102 接受 candidate 55dc9d02（目录/映射/签方失败关闭里程碑）；未 push；GO_LIVE_WITHHELD                                                                                                                                                    |
| ACI-0250 | ACCEPTED            | VR-025002 PASS（cursor@host）；exact SHA 44fc8be；AP-025001 所有者最终验收并本地合入 main；真库/部署/浏览器 P0 UNVERIFIED；GO_LIVE_WITHHELD；不是 PRODUCTION-READY                                                                                              |
| ACI-0209 | ACCEPTED            | VR-020901 PASS（antigravity@host）；R0 保护 Cursor 医生端候选；所有者最终验收并授权合入                                                                                                                                                                         |
| ACI-0210 | ACCEPTED            | VR-021001 PASS（antigravity@host）；R1 治理：D-03 密钥改 PLATFORM_ADMIN；ADR-031 已接受；所有者最终验收并授权合入                                                                                                                                               |
| ACI-0211 | ACCEPTED            | VR-021101 PASS（antigravity@host）；R1 运行时：平台管理员密钥 API、讯飞 ASR 与大模型可切换；所有者最终验收并授权合入                                                                                                                                            |
| ACI-0212 | ACCEPTED            | VR-021201 PASS（antigravity@host）；R2：HttpOnly 会话恢复与进行中 Encounter 恢复；所有者最终验收并授权合入                                                                                                                                                      |
| ACI-0213 | ACCEPTED            | VR-021301 PASS（antigravity@host）；R3：可复现处方安全事实快照；复用已会签 clinic.p0.core v1；所有者最终验收并授权合入                                                                                                                                          |
| ACI-0214 | ACCEPTED            | VR-021401 PASS（antigravity@host）；R4：快速处方录入；中文目录检索 + 完整用法；所有者最终验收并授权合入                                                                                                                                                         |
| ACI-0215 | ACCEPTED            | VR-021501 PASS（antigravity@host）；R5：临床目录与 ERP 商品显式映射；所有者最终验收并授权合入                                                                                                                                                                   |
| ACI-0216 | ACCEPTED            | VR-021601 PASS（antigravity@host）；R6：ERP FEFO 发药候选与库存阻断；所有者最终验收并授权合入                                                                                                                                                                   |
| ACI-0217 | ACCEPTED            | VR-021701 PASS（antigravity@host）；R7：医生端效率、中文化和收费摘要；所有者最终验收并授权合入                                                                                                                                                                  |
| ACI-0218 | ACCEPTED            | VR-021801 PASS（antigravity@host）；R8：知识来源清单、证据展开与合成验收契约；所有者最终验收并授权合入                                                                                                                                                          |
| ACI-0219 | ACCEPTED            | VR-021901 PASS（antigravity@host）；融合版 V2 全量 UI 盘点与覆盖台账；所有者最终验收并授权合入                                                                                                                                                                  |
| ACI-0220 | ACCEPTED            | VR-022001 PASS（antigravity@host）；融合版 V2 03/04 拆分与医生接诊结构对齐；所有者最终验收并授权合入                                                                                                                                                            |
| ACI-0221 | ACCEPTED            | VR-022101 PASS（antigravity@host）；融合版 V2 患者/护士/预约/随访界面还原；所有者最终验收并授权合入                                                                                                                                                             |
| ACI-0222 | ACCEPTED            | VR-022201 PASS（antigravity@host）；融合版 V2 药品/收费发药与库存缺口面板；所有者最终验收并授权合入                                                                                                                                                             |
| ACI-0223 | ACCEPTED            | VR-022301 PASS（antigravity@host）；融合版 V2 登录壳层/管理员/Dex边界；所有者最终验收并授权合入                                                                                                                                                                 |
| ACI-0224 | ACCEPTED            | VR-022401 PASS（antigravity@host）；平台诊所开通/停用/密钥托管与管理员 UI；所有者最终验收并授权合入                                                                                                                                                             |
| ACI-0225 | ACCEPTED            | VR-022501 PASS（antigravity@host）；平台录音安全修复、事务审计与 Provider 出站安全；所有者最终验收并授权合入                                                                                                                                                    |
| ACI-0226 | ACCEPTED            | VR-022601 PASS（antigravity@host）；远程 H5 采音控制与 Web 协调端点；所有者最终验收 AP-022601 并合入 main                                                                                                                                                       |
| ACI-0227 | ACCEPTED            | VR-022706 PASS（codex@host）；AP-022701 项目所有者最终验收；exact SHA `60ff8703` 已在 main 历史，本次合入本地治理证据；ADR-035/临床会签/生产钉扎/L4/push/deploy/go-live 均未授权                                                                                |
| ACI-0228 | ACCEPTED            | VR-022807 PASS（antigravity@host）；西药身份夹具 DRAFT/STAGED 导入；所有者最终验收 AP-022801 并合入 main；ADR-035 保持 Proposed                                                                                                                                 |
| ACI-0229 | ACCEPTED            | VR-022903 PASS（antigravity@host）；中医身份夹具 DRAFT/STAGED 导入；所有者最终验收 AP-022901 并合入 main；ADR-035 保持 Proposed                                                                                                                                 |
| ACI-0230 | ACCEPTED            | VR-023003 PASS（antigravity@host）；诊所医生知识审核与范围激活；所有者最终验收 AP-023001 并合入 main；诊所内参考不外溢                                                                                                                                          |
| ACI-0231 | ACCEPTED            | VR-023102 PASS（antigravity@host）；诊所范围混合知识检索与 Evidence Pack；所有者最终验收 AP-023101 并合入 main；患者语料不入向量库                                                                                                                              |
| ACI-0232 | ACCEPTED            | VR-023201 PASS（antigravity@host）；L4 用药候选软件切片（ADR-035）；所有者最终验收 AP-023201 并合入 main；不自动签方发药                                                                                                                                        |
| ACI-0233 | ACCEPTED            | VR-023301 PASS（antigravity@host）；前端 L4 候选替换与 Encounter 写门禁加固；所有者最终验收 AP-023301 并合入 main；草稿只读不自动签方                                                                                                                           |
| ACI-0236 | ACCEPTED            | VR-023602 PASS（antigravity@host）；官方基药身份 DRAFT 导入；所有者最终验收 AP-023601 并合入 main；真库 0058 UNVERIFIED                                                                                                                                         |
| ACI-0237 | ACCEPTED            | VR-023702 PASS（cursor@host）；代码 SHA b5546d65；P1-A 患者当前在用药安全事实快照；所有者最终验收 AP-023701 并授权合入 main；真库/浏览器 E2E UNVERIFIED                                                                                                         |
| ACI-0238 | ACCEPTED            | VR-023802 PASS（cursor@host）；业务 SHA 30c358a；AP-023801 所有者软件最终验收；已合入 main 交付基线；0059/E2E UNVERIFIED                                                                                                                                        |
| ACI-0239 | ACCEPTED            | VR-023901 PASS（antigravity@host）；exact SHA 0acaaec；实现 5688c92；AP-023901 所有者最终验收；已合入 main 交付基线                                                                                                                                             |
| ACI-0240 | ACCEPTED            | VR-024001 PASS（antigravity@host）；exact SHA c76dab5；实施 c6cb984；AP-024001 所有者最终验收；已合入 main 交付基线                                                                                                                                             |
| ACI-0241 | ACCEPTED            | VR-024101 PASS（antigravity@host）；exact SHA ecf5bb3；实施 2686314；AP-024101 所有者最终验收；已合入 main 交付基线                                                                                                                                             |
| ACI-0242 | ACCEPTED            | VR-024201 PASS（antigravity@host）；exact SHA d04324d；返修实施 9686c38；AP-024201 所有者最终验收；发布清单仍 BLOCKED；已合入 main 交付基线                                                                                                                     |
| ACI-0243 | ACCEPTED            | VR-024301 PASS（antigravity@host）；exact SHA 50633f6；实施 ba96665；AP-024301 所有者最终验收；K1 发布清单仍 BLOCKED；已合入 main 交付基线                                                                                                                      |
| ACI-0244 | ACCEPTED            | VR-024401 PASS（antigravity@host）；exact SHA 09734bd；返修实施 b81dd13；AP-024401 所有者最终验收；医师会签门 BLOCKED；已合入 main 交付基线                                                                                                                     |
| ACI-0245 | ACCEPTED            | VR-024501 PASS（antigravity@host）；exact SHA d3c17c4；返修实施 18fa77a；AP-024501 所有者最终验收；医师会签门 BLOCKED；已合入 main 交付基线                                                                                                                     |
| ACI-0246 | ACCEPTED            | VR-024601 PASS（antigravity@host）；exact SHA cb32a4a；实施 e0d9782；AP-024601 所有者最终验收；生产启用 WITHHELD；已合入 main 交付基线                                                                                                                          |
| ACI-0247 | ACCEPTED            | VR-024701 PASS（antigravity@host）；修复四类质量门禁；所有者最终验收 AP-024701 并授权合入 main；生产启用 WITHHELD                                                                                                                                               |
| ACI-0249 | ACCEPTED            | VR-024903 PASS（antigravity@host）；AP-024901 所有者最终验收；exact SHA `0721db8`；双机回环走查与合成医师 TOTP 通过；未 push；GO_LIVE_WITHHELD                                                                                                                   |
| ACI-0248 | ACCEPTED            | 软件切片已验收；双机 Compose 已起；VR-024807/VR-024808 独立复核 PASS；自愈验证 SELF_HEAL_VERIFIED；生产启用保持 GO_LIVE_WITHHELD；不是 PRODUCTION-READY                                                                                                         |
| ACI-0235 | ACCEPTED            | VR-023503 PASS（antigravity@host）；WP-4.2 诊所自有方剂录入软件切片；所有者最终验收 AP-023501 并授权合入 main；真库交错 UNVERIFIED                                                                                                                              |
| ACI-0234 | ACCEPTED            | antigravity@host 独立复核 VR-023403 PASS；项目所有者授权 AP-023401；代码 SHA `69226503c95d5105af29221ea7431f531f8bad78` 已合入 main；真实 Postgres 交错 UNVERIFIED；不是 WP-4.2，不是 PRODUCTION-READY                                                          |

| ACI-0208 | ACCEPTED | VR-020801 PASS（antigravity@host）；演示收费过账与演示药 FEFO 预览；所有者最终验收并合入交付基线 |
| ACI-0198 | ACCEPTED | VR-019801 PASS（antigravity@host）；T-01 软件切片候选；成都生产 Dex 装配仍 WITHHELD；所有者最终验收并合入交付基线 |
| ACI-0199 | ACCEPTED | VR-019901 PASS（antigravity@host）；T-02 软件切片候选；真实 ASR / 生产告知全文仍 WITHHELD；所有者最终验收并合入交付基线 |
| ACI-0200 | ACCEPTED | VR-020001 PASS（antigravity@host）；T-03 软件切片候选；已会签 v1 JSON 未改；儿科/妊娠/肝肾未写入弃答；所有者最终验收并合入交付基线 |

| ACI-0201 | AWAITING_VALIDATION | cursor@host T-04 软件切片候选；生产监控通道仍 WITHHELD；待非 cursor@host 独立复核。 |

| ACI-0202 | AWAITING_VALIDATION | cursor@host T-05 软件切片候选；上海 COS/KMS 仍 WITHHELD；待非 cursor@host 独立复核。 |

| ACI-0203 | AWAITING_VALIDATION | cursor@host T-06 软件切片候选；成都 CVM 装配与 DNS 仍 WITHHELD；待非 cursor@host 独立复核。 |

| ACI-0204 | AWAITING_VALIDATION | cursor@host T-07 软件切片候选；所有者最小集合与真实名单仍 WITHHELD；待非 cursor@host 独立复核。 |

| ACI-0205 | AWAITING_VALIDATION | cursor@host T-08 软件切片候选；现场接线与医生签字仍 WITHHELD；待非 cursor@host 独立复核。 |

| ACI-0207 | AWAITING_VALIDATION | cursor@host T-10 软件切片候选；当前 RC 依赖审计上限 TESTED；镜像 digest/SBOM 仍 WITHHELD；待非 cursor@host 独立复核。 |
| ACI-0197 | ACCEPTED | VR-019701 PASS（antigravity@host）；D-07 现在不定日期，先冻结规则；所有者最终验收并授权合入 |
| ACI-0196 | ACCEPTED | VR-019601 PASS（antigravity@host）；D-06B 设备无关，不绑定型号；所有者最终验收并授权合入 |
| ACI-0195 | ACCEPTED | VR-019501 PASS（antigravity@host）；D-06A 空库起步，暂不迁历史；所有者最终验收并授权合入 |
| ACI-0194 | ACCEPTED | VR-019401 PASS（antigravity@host）；D-05 按现有小诊所规则冻结发药二次核验、收费退款与正式处方打印；所有者最终验收并授权合入 |
| ACI-0193 | ACCEPTED | VR-019301 PASS（antigravity@host）；D-03 准备启用录音/转写；运行时仍关；密钥后置管理员后台；所有者最终验收并授权合入 |
| ACI-0192 | ACCEPTED | VR-019201 PASS（antigravity@host）；D-01/D-02/D-04 已收束进同一份人类决策包单一入口；所有者最终验收并授权合入 |
| ACI-0191 | ACCEPTED | VR-019101 PASS（antigravity@host）；D-04 当前 `clinic.p0.core` v1 hash 已由医生会签；目录外弃答；所有者最终验收并授权合入 |
| ACI-0190 | ACCEPTED | VR-019001 PASS（antigravity@host）；D-02 P0 运维模型已冻结（兼任、腾讯云标准条款、成都+上海加密备份、Dex）；所有者最终验收合入 |
| ACI-0189 | ACCEPTED | VR-018901 PASS（antigravity@host）；D-01 P0 人员模型已冻结（1 医+可选护士，可兼任）；所有者最终验收并授权合入 |
| ACI-0188 | ACCEPTED | VR-018801 PASS（antigravity@host）；D-01 夜间升级链与任职授权事实已记录；所有者最终验收并授权合入 |
| ACI-0187 | ACCEPTED | VR-018701 PASS（antigravity@host）；T-09 合成可靠性矩阵通过（收付款/outcome/签方审计恢复）；所有者最终验收并授权合入 |
| ACI-0186 | ACCEPTED | VR-018601 PASS（cursor@host）；所有者最终验收并授权本地 ff-only 合入；D-01/D-02/D-04 均未关闭；未 push/deploy |
| ACI-0185 | ACCEPTED | VR-018501 PASS（antigravity@host 独立复核）；所有者最终人工验收并授权本地合入交付基线；未 push/deploy |
| ACI-0180 | ACCEPTED | VR-018001 PASS（antigravity@host）；合成云认证 E2E 与跨系统对账通过；所有者正式签字批准最终验收与基线合入授权 |
| ACI-0181 | ACCEPTED | VR-018101 PASS（antigravity@host）；P1 预约到诊切片通过；所有者正式签字批准最终验收与基线合入授权 |
| ACI-0182 | ACCEPTED | VR-018201 PASS（antigravity@host）；OPS-01 随访任务最小闭环通过；所有者正式签字批准最终验收与基线合入授权 |
| ACI-0103 | AWAITING_VALIDATION | 已被后续正式病历链覆盖；无最终验收文件，不提升状态，待所有者决定归档处置 |
| ACI-0120 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0121 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0122 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0123 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0124 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0135 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0136 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0137 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0138 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状 |
| ACI-0101 | DRAFT | 历史差异冻结，不是可直接实施的新功能 |
| ACI-0104 | DRAFT | 已被现行正式病历确认/补正链替代；保持阻断 |
| ACI-0106 | BLOCKED | 远程治理需所有者单独授权；本候选不执行 push |
| ACI-0105 | DONE | 旧生命周期状态；不重开 |
| ACI-0107 | DONE | 旧生命周期状态；后续身份基线由 ACI-0143 持有 |

| Task ID  | WorkItem 状态       | 当前治理结论                                                                                                                         |
| -------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| ACI-0206 | AWAITING_VALIDATION | cursor@host T-09 软件切片候选；ACI-0187 合成矩阵已记录；live PostgreSQL/Medplum/ERPNext 注入仍 WITHHELD；待非 cursor@host 独立复核。 |
| ACI-0197 | ACCEPTED            | VR-019701 PASS（antigravity@host）；D-07 现在不定日期，先冻结规则；所有者最终验收并授权合入                                          |
| ACI-0196 | ACCEPTED            | VR-019601 PASS（antigravity@host）；D-06B 设备无关，不绑定型号；所有者最终验收并授权合入                                             |
| ACI-0195 | ACCEPTED            | VR-019501 PASS（antigravity@host）；D-06A 空库起步，暂不迁历史；所有者最终验收并授权合入                                             |
| ACI-0194 | ACCEPTED            | VR-019401 PASS（antigravity@host）；D-05 按现有小诊所规则冻结发药二次核验、收费退款与正式处方打印；所有者最终验收并授权合入          |
| ACI-0193 | ACCEPTED            | VR-019301 PASS（antigravity@host）；D-03 准备启用录音/转写；运行时仍关；密钥后置管理员后台；所有者最终验收并授权合入                 |
| ACI-0192 | ACCEPTED            | VR-019201 PASS（antigravity@host）；D-01/D-02/D-04 已收束进同一份人类决策包单一入口；所有者最终验收并授权合入                        |
| ACI-0191 | ACCEPTED            | VR-019101 PASS（antigravity@host）；D-04 当前 `clinic.p0.core` v1 hash 已由医生会签；目录外弃答；所有者最终验收并授权合入            |
| ACI-0190 | ACCEPTED            | VR-019001 PASS（antigravity@host）；D-02 P0 运维模型已冻结（兼任、腾讯云标准条款、成都+上海加密备份、Dex）；所有者最终验收合入       |
| ACI-0189 | ACCEPTED            | VR-018901 PASS（antigravity@host）；D-01 P0 人员模型已冻结（1 医+可选护士，可兼任）；所有者最终验收并授权合入                        |
| ACI-0188 | ACCEPTED            | VR-018801 PASS（antigravity@host）；D-01 夜间升级链与任职授权事实已记录；所有者最终验收并授权合入                                    |
| ACI-0187 | ACCEPTED            | VR-018701 PASS（antigravity@host）；T-09 合成可靠性矩阵通过（收付款/outcome/签方审计恢复）；所有者最终验收并授权合入                 |
| ACI-0186 | ACCEPTED            | VR-018601 PASS（cursor@host）；所有者最终验收并授权本地 ff-only 合入；D-01/D-02/D-04 均未关闭；未 push/deploy                        |
| ACI-0185 | ACCEPTED            | VR-018501 PASS（antigravity@host 独立复核）；所有者最终人工验收并授权本地合入交付基线；未 push/deploy                                |
| ACI-0180 | ACCEPTED            | VR-018001 PASS（antigravity@host）；合成云认证 E2E 与跨系统对账通过；所有者正式签字批准最终验收与基线合入授权                        |
| ACI-0181 | ACCEPTED            | VR-018101 PASS（antigravity@host）；P1 预约到诊切片通过；所有者正式签字批准最终验收与基线合入授权                                    |
| ACI-0182 | ACCEPTED            | VR-018201 PASS（antigravity@host）；OPS-01 随访任务最小闭环通过；所有者正式签字批准最终验收与基线合入授权                            |
| ACI-0103 | AWAITING_VALIDATION | 已被后续正式病历链覆盖；无最终验收文件，不提升状态，待所有者决定归档处置                                                             |
| ACI-0120 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0121 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0122 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0123 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0124 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0135 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0136 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0137 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0138 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                               |
| ACI-0101 | DRAFT               | 历史差异冻结，不是可直接实施的新功能                                                                                                 |
| ACI-0104 | DRAFT               | 已被现行正式病历确认/补正链替代；保持阻断                                                                                            |
| ACI-0106 | BLOCKED             | 远程治理需所有者单独授权；本候选不执行 push                                                                                          |
| ACI-0105 | DONE                | 旧生命周期状态；不重开                                                                                                               |
| ACI-0107 | DONE                | 旧生命周期状态；后续身份基线由 ACI-0143 持有                                                                                         |

## 已有最终验收记录的当前 WorkItem

交付基线共有 39 个 ACCEPTED WorkItem，且每个都存在基线内 owner-final-acceptance 文件：

| Task ID  | WorkItem 状态 | 当前治理结论                                                       |
| -------- | ------------- | ------------------------------------------------------------------ |
| ACI-0102 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0109 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0110 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0111 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0133 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0143 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0144 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0145 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0146 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0147 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0148 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0149 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0150 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0151 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0152 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0153 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0154 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0155 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0156 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0157 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0158 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0164 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0165 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0166 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0167 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0168 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0169 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0170 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0171 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0172 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0173 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0174 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0175 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0176 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0177 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0178 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0179 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0183 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0184 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |

这些状态不因本次索引重写而改变；详细证据见各 WorkItem、approvals/、validation-reports/ 和单项 handoff。

## 交接提到但交付基线缺 WorkItem 的历史 ID

ACI-0112～0119、ACI-0125～0132、ACI-0134、ACI-0139、ACI-0140、ACI-0142。

这些 ID 在长期交接中有 ACCEPTED/合入叙述，但当前交付基线没有对应 ACI-XXXX.json，不能由索引替代正式 WorkItem，也不能从共享脏树批量导入。后续仅可在恢复原始 TaskRequest、ValidationReport、owner-final-acceptance 和 exact SHA 后补录；否则保留为历史索引。

## 当前安全下一步

0. ACI-0238～ACI-0246 经所有者指令「授权全部执行合入」，已签发 AP-023901～AP-024601 及 AP-0238-0246-MERGE，全系列安全合入 main 交付基线。生产准入矩阵维持 `SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`，未实施真实试点与生产启用。

1. ACI-0209～0218 已由 antigravity@host 统一复核并出具 VR-020901～VR-021801 全部 PASS，所有者正式授权最终验收、交付合入、推送远程与云测试预览站部署。
2. 真实试点与生产部署仍服从交付计划第 13.1 / 13.2 节门禁，非真实患者切流。

## 当前安全下一步

1. 推进后续 T-04 至 T-10 工作项。
2. 保持独立复核与治理三检通过后合入。

3. 由非 `cursor@host` 主体独立复核 ACI-0201；确认未接生产监控通道、未写电话号码、未重开 D-02、未勾选 T-04 完成。
4. ACI-0189～0197 冻结仍有效。T-01/T-02/T-03 若有隔离候选，保持独立复核，不得叠在本树上。
5. T-05 须另开受控工单。现场打印/扫码走查走 T-08。以后迁历史走新的 T-07。真正开诊走第 13.1 节。

6. 由非 `cursor@host` 主体独立复核 ACI-0202；确认未连上海 COS/KMS、未宣称生产 RPO、未重开 D-02、未勾选 T-05 完成。
7. ACI-0189～0197 冻结仍有效。T-01～T-04 若有隔离候选，保持独立复核，不得叠在本树上。
8. T-06 须另开受控工单。现场打印/扫码走查走 T-08。以后迁历史走新的 T-07。真正开诊走第 13.1 节。

9. 由非 `cursor@host` 主体独立复核 ACI-0203；确认未 SSH 成都/北京主机、未改 DNS、未升预览站、未导入真实数据、未勾选 T-06 完成。
10. ACI-0189～0197 冻结仍有效。T-01～T-05 若有隔离候选，保持独立复核，不得叠在本树上。
11. T-07 须另开受控工单。现场打印/扫码走查走 T-08。真正开诊走第 13.1 节。

12. 由非 `cursor@host` 主体独立复核 ACI-0204；确认未导入真实数据、未重开 D-06A、未把空库起步写成已迁移、未勾选 T-07 完成。
13. ACI-0189～0197 冻结仍有效。T-01～T-06 若有隔离候选，保持独立复核，不得叠在本树上。
14. T-08 须另开受控工单。真正开诊走第 13.1 节。

15. 由非 `cursor@host` 主体独立复核 ACI-0205；确认未绑型号/SDK、未代医生签字、未勾选 T-08 完成。
16. ACI-0189～0197 冻结仍有效。T-01～T-07 若有隔离候选，保持独立复核，不得叠在本树上。
17. T-09/T-10 须另开受控工单。真正开诊走第 13.1 节。

18. 由非 `cursor@host` 主体独立复核 ACI-0206；确认未重写 ACI-0187、未新建第二套 durable outbox、未宣称 live 注入已跑、未勾选 T-09 完成。
19. ACI-0187 合成矩阵仍有效。真实 PostgreSQL/Medplum/ERPNext 故障注入须另开受控工单。
20. T-01～T-08 / T-10 仍须各走隔离候选。真正开诊走第 13.1 节。

21. 由非 `cursor@host` 主体独立复核 ACI-0207；确认未把 ACI-0151/0152 当成当前 RC、未伪造 digest/SBOM、未宣称 PRODUCTION-READY、未勾选 T-10 完成。
22. 镜像 digest、SBOM 与许可证清单须另开受控工单实际产出。
23. T-01～T-09 仍须各走隔离候选。真正开诊走第 13.1 节。
24. 未经另行书面授权禁止 push origin、deploy、改 DNS 或启动试点。

| ACI-0317 | ACCEPTED | W03软件后继已领取，真实Dex/MFA未验证。 |

| ACI-0318 | ACCEPTED | W05独立候选2fa84b37，review_base75c4ecd3，未含W03；35路径，需其他AI逐文件复核。 |

| ACI-0319 | ACCEPTED | W07显示投影与今日板恢复，隔离实施。 |

| ACI-0320 | AWAITING_VALIDATION | W11真实数据库绑定与设备投影后继子项，实体设备待验证。 |

| ACI-0321 | AWAITING_VALIDATION | W11手机STOP/音频处理反馈回路与返修，待累计复核。 |

| ACI-0324 | AWAITING_VALIDATION | W04官方目录DRAFT全量解析与Integration预览校验，不激活临床。 |

| ACI-0325 | ACCEPTED | W04诊断原操作精确回读及切患者隔离小切片。 |

| ACI-0326 | ACCEPTED | W04现行完整原件与编码合同来源核查，不激活目录。 |

| ACI-0322 | AWAITING_VALIDATION | W12来源只读核查：4反例未修复、83既有回归通过，待独立复核。 |

| ACI-0327 | ACCEPTED | W12来源F01-F04软件返修 | [交接](./ACI-0327.md) | codex@host | 其他AI exact复核，真实资料/生产门禁保留 |

| ACI-0328 | ACCEPTED | [W24已接受包含只读核对](./ACI-0328.md) | codex@host |

| ACI-0329 | ACCEPTED | verification-release | [交接](ACI-0329.md) |

| ACI-0323 | AWAITING_VALIDATION | [录音后续补测与W04优先行动](./ACI-0323.md) | codex@host | 实施补测不替代独立/实体/Provider/runtime验收 |

| ACI-0330 | ACCEPTED | [已接受清单metadata激活](./ACI-0330.md) | codex@host |

| ACI-0331 | VALIDATED_CANDIDATE | [发布就绪与输入只读核对](./ACI-0331.md) | codex@host |

| ACI-0332 | ACCEPTED | [F01外部不可变接受原件返修](./ACI-0332.md) | codex@host |

| ACI-0333 | ACCEPTED | [控制后继版本与激活合同](./ACI-0333.md) | codex@host |

| ACI-0334 | ACCEPTED | [已接受控制后继metadata激活](./ACI-0334.md) | codex@host |

| ACI-0335 | ACCEPTED | [真实source外部原件包准备](./ACI-0335.md) | codex@host |

| ACI-0336 | ACCEPTED | [离线源码材料独立恢复](./ACI-0336.md) | codex@host |

| ACI-0337 | ACCEPTED | [真实remote main/CI/保护只读对账](./ACI-0337.md) | codex@host |

| ACI-0338 | ACCEPTED | [exact remote CI安全失败诊断](./ACI-0338.md) | codex@host |

| ACI-0339 | ACCEPTED | [exact remote CI安全失败诊断](./ACI-0339.md) | codex@host |

| ACI-0340 | ACCEPTED | [集中剩余CI返修](./ACI-0340.md) | codex@host |

| ACI-0341 | ACCEPTED | [CI后继完整接受盘点](./ACI-0341.md) | codex@host |

| ACI-0342 | ACCEPTED | [完整接受registry](./ACI-0342.md) | codex@host |

| ACI-0343 | ACCEPTED | verification-release | [激活与集成源码整包](ACI-0343.md) |

| ACI-0344 | ACCEPTED | verification-release | [激活与集成源码整包](ACI-0344.md) |

| ACI-0345 | ACCEPTED | verification-release | [实际受控PR与CI](ACI-0345.md) |

| ACI-0346 | ACCEPTED | verification-release | [main保护与合并前置](ACI-0346.md) |

| ACI-0347 | ACCEPTED | ai-copilot | [W11录音到期删除](ACI-0347.md) |

| ACI-0348 | ACCEPTED | [W11隐私后继完整接受纳入盘点](./ACI-0348.md) | codex@host |

| ACI-0349 | ACCEPTED | [W11隐私后继完整范围清单](./ACI-0349.md) | codex@host |

| ACI-0350 | ACCEPTED | [完整清单受控激活](./ACI-0350.md) | codex@host |

| ACI-0351 | ACCEPTED | [并发稳定性与精确源恢复](./ACI-0351.md) | codex@host |

| ACI-0352 | ACCEPTED | [已接受测试配置后继完整纳入盘点](./ACI-0352.md) | codex@host |

| ACI-0353 | ACCEPTED | [完整范围与恢复准备](./ACI-0353.md) | codex@host |

| ACI-0354 | ACCEPTED | [激活与本地工件验证](./ACI-0354.md) | codex@host |

| ACI-0355 | BLOCKED | codex@host | V1真实资料取得/既有药品核查/实体ASR准备 | [交接](ACI-0355.md) |

| ACI-0356 | AWAITING_VALIDATION | codex@host | W11采纳/空态/来源三项返修候选 | [交接](ACI-0356.md) |

| ACI-0357 | AWAITING_VALIDATION | codex@host | W11标准QR/采纳状态/超时后继 | [交接](ACI-0357.md) |

| ACI-0358 | AWAITING_VALIDATION | codex@host | W11手机presence/审计BUSY恢复/PC关闭状态 | [交接](ACI-0358.md) |


| ACI-0359 | AWAITING_VALIDATION | codex@host | W11 STOP/continuation/append successor | [handoff](ACI-0359.md) |

| ACI-0360 | AWAITING_VALIDATION | codex@host | W11分段来源/单按钮追加/麦克风准备/多轮合成复验 | [交接](ACI-0360.md) |

| ACI-0361 | AWAITING_VALIDATION | verification-release@independent | W11七项返修R2独立候选PASS；待人类门禁与授权测试站后继 | [交接](ACI-0361.md) |

| ACI-0362 R2 | PASS / AWAITING_HUMAN_GATE | codex@host + independent reviewer | ad377a6c空提炼占位与原文核对后继，未发布 | [交接](ACI-0362.md) |

| ACI-0362 发布 | TEST_SITE_PUBLISHED / INDEPENDENT_READBACK_PASS | codex@host + independent reviewer | ad377a6c前后端同步发布；74SQL历史字节兼容；待现场主诉复验 | [交接](ACI-0362.md) |

| ACI-0363 | W04官方全量诊断目录原件取得与核验 | [交接](ACI-0363.md) |

| ACI-0365 | AWAITING_VALIDATION | W04完整2022目录已找回，旧代码复用/43测试 | [交接](ACI-0365.md) |

- 2026-10-11T12:50:40.925Z | codex@host | ACI-0366 | W04接线准备AWAITING_VALIDATION；AP-036501来源接受，完整W04 PARTIAL | .agents/work-items/handoffs/ACI-0366.md

- 2026-10-11T13:27:39.824Z | codex@host | ACI-0367 | W04范围暂存/医师审核/审计软件AWAITING_VALIDATION | .agents/work-items/handoffs/ACI-0367.md


ACI-0368 | IN_PROGRESS | codex@host | W04正式确认来源字段拒绝前置 | .agents/work-items/handoffs/ACI-0368.md


ACI-0369 | IN_PROGRESS | codex@host | W04受控正式目录同版确认后端 | .agents/work-items/handoffs/ACI-0369.md

ACI-0370 | AWAITING_VALIDATION | codex@host | VR036901会签角色绑定返修 | .agents/work-items/handoffs/ACI-0370.md

ACI-0371 | AWAITING_VALIDATION | codex@host | 目录选择入口 | .agents/work-items/handoffs/ACI-0371.md


| [ACI-0374](./ACI-0374.md) | AWAITING_VALIDATION | codex@host | Issue6本地远端安全对账，PR8源交付/CI FAIL，待Muse |

- [ACI-0375](ACI-0375.md) - Pax facts and seven-document formatting successor; AWAITING_VALIDATION.

- ACI-0381：0374/0375固定原件与真实PG CI返修后继，AWAITING_VALIDATION。
