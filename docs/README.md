# 工程文档索引

状态约定：`BASELINE` 表示已冻结为首批开发边界；`DRAFT` 表示需要在对应阶段补充真实平台验证；`PLANNED` 表示尚未进入实现；`ASSESSMENT` 表示基于当前证据形成的治理快照，不产生实现或上线证明。

| 文档                                                                                                                       | 状态       | 说明                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [AI Clinic OS 诊所可交付计划（12–16 周）](../AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md)                             | BASELINE   | 当前交付范围、顺序与验收                                                                                                                                  |
| [00-MASTER-DEVELOPMENT-PLAN.md](./00-MASTER-DEVELOPMENT-PLAN.md)                                                           | BASELINE   | 主计划入口与校验值                                                                                                                                        |
| [01-SYSTEM-ARCHITECTURE.md](./01-SYSTEM-ARCHITECTURE.md)                                                                   | BASELINE   | 系统边界与首批运行单元                                                                                                                                    |
| [02-DATA-OWNERSHIP.md](./02-DATA-OWNERSHIP.md)                                                                             | BASELINE   | 双核心数据所有权                                                                                                                                          |
| [03-FHIR-DATA-MODEL.md](./03-FHIR-DATA-MODEL.md)                                                                           | DRAFT      | P0 FHIR 资源约束                                                                                                                                          |
| [04-ERPNEXT-DATA-MODEL.md](./04-ERPNEXT-DATA-MODEL.md)                                                                     | DRAFT      | P0 经营与库存模型                                                                                                                                         |
| [05-INTEGRATION-CONTRACT.md](./05-INTEGRATION-CONTRACT.md)                                                                 | BASELINE   | 同步信封、幂等与失败语义                                                                                                                                  |
| [06-KNOWLEDGE-ARCHITECTURE.md](./06-KNOWLEDGE-ARCHITECTURE.md)                                                             | BASELINE   | 知识域隔离与摄取边界                                                                                                                                      |
| [07-AI-CLINICAL-SAFETY.md](./07-AI-CLINICAL-SAFETY.md)                                                                     | BASELINE   | AI 行为红线                                                                                                                                               |
| [implementation_plan.md](./implementation_plan.md)                                                                         | DRAFT      | 用药知识数据源与 Phase 1–4 计划；不是 L4 已授权，不是知识库已填充                                                                                         |
| [31 用药推荐与安全执行计划](./31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md)                              | DRAFT      | 用药推荐与安全执行计划；ACI-0246 P1 准入矩阵不是试点/上线已签字，不是 PRODUCTION-READY；不是临床政策或生产启用授权                                        |
| [08-EVIDENCE-POLICY.md](./08-EVIDENCE-POLICY.md)                                                                           | BASELINE   | 证据可追溯规则                                                                                                                                            |
| [09-RBAC-PERMISSIONS.md](./09-RBAC-PERMISSIONS.md)                                                                         | BASELINE   | Stage 02 服务端权限基线                                                                                                                                   |
| [10-AUDIT-SPEC.md](./10-AUDIT-SPEC.md)                                                                                     | BASELINE   | 审计事件最小字段                                                                                                                                          |
| [ADR-034 远程 H5 临床录音采集](./adr/ADR-034-REMOTE-H5-CLINICAL-SCRIBE-CAPTURE.md)                                         | DRAFT      | ACI-0226 已授权实施；候选须 exact SHA 独立复核与 Android Edge 真机验收                                                                                    |
| [ADR-035 L4 用药方案候选](./adr/ADR-035-L4-MEDICATION-CANDIDATES.md)                                                       | Accepted   | 2026-09-17 所有者接受**软件切片**（ACI-0232 / WP-3.2；ACI-0233 / WP-3.3 替换硬编码卡片，仍不得标已通过）；中药包未会签、跨药种包未授权、不得标生产就绪    |
| [ADR-036 诊所医学类型配置](./adr/ADR-036-CLINIC-MEDICAL-PROFILE.md)                                                        | Accepted   | 2026-09-18 所有者接受 **WP-4.1 软件切片**（ACI-0234）；未配置不猜测中医系统；派生预设不可由客户端发明；中药包仍未会签；不是 WP-4.2、不是 PRODUCTION-READY |
| [ADR-037 诊所自有方剂录入](./adr/ADR-037-CLINIC-AUTHORED-FORMULA.md)                                                       | Accepted   | 2026-09-18 所有者接受 **WP-4.2 方剂录入软件切片**（ACI-0235）；药品信息修正与诊所级规则会签未做；不是 PRODUCTION-READY                                    |
| [ADR-038 官方基药公开身份摄取](./adr/ADR-038-OFFICIAL-NEDL-IDENTITY-INGEST.md)                                             | Accepted   | 2026-09-18 所有者接受 **WP-2.1 官方身份软件切片**（ACI-0236）；DRAFT-only，不是 794 种已填充，不是说明书正文，不是 PRODUCTION-READY                       |
| [15-DEPLOYMENT.md](./15-DEPLOYMENT.md)                                                                                     | DRAFT      | 本地开发与未来部署边界                                                                                                                                    |
| [15-SYNTHETIC-CLOUD-TEST-HOSTS.md](./15-SYNTHETIC-CLOUD-TEST-HOSTS.md)                                                     | DRAFT      | 两台合成测试云主机登录/维护入口；不是生产                                                                                                                 |
| [16-TEST-STRATEGY.md](./16-TEST-STRATEGY.md)                                                                               | BASELINE   | 分层测试与安全回归                                                                                                                                        |
| [17-CLINIC-TRAINING.md](./17-CLINIC-TRAINING.md)                                                                           | DRAFT      | 合成彩排用诊所培训；不是生产启用                                                                                                                          |
| [18-PAPER-CONTINUITY.md](./18-PAPER-CONTINUITY.md)                                                                         | DRAFT      | 系统不可写时的纸质/手工连续性；恢复后禁止静默覆盖                                                                                                         |
| [19-PILOT-MONITOR.md](./19-PILOT-MONITOR.md)                                                                               | DRAFT      | 限量试点监控信号表；不是试点已启动                                                                                                                        |
| [20-GO-LIVE-ROLLBACK.md](./20-GO-LIVE-ROLLBACK.md)                                                                         | DRAFT      | 第 13.2 节上线/回退决策包；不是正式上线                                                                                                                   |
| [21-OPS-ALERTING.md](./21-OPS-ALERTING.md)                                                                                 | DRAFT      | T-04 最小运营告警/值守/留存；不是生产监控已启用                                                                                                           |
| [22-OFFSITE-RESTORE.md](./22-OFFSITE-RESTORE.md)                                                                           | DRAFT      | T-05 上海加密备份隔离恢复；不是 COS/KMS 已装配                                                                                                            |
| [23-PRODUCTION-PLATFORM.md](./23-PRODUCTION-PLATFORM.md)                                                                   | DRAFT      | T-06 生产平台物料清单；不是 Compose 已装配、不是 PRODUCTION-READY                                                                                         |
| [24-HISTORICAL-IMPORT.md](./24-HISTORICAL-IMPORT.md)                                                                       | DRAFT      | T-07 空库起步历史导入闸；不是已授权真实迁移                                                                                                               |
| [25-FIELD-WALKTHROUGH.md](./25-FIELD-WALKTHROUGH.md)                                                                       | DRAFT      | T-08 现场走查目录；不是打印机 E2E                                                                                                                         |
| [26-LIVE-RELIABILITY.md](./26-LIVE-RELIABILITY.md)                                                                         | DRAFT      | T-09 live 注入目录；不是真实平台故障注入                                                                                                                  |
| [26-N3-PRE-PILOT-GATES-FIELD-PACK.md](./26-N3-PRE-PILOT-GATES-FIELD-PACK.md)                                               | DRAFT      | N3 试点前现场行动指南、5 类标准应急纸质单据、设备与告警登记表及 §13.1/§13.2 准入核查表；不是试点已启动、不是上线                                          |
| [27-RELEASE-SUPPLY-CHAIN.md](./27-RELEASE-SUPPLY-CHAIN.md)                                                                 | DRAFT      | T-10 发布工件目录；不是 PRODUCTION-READY                                                                                                                  |
| [28-DOCTOR-PILOT-REMEDIATION-PLAN.md](./28-DOCTOR-PILOT-REMEDIATION-PLAN.md)                                               | PLANNED    | 医生端真实试用问题的修复顺序、验收与真实试点门禁；R0/R1 治理候选不是运行时已迁完                                                                          |
| [governance/MULTI-AI-COLLABORATION-PROTOCOL.md](./governance/MULTI-AI-COLLABORATION-PROTOCOL.md)                           | BASELINE   | 多 AI 轮流开发总纲（在岗锁、防脱轨、评审分级、归档规范）                                                                                                  |
| [governance/INDEPENDENT-REVIEW-PROTOCOL.md](./governance/INDEPENDENT-REVIEW-PROTOCOL.md)                                   | BASELINE   | 非实施者独立复核操作规范与标准流程（核心原则、七步法与指令模板）                                                                                          |
| [governance/HANDOFF-PROTOCOL.md](./governance/HANDOFF-PROTOCOL.md)                                                         | BASELINE   | 三层交接协议与执行 AI 身份                                                                                                                                |
| [governance/NEXT-TASK-ROADMAP.md](./governance/NEXT-TASK-ROADMAP.md)                                                       | BASELINE   | 下一步任务推荐顺序                                                                                                                                        |
| [governance/PROJECT-PROGRESS-AND-REMAINING-WORK.md](./governance/PROJECT-PROGRESS-AND-REMAINING-WORK.md)                   | ASSESSMENT | 当前项目证据等级、未完成执行清单与禁止重复建设项                                                                                                          |
| [governance/PROJECT-COMPLETION-AND-GO-LIVE-REPORT-PROMPT.md](./governance/PROJECT-COMPLETION-AND-GO-LIVE-REPORT-PROMPT.md) | DRAFT      | 面向 AI 的项目真实完成度与生产上线评估提示词；不是项目状态报告或上线批准                                                                                  |
| [生产上线汇总评估（2026-09-19）](./governance/PROJECT-COMPLETION-AND-GO-LIVE-CONSOLIDATED-ASSESSMENT-2026-09-19.md)        | ASSESSMENT | 三份独立报告与当前仓库实测的汇总；`GO_LIVE_WITHHELD`；不是上线批准                                                                                        |
| [生产上线助手 Agent](./governance/PRODUCTION-GO-LIVE-ASSISTANT-AGENT.md)                                                   | DRAFT      | 跨 AI 通用的上线导航提示词；每次按当前证据选择最早未关闭门禁，不代替人类签字或生产授权                                                                    |
| [全系统缺口修复与受控上线执行计划（2026-10-05）](./governance/CLINIC-REMEDIATION-EXECUTION-PLAN-2026-10-05.md)             | DRAFT      | 所有者要求的修复顺序、六个药品录入入口、货位、跨系统验收与旧版清理边界；不是实施、部署或解除上线门禁证明                                                  |
| [R0 全系统范围与公网运行态证据归一（2026-10-06）](./governance/CLINIC-R0-EVIDENCE-RECONCILIATION-2026-10-06.md)            | ASSESSMENT | 48 项逐行账本差异、六个录入入口、线上静态包与主机只读核验；实施者候选，待独立复核，不是生产验收                                                           |
| [药品导入候选复核与失败关闭返修（2026-10-06）](./governance/DRUG-IMPORT-REVIEW-2026-10-06.md)                              | ASSESSMENT | 模拟 ERP 写入与自动映射阻断、15/14 本地复现范围、本地返修和待独立复核；不是生产验收                                                                       |
| [governance/HUMAN-DECISION-PACK-D01-D02-D04.md](./governance/HUMAN-DECISION-PACK-D01-D02-D04.md)                           | DRAFT      | D-01～D-07 唯一入口；禁止再拆分文件；不是上线                                                                                                             |
| [governance/D02-PRODUCTION-DESIGN-DRAFT.md](./governance/D02-PRODUCTION-DESIGN-DRAFT.md)                                   | DRAFT      | D-02 运维模型已冻结；部署与 DNS 仍锁闭                                                                                                                    |
| [ADR-INDEX.md](./adr/ADR-INDEX.md)                                                                                         | PROPOSED   | Stage 02 决策治理索引                                                                                                                                     |

## 视觉 UI 设计 Agent

| 文档                                                         | 状态  | 说明                                                                                                                              |
| ------------------------------------------------------------ | ----- | --------------------------------------------------------------------------------------------------------------------------------- |
| [视觉 UI 设计 Agent](./governance/VISUAL-UI-DESIGN-AGENT.md) | DRAFT | 跨 AI 通用提示词；以真实浏览器截图盘点员工端、提出整体改版方向，方向获所有者确认后才按工单分批实施；不是已完成视觉巡检或已修改 UI |

Codex 本机调用入口为 `$clinic-visual-ui-designer`。它不改变下列 V2 执行规范的当前地位；新改版方向须先获所有者确认并同步更新相冲突的依据。

## 所有者指定的融合版 V2 全量 UI 还原

| 文档                                                               | 状态    | 说明                                                                                                                      |
| ------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Cursor 融合版 V2 执行规范](../CURSOR-FIGMA-V2-EXECUTION-SPEC.md)  | PLANNED | 2026-09-14 所有者指定全部员工端 UI 还原；设计读取、真实功能保留、逐屏验收、独立复核与预览站发布契约，不是已实现或发布证明 |
| [融合版 V2 覆盖台账](./governance/FIGMA-V2-COVERAGE.csv)           | DRAFT   | 00～43 双向映射；节点属性未全部实读；不得把盘点条目数当已完成页面数                                                       |
| [融合版 V2 设计快照](./governance/FIGMA-V2-DESIGN-SNAPSHOT.md)     | DRAFT   | 本轮实际读取证据；Figma 版本 ID 未取得；04 截图哈希已记录                                                                 |
| [融合版 V2 运行时清单](./governance/FIGMA-V2-RUNTIME-INVENTORY.md) | DRAFT   | 员工端路由/导航/对话框/认证状态盘点；不是视觉验收                                                                         |
| [融合版 V2 能力缺口](./governance/FIGMA-V2-GAPS.md)                | DRAFT   | 设计有而能力缺、第三方边界与读取阻塞；不得与样式未完成混为一谈                                                            |

Doctor Workspace、TCM、Pharmacy、Patient MiniApp 的详细产品规格会在对应 P0/P1 切片开始前创建，避免先写无实现约束的空文档。

## 医生工作台优化设计输入

| 文档                                                                                                            | 状态  | 说明                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [医生工作台 UI、接诊动线与处方简化优化方案](./29-DOCTOR-WORKSPACE-UX-OPTIMIZATION-PLAN.md)                      | DRAFT | 2026-09-14 所有者要求的竞品与当前代码研究；U0～U5 执行切片、数据/签署一致性、处方发药分区和验收矩阵；不是实施或发布证明，不覆盖现行临床门禁与 V2 设计来源 |
| [医生工作台临床实操走查与病历处方一体化重构方案](./30-DOCTOR-WORKSPACE-CLINICAL-WALKTHROUGH-AND-UX-REVISION.md) | DRAFT | 2026-09-15 医生视角全流程实测走查；SOAP Tab 割裂/处方孤岛深度剖析、黄金双栏一体化重构布局与极速开方设计                                                   |
| [用药推荐与安全检查落地执行计划](./31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md)              | DRAFT | Phase 0–6 门禁剧本；ACI-0244 只验收 T1 方剂展开与未会签失败关闭，不是中药已会签，不是 PRODUCTION-READY                                                    |

## 药品导入返修实施与签收上线

| 文档                                                                                              | 状态        | 说明                                                                      |
| ------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------- |
| [基层诊所药品导入返修](governance/DRUG-IMPORT-IMPLEMENTATION-2026-10-07.md)                       | ACCEPTED    | 原生 ERP/独立 PostgreSQL、受控浏览器证据与输入限制；实施者候选已通过复核  |
| [独立技术复核报告](governance/DRUG-IMPORT-VALIDATION-REPORT-2026-10-07.md)                        | PASS        | 由 `antigravity@host` 独立复核通过，定向测试、全量检查与负例全绿          |
| [所有者签收与现场上线冻结记录](governance/DRUG-IMPORT-OWNER-ACCEPTANCE-AND-GO-LIVE-2026-10-07.md) | AP-APPROVED | 所有者明确授权签收与现场上线（AP-DRUG-IMPORT-20261007），基线已冻结防误改 |

## 2026-10-08 ACI-0317软件后继

ACI-0316/W02已按直接指令登记AP-031601；ACI-0317/W03软件后继见 [返修说明](governance/ACI-0317-PLATFORM-IDENTITY-REPAIR.md)，待独立复核，非生产通过。

## ACI-0319 W07 当前后继

W03 与 W05 已按所有者直接指令分别登记 AP-031701 与 AP-031801；精确软件版本已接受，实际环境门禁保留。

| 文档                                                                                        | 状态  | 说明                                                                     |
| ------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------ |
| [ACI-0319 W07 医师显示与今日板恢复](./governance/ACI-0319-STAFF-DISPLAY-AND-TODAY-BOARD.md) | DRAFT | 隔离实施者测试候选；其他AI独立复核、所有者签收及真实Dex/FHIR验证待执行。 |

## ACI-0320 W11 数据库与设备后继

| 文档                                                                         | 状态  | 说明                                                    |
| ---------------------------------------------------------------------------- | ----- | ------------------------------------------------------- |
| [W11软件后继与未验证矩阵](./governance/ACI-0320-SCRIBE-BINDING-SUCCESSOR.md) | DRAFT | 实际隔离PG回归及两处投影修复，待其他AI，完整W11不结案。 |

| [W11手机停止确认与上传返修](./governance/ACI-0321-SCRIBE-STOP-UPLOAD-REPAIR.md) | DRAFT | ACI-0321软件后继，前端46/后端143受控回归；待累计独立复核，实体零分片根因未确认。 |

| [W04官方目录来源预览](./governance/ACI-0324-W04-DIAGNOSIS-SOURCE-PREVIEW.md) | DRAFT | 全量来源解析与Integration DRAFT合同已实现；现行2022原件/使用条件/纳入和FHIR确认接线仍未完成。 |

| [W04诊断原确认回读后继](./governance/ACI-0325-W04-DIAGNOSIS-READBACK.md) | DRAFT | 精确原结果、显式原键恢复及切就诊隔离软件自测；独立复核待，完整W04未通过。 |

## ACI-0326 W04来源前置核查后继

ACI-0325软件已按VR-032501/AP-032501签收并冻结原caaef665候选，发布仍待B1门禁。ACI-0326见 [来源核查](./governance/ACI-0326-W04-SOURCE-PREFLIGHT.md)（DRAFT/待独立复核）：实际医院2022发布XLSX主目录37289条与2021全部相同，不能证明2022汇总版。正式2022原件、使用/医师纳入及真实FHIR仍缺，完整W04 PARTIAL，不越W06。

## ACI-0326签收与ACI-0322/W12执行

AP-032601签收W04来源核查（非现行目录/完整W04）；官方原件处于外部等待，依ACI-0323路线执行已READY的ACI-0322。见 [W12来源核查](./governance/ACI-0322-W12-SOURCE-AUDIT.md)（DRAFT/待独立复核）：4来源边界反例未修复，2控制PASS，既有83项回归PASS；许可包/原件/产品映射/医师纳入仍缺。完整W12 PARTIAL，不解除W13/W16依赖，GO_LIVE_WITHHELD。

| [ACI-0327 来源边界F01-F04软件返修](./governance/ACI-0327-KNOWLEDGE-PROVENANCE-REPAIR.md) | DRAFT | 来源/许可/原件/产品与独立审核门禁，实施自测后继；待独立复核与所有者接受 |

## ACI-0327软件签收与ACI-0328发布前对账

AP-032701/freeze绑定273f5263；完整W12仍PARTIAL。见[已接受包含核对](./governance/ACI-0328-ACCEPTED-INCLUSION-PREFLIGHT.md)（DRAFT/待独立复核）：859原路径和14新增可溯源，W02实际拒绝未登记后继；不称发布通过。

## ACI-0328签收与ACI-0329版本化清单

AP-032801签收ea7740bc只读前置。见[版本化接受清单](./governance/ACI-0329-VERSIONED-ACCEPTED-SCOPE.md)（DRAFT/待独立复核）：873业务路径/20必交项、原件保管、实际入口接线。新门禁未接受前不激活，不部署。

## ACI-0329签收与ACI-0330受控清单激活

AP-032901接受原8211e07b软件门禁，旧记录保留；[受控metadata激活](./governance/ACI-0330-ACCEPTED-SCOPE-ACTIVATION.md)为DRAFT后继，仅本地来源合同，正式构建/发布/临床及运行门禁另行满足。

## ACI-0330签收与ACI-0331发布前置核对

AP-033001接受原c4a6ca63 metadata；[发布就绪只读核对](./governance/ACI-0331-RELEASE-READINESS-PREFLIGHT.md)（DRAFT/待独立复核）列B1七阻断及F01接受原件可达性缺口。只读交付通过不代表F01修复或构建/生产就绪。

## ACI-0332 F01控制后继返修

[外部接受原件保管合同](./governance/ACI-0332-SOURCE-ACCEPTANCE-CUSTODY-REPAIR.md)（DRAFT/待独立复核）将签收原件与干净源码分离，签名绑定raw清单；0331保持只读历史与未签收。新控制不得借旧AP启用，生产门禁保持。

## ACI-0332签收与ACI-0333控制后继合同

AP-033201冻结cc489b4d F01软件；[selector2控制版本链](./governance/ACI-0333-CONTROL-SCOPE-SUCCESSOR.md)（DRAFT/待独立复核）保留原20/873，历史和新控制义务不漏，新合同未接受不激活、不上线。

## ACI-0333签收与ACI-0334控制metadata激活

AP-033301冻结d1fd6102合同；[已接受控制激活metadata](./governance/ACI-0334-CONTROL-SCOPE-ACTIVATION.md)（DRAFT/待独立复核）来源23/873/160保持，实际no_deploy门禁PASS。不是正式构建或生产就绪，B1/临床及运行门禁保留。

## ACI-0334签收与ACI-0335真实source原件准备

AP-033401冻结e5cb365b来源metadata；[真实外部原件包准备](./governance/ACI-0335-REAL-SOURCE-CUSTODY-PREPARATION.md)（DRAFT/待独立复核）4份真实原件/index/本地POSIX与干净exact回读通过，缺真实部署签名保持拒绝，未构建或上线。

## ACI-0335签收与ACI-0336离线材料恢复

AP-033501冻结b57ce928；[自包含源码/接受材料恢复](./governance/ACI-0336-OFFLINE-SOURCE-RESTORE.md)（DRAFT/待独立复核）约28.4MiB/19冻refs在无alternates新repo恢复same exact源/原件，150通过。不是生产DB/backup restore或构建部署验收。

## ACI-0336签收与ACI-0337真实remote对账

AP-033601冻结8569源材料恢复；[远端main/CI/保护只读对账](./governance/ACI-0337-REMOTE-CI-READONLY-RECONCILIATION.md)（DRAFT/待独立复核）实际main业务77缺/89异、控制24缺/12异，release工作流缺/CI失败/保护403未核验，不推送合并或上线。

## ACI-0337签收与ACI-0338安全CI诊断

AP-033701冻结adbd真实remote差异记录；[精确main失败诊断](./governance/ACI-0338-REMOTE-CI-SAFE-DIAGNOSIS.md)（DRAFT/待独立复核）真实日志与同版本formatter复现10路径/exit1，三个静态项通过。下一新后继格式返修/受控集成，不认定CI已绿。

## ACI-0338签收与ACI-0339精确版式返修

AP-033801冻结224957诊断；[十文件后继版式返修](./governance/ACI-0339-PRECISE-FORMAT-REMEDIATION.md)（DRAFT/待独立复核）。目标十文件通过，JSON/MD/TS语义保留；24域测试和150合同通过。全库formatter遗留20文件仍阻断，新后继待复核，未认定完整CI绿色。

## ACI-0339签收与ACI-0340集中CI返修

AP-033901签收d64da298；[集中剩余CI返修](./governance/ACI-0340-COMPLETE-CI-REMEDIATION.md)（DRAFT/一次待独立复核）：20格式/冻结历史lint守卫/来源loader与fixture返修，2327测试和161合同/本地build通过。77真实边界测试未执行，发布scope待本批次接受纳入，未部署。

## ACI-0340签收与ACI-0341后继接受盘点

AP-034001签收c37fdf8；[完整接受盘点](./governance/ACI-0341-ACCEPTED-SUCCESSOR-INVENTORY.md)（DRAFT/待独立复核）保留23接受与30必交、875业务/163控制及原件。不激活旧selector，现有scope门禁仍拒绝新路径；remoteCI与生产门禁保持。

## ACI-0341签收与ACI-0342完整范围清单

AP-034101接受ef1dfe5b原inventory；[完整接受registry](./governance/ACI-0342-COMPLETE-ACCEPTED-SCOPE.md)（DRAFT/待独立复核）24版本/32义务/875业务/163控制，真实scope预检PASS；新registry activation=null、发布gate拒绝，未构建部署。

## ACI-0342签收与ACI-0343整包准备

AP-034201接受e59dceb5完整registry；[范围激活与干净源码整包](./governance/ACI-0343-INTEGRATED-SOURCE-PREPARATION.md)（DRAFT/实施中）集中完成受控激活、本地verify与离线恢复、全需求就绪核对；非生产发布。

## ACI-0343签收与ACI-0344实际主线CI前置

AP-034301接受c620整包；[实际主线与PR-CI集成前置](./governance/ACI-0344-REMOTE-CI-INTEGRATION-PREFLIGHT.md)（DRAFT/实施中），只读remote并在隔离后继预检，保留全部已接受版本；具体remote操作另授权。

## ACI-0344签收与ACI-0345实际远端PR-CI

AP034401签收b131；[实际受控远端PR-CI](./governance/ACI-0345-CONTROLLED-REMOTE-PR-CI.md)（DRAFT）按冻结方案精确发布已接受源码及原27ref，draft PR与真实CI回读，合并/部署保留门禁。

## ACI-0345签收与ACI-0346 main保护

AP034501签收9b执行回执；[main保护与合并前置](./governance/ACI-0346-MAIN-PROTECTION-MERGE-PREFLIGHT.md)（DRAFT）核管理员权限/规则强制/403根因与PR/CI，实际合并与生产门禁分别满足。

## ACI-0347 建设阶段继续开发与W11录音到期删除

[开发路由与真实PG返修](./governance/ACI-0347-DEVELOPMENT-CONTINUATION-AND-SCRIBE-RETENTION.md)（DRAFT / TESTED / 待独立复核）：owner明确不买Pro、托管付费保护后期需要再上；不阻断当前软件开发。实际新增录音到期删除PG17与原绑定PG10通过，SQL参数类型故障最小返修；实体手机/ASR/正式运行尚未验证，完整W11 PARTIAL、GO_LIVE_WITHHELD。

## ACI-0347签收与ACI-0348隐私后继纳入

AP034701接受313；[完整接受纳入盘点及Pro可选路线](./governance/ACI-0348-SCRIBE-SUCCESSOR-INCLUSION.md)（DRAFT / LOCAL_INVENTORY_TESTED / 待独立复核）保存30真实接受/37必交/876业务/163控制与203原件引用。GitHub Pro OPTIONAL_NOT_A_GATE，不能阻断开发、测试、交付或发布流程；托管保护不虚称已安装，临床安全与具体发布授权保持。旧selector/registry不改，新盘点接受后按既有合同生成后继。

## ACI-0348签收与ACI-0349完整范围清单

AP034801签收唯一R2；[W11隐私后继完整范围清单](./governance/ACI-0349-SCRIBE-ACCEPTED-SCOPE.md)（DRAFT / SOURCE_PREFLIGHT_TESTED / 待独立复核）31真实接受/39义务/876业务及190原件，163控制保持。仅隔离selector注册activation=null，新清单自己的独立接受后才可后继激活，非上线。GitHub Pro OPTIONAL_NOT_A_GATE继续有效。

## ACI-0349签收与ACI-0350受控激活

AP034901签收精确b7；[完整清单受控激活与就绪核对](./governance/ACI-0350-SCRIBE-SCOPE-ACTIVATION.md)（DRAFT / LOCAL_SOURCE_TESTED / 待独立复核），本清单自身AP激活39必交/876业务、保持163控制/190原件/旧接受链；全30任务/8批次不抬级。仅本地源通过，非上线，GitHub Pro可选非门禁。

## ACI-0350签收与ACI-0351精确源构建

AP035001接受exact0eec；[精确已接受源本地构建与离线恢复](./governance/ACI-0351-EXACT-SOURCE-BUILD-AND-RESTORE.md)（DRAFT / LOCAL_BUILD_SOURCE_RESTORE_TESTED / 待独立复核）原接受源默认verify两次FAIL保留；仅新后继dev worker上限2的原完整verify PASS与实际产物/迁移绑定、外置真实AP保管和离线恢复验证；首次UI超时FAIL及94skip保留，非正式镜像或生产DB恢复，Pro可选非门禁。

## ACI-0351签收与ACI-0352测试配置后继纳入

AP035101接受exact575；[完整接受纳入盘点](./governance/ACI-0352-TEST-SUCCESSOR-INCLUSION.md)（DRAFT / LOCAL_INVENTORY_TESTED / 待独立复核）绑定34接受/41义务/876业务/163控制/234原件，旧selector/registry不改。GitHub Pro OPTIONAL_NOT_A_GATE，临床安全与具体发布授权保持。

## ACI-0352签收与ACI-0353完整范围及恢复准备

AP035201接受exact c448；[完整注册表、就绪核对与离线证据恢复准备](./governance/ACI-0353-COMPLETE-SCOPE-AND-RESTORE-PREPARATION.md)（DRAFT / AWAITING_VALIDATION），35接受43必交876业务163控制、原件保管/真实拒绝/30任务8批次/本地离线恢复一起完成；新registry activation=null，需自身独立接受，不是生产授权。

## ACI-0353签收与ACI-0354集中激活及工件验证

AP035301接受exact12b9；[受控激活与完整本地构建工件验证](./governance/ACI-0354-ACTIVATION-AND-LOCAL-ARTIFACT-VERIFICATION.md)（DRAFT / LOCAL_FULL_VERIFY_BUILD_ARTIFACT_RESTORE_TESTED / AWAITING_VALIDATION）仅隔离激活43必交876业务、集中fresh完整verify/build与实际编译产物/73迁移绑定及离线恢复；新后继独立接受未完成，非生产授权。

- [ACI-0355 V1诊断/药品资料取得与设备ASR验证准备](governance/ACI-0355-V1-CONTINUATION.md) — `DRAFT`；AP035401仅本地范围，现行全量目录未取得，真实原件逐项核验，整方案和设备/ASR未完成。

- [ACI-0356 W11采纳回填、空状态与来源文案返修](governance/ACI-0356-SCRIBE-ADOPTION-REPAIR.md) — `DRAFT`；VR035501三项后继候选，实施自测不等于独立验收。

- [ACI-0357 W11标准二维码、采纳状态与超时重试后继](governance/ACI-0357-SCRIBE-QR-STATE-TIMEOUT-REPAIR.md) — `DRAFT`；旧VR035601阻断保留，新候选待独立复核和实机。

## 2026-10-10 ACI-0358 W11录音presence后继

[手机presence与BUSY恢复](./governance/ACI-0358-SCRIBE-PRESENCE-RECOVERY.md)为IMPLEMENTED/TESTED候选，待独立复核与实体运行矩阵，非整体/生产验收。

- [ACI-0359 W11停止冲突与续问诊追加](governance/ACI-0359-SCRIBE-CONTINUATION.md) — DRAFT；现场脱敏证据、先红后绿软件后继，待独立复核/实机，未发布。

- [ACI-0360 分段续问诊短流程与多轮合成走查](governance/ACI-0360-SCRIBE-SIMPLE-FLOW.md) — DRAFT；持久分段来源、单按钮追加、麦克风准备与故障恢复；待独立复核/实机，未发布。

- [ACI-0361 七项现场录音与接诊流程返修](governance/ACI-0361-FIELD-FLOW-REPAIR.md) — DRAFT；心跳/命令隔离、状态/扫码、旧接诊与历史提炼、只读回填/既有补正入口；待新exact独立复核后按owner授权更新测试站。

- [ACI-0362 空提炼与原文核对返修](governance/ACI-0362-EMPTY-SCRIBE-DRAFT-REPAIR.md) — DRAFT；空结果失败关闭、UNKNOWN来源、显式转写核对与提炼重试；新exact独立复核及owner门禁待完成。

## ACI-0362签收与ACI-0363来源前置

AP-036201已签收ad377a6c/VR-036202当前W11软件与测试站版本，owner直接确认现场复核；[W04官方完整目录来源核验](governance/ACI-0363-W04-OFFICIAL-CATALOG-SOURCE.md)为DRAFT/BLOCKED_SOURCE_ORIGINAL，未接临床目录或越W06，GO_LIVE_WITHHELD。

## ACI-0365 W04完整2022来源后继

[2022原件恢复及既有解析复用](governance/ACI-0365-W04-2022-SOURCE-SUCCESSOR.md)为DRAFT/AWAITING_VALIDATION；完整35867行已取得并核对，旧0363未取得记录保留历史。正式目录、医师确认和W06依赖不抬级。

## ACI-0365来源签收与ACI-0366接线准备

AP-036501接受ee2b5029完整2022 DRAFT预览；[W04运行接线差异准备](governance/ACI-0366-W04-RUNTIME-PREFLIGHT.md)（DRAFT/待独立复核）复用旧版本维护与已取得资料，仅核实际scope/审核/审计/Condition差异。完整W04 PARTIAL，目录未激活，GO_LIVE_WITHHELD。

## ACI-0367 W04范围暂存与审核软件后继

[诊所范围STAGED/显式医师审核/事务审计](governance/ACI-0367-W04-SCOPED-STAGING.md)（DRAFT/AWAITING_VALIDATION）已实施自测，复用已签收来源与现有代码。正式目录不可用、Condition后继及真实医师/使用依据待证，完整W04 PARTIAL。

ACI-0368 W04正式确认来源字段拒绝与医师材料核查：DRAFT / IN_PROGRESS；见governance/ACI-0368-W04-CONDITION-SOURCE-GUARD.md。

[ACI-0369 W04受控同版目录检索与诊断确认](./governance/ACI-0369-W04-FORMAL-CATALOG-BINDING.md)：DRAFT软件后继；复用0365/0367/0368，真实启用/完整W04仍待。

[ACI-0370目录会签角色返修](governance/ACI-0370-W04-COSIGN-ROLE-REPAIR.md)：DRAFT，VR036901 FAIL返修，新后继待独立复验。

[ACI-0371医生工作台目录选择](governance/ACI-0371-W04-WORKSPACE-CATALOG.md)：DRAFT/IN_PROGRESS；前驱AP037001已接受，新UI独立复核另行。

[ACI-0372真实FHIR联调准备](governance/ACI-0372-W04-FHIR-PREFLIGHT.md)：DRAFT，AP037101已接受工作台软件；材料/本地环境未齐，真实FHIR不执行。

[ACI0373账号材料草稿/UI](governance/ACI-0373-MATERIAL-DRAFTS-AND-UI.md)与[ADR049](adr/ADR-049-DIAGNOSIS-MATERIAL-DRAFT-INTAKE.md)：DRAFT，新软件不能代替真实核验。

## ACI-0377 本地/GitHub收口与协作状态

[统一协调状态](./governance/ACI-0377-COORDINATION-AND-CLOSEOUT.md)为ASSESSMENT；0373软件AP037301接受与原VR/raw保管，不是临床或发布接受。协作总纲owner补充沿用单锁和增量去重；0377治理增量待独立审核。

[ACI-0378格式与完整范围前置](./governance/ACI-0378-FORMAT-AND-SCOPE-PREFLIGHT.md)：DRAFT / AWAITING_VALIDATION；五继承文档格式后继、937业务/44接受/53必交盘点，50路径接受见证查缺，未激活/发布。

[ACI-0379 CI与范围修复](./governance/ACI-0379-CI-AND-SCOPE-REPAIR.md)：DRAFT / AWAITING_VALIDATION；修复原件/真PG与0373原格式，50累积范围交复核。

## ACI0373至0379 owner签收收口

- [ACI0373至0379收口](governance/ACI-0373-0379-OWNER-CLOSEOUT.md)：DRAFT执行记录；AP037901接受0379软件与字节见证，原Release与临床门禁保留；无merge/deploy。

- [ACI-0377/0378 owner签收](./governance/ACI-0377-0378-OWNER-ACCEPTANCE.md)：ACCEPTED_GOVERNANCE / RELEASE_PENDING；Cursor VR037801原件保管，0374/0375原条件由ACI0381继续返修。

- [ACI-0382范围接受证据与注册表准备](./governance/ACI-0382-SCOPE-EVIDENCE-AND-REGISTRY-PREPARATION.md)：DRAFT/AWAITING_VALIDATION，50补充pin/937业务/60必交；AP030501与VR030504校正待独立/owner，未激活发布范围。

- [ACI-0383正式注册表候选](./governance/ACI-0383-FORMAL-SCOPE-REGISTRY.md)：AP038201已签收准备范围；新3.0合同绑定937业务/172控制/61必交，自身待独立与owner接受，历史主体争议/未签校正及Release/临床门禁保持。

- [ACI-0384受控CI前置入口与用药状态](./governance/ACI-0384-RELEASE-ENTRY-AND-MEDICATION-STATUS.md)：AP038301适用签收，追加入口保留旧检查并严格阻断；线上有候选入口代码，真实推荐/认证会话未验证，无临床启用/部署。

- [ACI-0385发布入口自身签收识别返修](./governance/ACI-0385-ENTRY-ACCEPTANCE-REPAIR.md)：DRAFT / AWAITING_VALIDATION；384限定签收已记录，385新后继移除已满足签收缺项，历史/selector/Release继续阻断。

- [ACI-0386 V1既有实现复用与全工单闭环边界](./governance/ACI-0386-V1-REUSE-AND-CLOSURE-BOUNDARY.md)：DRAFT / AWAITING_VALIDATION；全30卡/55发现/57scope/8批次、255原工单和902治理原件/52source锚点固定，原实现复用、全范围闭环保持；不是整系统PASS。

- [ACI-0387原0305校正与发布前置接线](./governance/ACI-0387-HISTORICAL-CORRECTION-ENTRY.md)：DRAFT / AWAITING_VALIDATION；AP038601观察签收、owner另纸校正记录已追加；软件70自测PASS待独立，新接线/selector/实际Release与临床保持门禁。

- [ACI-0388正式scope与控制版本兼容](./governance/ACI-0388-FORMAL-SCOPE-COMPATIBILITY.md)：DRAFT / AWAITING_VALIDATION；AP038701签收、216自测，新v3实际源937/66核对通过；隔离selector null、388独立/owner与actualRelease/临床保持门禁。

- [ACI-0389已接受正式scope本地metadata接线](./governance/ACI-0389-FORMAL-SCOPE-METADATA-ACTIVATION.md)：DRAFT / AWAITING_VALIDATION；AP038801签收388全51兼容软件与本地selector，真实source scope66/937PASS，新metadata待独立；实际Release/临床保持门禁。

- [ACI-0390 W12实际采购产品整理](./governance/ACI-0390-W12-ACTUAL-PRODUCT-INTAKE.md)：DRAFT / AWAITING_VALIDATION；两实际原件32行→31候选，本地Excel全量回比通过；实际产品输入已取得，完整说明书/使用依据/本人纳入/ERP映射未通过，原W04材料状态保持。

- [ACI-0391 W12实际ERP编码与来源核对](./governance/ACI-0391-W12-ERP-AND-SOURCE-RECONCILIATION.md)：DRAFT / AWAITING_VALIDATION；actualERP GET15/目录16，31中15原code复用、16未找到安全草稿、31临床绑定0；不由医生填技术码，原件/许可/本人纳入及实际业务确认未齐。

- [ACI-0392 W12现有建档合同与单位依据](./governance/ACI-0392-W12-EXISTING-INTAKE-AND-UNIT-CONTRACT.md)：DRAFT / AWAITING_VALIDATION；actual15商品UOM仅本包装1:1，现有31字段/拒绝与中央单位缺口核证，0正式写入。

- [ACI-0393动态拆零与包装来源](./governance/ACI-0393-W12-PACKAGE-OBSERVATION-DRAFTS.md)：DRAFT / AWAITING_VALIDATION；原31包装10明确/17上下文/4owner事实候选，18离线测试，3旧库存循环小数问题待软件后继；0正式建档/映射/临床启用。

- [ACI-0394可信ERP单位版本与映射漂移门禁](./governance/ACI-0394-ERP-UNIT-VERSION-AND-MAPPING-GUARD.md)：DRAFT / AWAITING_VALIDATION；隔离九源路径内容版本/basis GET/PUT再读/dispense drift守卫，161本地mock合同；0真实单位表登记/库存迁移或临床启用。

- [ACI-0395单位依据前端与视觉走查](./governance/ACI-0395-UNIT-BASIS-UI-AND-VISUAL-QA.md)：DRAFT / AWAITING_VALIDATION；5前端路径、74合同与6视口字号组合合成截图，真实ERP/完整E2E/发布未验。

- [ACI-0396映射跨刷新保护与UI连续性](./governance/ACI-0396-MAPPING-RELOAD-GUARD-AND-UI-CONTINUITY.md)：DRAFT / AWAITING_VALIDATION；隔离7前端源、99合同与最终正常/恢复12组合和异常合成图；不含跨tab/持久server回执或真实平台/发布。

- ACI-0396 R1：原VR-039601 FAIL保持；未发送且无标记失败提示/同页重试后继，106合同与17合成图自验，DRAFT / AWAITING_VALIDATION。见既有396治理文档与R1复核入口。

- [ACI-0397库存基准前置](./governance/ACI-0397-W12-INVENTORY-BASIS-PREFLIGHT.md)：DRAFT / AWAITING_VALIDATION；3Item/3SLE/3Bin GET200、部署16.32.0单位保护源码原字节、3精确DRAFT计划/5tests含24对抗；不称无历史/迁移或临床启用。

- [ACI0398原生历史证据](./governance/ACI-0398-W12-NATIVE-HISTORY-EVIDENCE.md)：DRAFT / AWAITING_VALIDATION；3native GET与仅未取消历史含义、版本init/源码7raw切片/可定位采集器及owner3实物一致事实；不解除全历史/订单/库存或临床门禁。

- [ACI0399历史与预留覆盖](./governance/ACI-0399-W12-HISTORY-RESERVATION-COVERAGE.md)：DRAFT/AWAITING_VALIDATION；45GET七类可见0、权限及日期/取消报表限制，不作完整清除。

- [ACI0400原生读权限与公司核证](./governance/ACI-0400-W12-READ-PERMISSION-COMPANY-PROOF.md)：DRAFT/AWAITING_VALIDATION；21GET19成功2脚本403、权限限制和公司配置观测，非完整清权。

- [ACI0401权限补件入口前置](./governance/ACI-0401-W12-PERMISSION-COMPLETION-PREFLIGHT.md)：DRAFT/BLOCKED；0400签收、login入口前置，未执行管理员补件。

- [ACI0401 R1既有管理员只读配置](./governance/ACI-0401-W12-PERMISSION-COMPLETION-PREFLIGHT.md)：DRAFT/AWAITING_VALIDATION；原BLOCKED前置后继，原权限/cache完整性限制保持。

- [ACI0402运行版本来源核证](./governance/ACI-0402-W12-ERP-RUNTIME-SOURCE-BINDING.md)：DRAFT/BLOCKED；401已签收，402采集准备/SSHbanner阻断，未取得当前image/Git/source原件。

- [ACI0402 R1运行来源观测](./governance/ACI-0402-W12-ERP-RUNTIME-SOURCE-BINDING.md)：DRAFT/AWAITING_VALIDATION；17当前raw与前次相同/三版本声明一致，三Git metadata缺失，旧blocked为历史。

- [ACI0403原库存身份读权限](./governance/ACI-0403-W12-INVENTORY-NATIVE-READ-PERMISSION.md)：DRAFT/AWAITING_VALIDATION；原Inventory14GET200，三Item原生read谓词一致，完整cache/history门禁保持。

- [ACI0404通用read/select与配置范围](./governance/ACI-0404-W12-NATIVE-DOCTYPE-READ-SELECT-SCOPE.md)：DRAFT/AWAITING_VALIDATION；十类判定九true一false、配置关联相同，非全历史/query/cache许可。

- [ACI0405精确Item查询正控制](./governance/ACI-0405-W12-ITEM-QUERY-POSITIVE-CONTROL.md)：DRAFT/AWAITING_VALIDATION；18GET/三个正样本list=count=1及最小快照可复比，非全历史/缓存核证。

- [ACI0406生产分包预留范围](./governance/ACI-0406-W12-PRODUCTION-SUBCONTRACT-RESERVATION-SCOPE.md)：DRAFT/AWAITING_VALIDATION；八原生metadata/18部署源/字段对应，final20GET与初轮10诊断1分开，非业务使用/全预留。

- [ACI0407旧采购分包与SRE引用](./governance/ACI-0407-W12-LEGACY-RESERVATION-REFERENCE-SCOPE.md)：DRAFT/AWAITING_VALIDATION；20GET/八metadata/20源、406+407共15根覆盖所查SRE枚举，最小重复数组保留，非业务使用/全流程预留。

- [ACI0408历史读取前置证据核验](./governance/ACI-0408-W12-HISTORY-READINESS-EVIDENCE-GATE.md)：DRAFT/AWAITING_VALIDATION；400五要求/401-407包分类及397三原计划离线重放；实际历史读取BLOCKED，不产生新权限或库存授权。

- [ACI0409原生运行态权限诊断](./governance/ACI-0409-W12-RUNTIME-EVIDENCE-READONLY-ENTRY.md)：DRAFT/AWAITING_VALIDATION；1login+17GET、三Item原Inventory同6角色/readtrue，28源；不清cache新鲜度/mergedhooks/queryfilter/snapshot/历史门禁。

- [ACI0410已加载hook与脚本缓存导出路径](./governance/ACI-0410-W12-LOADED-HOOK-CACHE-EXPORT-PATH.md)：DRAFT/AWAITING_VALIDATION；1212索引/8候选/25原源及具体维护方导出合同；未建立现有worker原生运行态导出。

- [ACI0411服务worker取证实现](./governance/ACI-0411-W12-WORKER-EVIDENCE-IMPLEMENTATION.md)：DRAFT/部署前安全复核；8py已实现、11unit/真实Linux隔离fixture通过；实际ERP阶段未完成，不能终验411。
- [ADR050 worker只观察取证](./adr/ADR-050-WORKER-LOCAL-READONLY-EVIDENCE.md)：DRAFT，特权运维观察能力待独立安全复核及owner部署决定。

- [ACI0411真实ERP部署和取证](./governance/ACI-0411-W12-REAL-ERP-EVIDENCE.md)：DRAFT/AWAITING_VALIDATION；DEPLOY041101后2worker24真实回执，70配置读取/18诊断/20源；剩余缓存DB新鲜度与历史一致性未证。

- [ACI0411 R2四项返修](./governance/ACI-0411-W12-R2-REMEDIATION.md)：DRAFT/部署前独立安全复核；设施已实现/软件验证与真实补件分开，当前不重启、不部署，四项门禁未解除。

- [ADR052 原生一致性取证作业](./adr/ADR-052-NATIVE-CONSISTENT-EVIDENCE-JOB.md)：DRAFT / ACI0411 R5 可执行候选；未执行 ERP 备份，独立审核后须针对全局锁/原生备份连接的明确授权，R2/backend不返修。

- [ADR053 / ACI0411 R6事务快照候选](./adr/ADR-053-INNODB-TRANSACTION-EVIDENCE.md)：DRAFT/仅原身份InnoDB事务快照候选；非InnoDB失败，schema/DDL稳定性未证，不是全局锁。启动器/R2/backend冻结，未执行，独立复核后owner另批。

- [ACI0411 R6-R9会话取得修正方案](./governance/ACI-0411-R6-R9-SESSION-ACQUISITION.md)：DRAFT/仅方案；独占管理员窗口内新原生认证与仅本次SID的POST登出，当前认证执行器未实施，旧停止执行不可复用。

- [ACI0411 R6-R10认证执行器后继](./adr/ADR-055-R6-PERMISSION-EVIDENCE-PROJECTION.md)：DRAFT/软件已实施自测46项；R6-R9条目为当时方案快照。当前候选待独立软件复核，真实认证与独占窗口仍待确切批准，旧停止执行不复用。

- ACI-0411 R6-R11 软件后继：复用既有R6合同/认证/采集器和运维草案，只修实际包的限定导入及异常收尾；DRAFT / AWAITING_INDEPENDENT_REVIEW，未执行ERP。见 [ADR-055](./adr/ADR-055-R6-PERMISSION-EVIDENCE-PROJECTION.md) 的 R6-R11 追加段。

- [ACI-0412 整体测试版本与录音接线后继](governance/ACI-0412-OVERALL-TEST-VERSION.md)：DRAFT；复用0362/0396/411，精确统一测试版本与历史录音API安全恢复；新软件待独立复核，不是发布或现场验收。

- [领域术语](../CONTEXT.md)：平台来源核验、诊所临床纳入和患者当次确认是三件不同的事。
- [已签收版本冻结规则](governance/ACI-0312-ACCEPTED-RELEASE-FREEZE-RULES.md)：已接受版本保持不可变，后续变更走新的受控后继。
- [本机磁盘布局](governance/LOCAL-DEV-DISK-LAYOUT.md)：这台 Windows 主机的主仓库、副本和缓存位置。
- [ADR058 平台来源核验与诊所临床纳入](adr/ADR-058-PLATFORM-SOURCE-VERIFICATION-AND-CLINIC-ADOPTION.md)、[ACI0481 职责合同](governance/ACI-0481-SOURCE-REVIEW-AND-CLINIC-ADOPTION.md)：来源核验不代替本诊所医师确认。
