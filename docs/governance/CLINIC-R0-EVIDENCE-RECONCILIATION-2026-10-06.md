# R0：全系统范围与公网运行态证据归一（2026-10-06）

状态：**实施者只读核对候选 / 待非实施者独立复核**。依据所有者 2026-10-06 指令启动 [执行计划](./CLINIC-REMEDIATION-EXECUTION-PLAN-2026-10-05.md) R0。没有改写 R9、R10、原审批或业务数据；没有发布、删旧版、解除 `GO_LIVE_WITHHELD`。

## 固定对象和可复算结果

- 工作基线：`main@5fb061926e83a00d5331b414983cb6e13dce1f25`；本报告在独立分支 `codex/clinic-remediation-plan-20261005`。R9 为该基线的 `docs/governance/FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.md`；R10 为 `176202dc48be031f05405d14a8af5c766d2964d4` 中同路径，**尚未据本轮合入主线**。
- 两版本均枚举 57 项（48 必交、9 排除），ID 无重复。R9 必交项表述为全部 IMPLEMENTED、46 TESTED + 2 REHEARSED；R10 有 23 TESTED、25 UNVERIFIED、0 REHEARSED。这是**账本字段**，本轮没有重新跑 48 项测试。
- 按每行“证据链接”列解析，相对本仓路径检查：R9 缺失 21 个链接，R10 为 0。链接存在只证明文件可定位，不证明原测试、外部集成或线上运行。
- `.agents/work-items/ACI-0301.json` 在本基线仍是 `AWAITING_VALIDATION`，而 `.agents/work-items/approvals/ACI-0301-owner-final-acceptance.md` 对候选 `176202dc48be031f05405d14a8af5c766d2964d4` 记载 `ACCEPTED`，且保留 `GO_LIVE_WITHHELD`；须由治理负责人按确切候选和分支厘清状态，不反向改写历史审批。
- R10 文档自身仍标 `REPAIR_IN_PROGRESS / NOT_FROZEN`；独立报告和后续审批针对候选 SHA 给出技术与人类门禁结论。不能把该文档的旧表头、当前分支工单字段或单张审批单孤立地当成统一当前状态。

## 48 项逐行矩阵

下表“R9/R10”是各自**原账本证据等级**；“缺链”是 R9 行内相对链接缺失数；线上一列只对本轮确有直接证据的药品入口写结论，其余均为 `未逐项核验`。R10 的 TESTED 不能提升为集成或生产验证。

| 必交 ID         | 简述                                                                                            | R9        | R10        | R9 缺链 | 公网/运行时本轮  |
| --------------- | ----------------------------------------------------------------------------------------------- | --------- | ---------- | ------: | ---------------- |
| SCOPE-IAM-01    | 员工邀请制开户、全员 MFA 与公开自注册禁用                                                       | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-IAM-02    | 平台管理、租户开通与公网安全边界                                                                | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-IAM-03    | 处方开立与药品调剂职能硬性两权分立                                                              | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-CLIN-01   | 患者唯一识别、同名冲突消歧与人工确认存根                                                        | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-CLIN-02   | 快速接诊工作流与就诊记录闭环                                                                    | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-CLIN-03   | 医生确诊意图捕获与未确诊安全弃答联锁                                                            | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-CLIN-04   | \正式病历补正追加机制（DRAFT → CLINICIANCONFIRMED → AMENDED，版本追加不覆盖）                   | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-CLIN-05   | 生命体征、既往病史与过敏史结构化记录与更正                                                      | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-CLIN-06   | 员工侧预约与排队管理不得阻塞快速接诊                                                            | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-SCRIBE-01 | 门诊环境采音知情同意、录音控制与 H5 扫码绑定                                                    | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-SCRIBE-02 | 商业 ASR 真实云端转写与可信度对账                                                               | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-SCRIBE-03 | 录音及文本生命周期受控删除与 24 小时兜底                                                        | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-SCRIBE-04 | 语音转写 P0 底线为批量转写（流式转写与自动说话人分离不阻断试点边界）                            | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-KNOW-01   | 西药 L4 候选推荐与真实知识库证据追溯                                                            | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-KNOW-02   | 中医方剂候选推荐、加减逻辑与双人会签                                                            | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-KNOW-03   | 中西药联合使用配伍禁忌与安全审查                                                                | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-KNOW-04   | 诊所医学类型配置与国家基药目录绑定                                                              | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-SAFE-01   | 确定性处方安全检查引擎（过敏、禁忌、相互作用、肝肾功能不全减量、年龄/妊娠限制与缺失上下文弃答） | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-SAFE-02   | 显式双签名处方开立、作废与合规纸质打印                                                          | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-SAFE-03   | L4 级用药候选生成安全联锁与依据溯源（诊断未确认或肝肾状态不明绝对弃答）                         | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-SAFE-04   | 功能开关严禁关闭核心安全底线（宪法强制约束）                                                    | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-DISP-01   | 临床药品与 ERPNext 进销存物料精确映射                                                           | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-DISP-02   | 药品批次 FEFO 推荐、有效期拦截与负库存硬阻断                                                    | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-DISP-03   | 调剂双人复核（或 SOLO 医生确认）与发药过账                                                      | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-DISP-04   | 药品货位与摆放位置管理（必交功能且位置为选填项，未登记不阻断进销存与调剂）                      | TESTED    | UNVERIFIED |       1 | 入口可见能力缺口 |
| SCOPE-DISP-05   | 部分发药、退药返库、调剂撤销与补偿事务状态机                                                    | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-DISP-06   | 发药药袋标签打印与许可用药说明书匹配                                                            | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-DISP-07   | 药品召回与质量隔离批次硬阻断                                                                    | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-DISP-08   | 药品采购进货表格批量导入与防重校验                                                              | TESTED    | UNVERIFIED |       1 | 入口可见能力缺口 |
| SCOPE-DISP-09   | 药品进货拍照识别草稿提取、人工确认纠正与受控过账                                                | TESTED    | UNVERIFIED |       1 | 入口可见能力缺口 |
| SCOPE-DISP-10   | 药品进货第三方 API 自动化对接接口预留与安全边界（所有者后续预留）                               | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-FIN-01    | 门诊收费、全额/部分付款、欠款管理与资金安全                                                     | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-FIN-02    | 门诊日常支出登记与时区日结对账单                                                                | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-FIN-03    | 外部期初应收（Opening AR）受控导入、租户诊所幂等与手工核销（ADR-021）                           | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-OPS-01    | 诊所今日看板、医护工作台日常运营与接诊看板只读投影（ADR-020）                                   | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-OPS-02    | 生产运维实时告警目录、脱敏通知与值守升级                                                        | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-OPS-03    | USB/HID 硬件扫码输入适配、多条码候选人工确认与外设打印重试（ADR-021）                           | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-A11Y-01   | 诊所高辨识度无障碍视觉设计、三档字体档位调节与服务端偏好同步                                    | TESTED    | UNVERIFIED |       0 | 未逐项核验       |
| SCOPE-A11Y-02   | 窄视口（320 CSS px）、200% 缩放无水平死锁、触控热区与关键操作按钮可见性保障                     | TESTED    | UNVERIFIED |       0 | 未逐项核验       |
| SCOPE-PLAT-01   | 真实双机独立容器化部署架构与数据卷持久化                                                        | REHEARSED | UNVERIFIED |       0 | 未逐项核验       |
| SCOPE-PLAT-02   | 第三方依赖安全扫描、锁定与不可变构建                                                            | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-PLAT-03   | 跨系统通信幂等、超时后成功、乱序与补偿处理                                                      | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-PLAT-04   | 数据库空库初始化、共享迁移前滚校验与只读对账回滚机制（ADR-024 / SEC-01 / MIG-01）               | TESTED    | UNVERIFIED |       1 | 未逐项核验       |
| SCOPE-SEC-01    | 安全审计日志全覆盖、失败强阻断与敏感信息脱敏                                                    | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-SEC-02    | TLS 证书、OIDC 私钥与系统凭据生命周期管理                                                       | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-CONT-01   | 灾难恢复目标实测与数据防丢失保障 (RPO≤15m, RTO≤4h)                                              | REHEARSED | UNVERIFIED |       0 | 未逐项核验       |
| SCOPE-CONT-02   | 离线纸质单据保障与灾后补录对账机制                                                              | TESTED    | TESTED     |       0 | 未逐项核验       |
| SCOPE-TRAIN-01  | 诊所全员操作培训、签到存根与应急演练考核                                                        | TESTED    | TESTED     |       0 | 未逐项核验       |

## 用户新确认的六个录入入口与位置

| 需求                       | 原 48 项覆盖                                               | 本机/公网证据                                                  | R0 判定                                         |
| -------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------- |
| 药品资料：手动、表格、图片 | 三项均未在原分母单列；DISP-01 仅是临床目录与 ERP Item 映射 | 药品页无建档入口；`drug-catalog.ts` 只有 3 个 GET 路由         | 不能宣称已实现或上线；须受控增补范围与合同      |
| 每次进货：手动             | 原分母未单列                                               | 药品页“采购收货”为能力缺口                                     | 须增补并先实施统一人工确认/ERP 过账路径         |
| 每次进货：表格、图片       | 分别对应 DISP-08/09                                        | R9 证据链接缺失，R10 均 UNVERIFIED；公网仍显示采购收货能力缺口 | 不按 R9 宣称已上线；实际实现需在 R5/R6 重新核验 |
| 可选物理摆放位置           | DISP-04 有条目                                             | R9 证据链接缺失，R10 UNVERIFIED；公网仍显示库位管理能力缺口    | 先决定 ERP Warehouse 与选填柜/层/格的事实模型   |

R10 候选的 `apps/doctor-web/src/pages/DrugCatalogPage.tsx` 仍包含三个 `CapabilityGapPanel`；`services/integration/src/routes/drug-catalog.ts` 仍只有三条 GET 路由。这两处与当前基线一致，故 DISP-04/08/09 的“软件已实现”陈述也缺直接代码支持；不存在可直接合入后上线的这三项完整功能。

新增的四个入口（资料三种、进货手动）属于所有者确认的范围增量；治理负责人应修订受控分母/工单，不用 R9 的 48/48 掩盖。此处没有自造 ACI 工单号或自动改变冻结账本。

## 公网与主机只读核验

- 2026-10-06 约 08:05–08:15 +08:00：标准 HTTPS GET `https://clinic.boonai.cn/` 和 `/api/health/ready` 均为 HTTP 200；前端引用 `/assets/index-DCcttbV8.js`、`/assets/index-iObR460l.css`。JS HTTP 200、556051 字节、SHA-256 `79473fa93972d5bc506cb4c74d77e7bbb39e0ff09fca53c2cf6335a0caf2a90a`，包含“打开采购收货”“打开库位维护”缺口文案。HTTP 200 不证明任一业务链通过。
- 临床机只读 SSH：`/opt/clinic-os/current` → `/opt/clinic-os/releases/aci0274-0276-fa393d4-oidc-tenant-20260924`；`releases` 共 5 个目录，其他 4 个仅列为**待核定**，无删除。Integration 容器标签 `clinic-os/production-integration:8a94193048b9`、容器 ID `06e5a3daa887`、运行镜像 ID `sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`；`docker diff` 为 1113 行，尚不能归因到单一 Git SHA。
- 经营机 `154.8.237.187:22` 本轮 SSH 在 banner 阶段超时，ERP Item/Batch/Purchase Receipt/Stock Ledger **NOT_RUN**；未使用弱化 host-key 校验或重试写入。管理员、护士及临床员工角色页面和审计/Medplum/ERP 回读本轮 **NOT_RUN**。

## 结论与下一安全动作

R0 的逐行**账本差异与公网静态入口**已生成实施者候选；尚未完成 48 项真实运行验证、远端混合可写层归因、经营机回读或治理状态裁定。先由非本轮实施者复核本报告与 R10 exact SHA，并将四项新增入口和现有 DISP-04/08/09 分发为受控小工单；临床身份/诊断误导 R1 可在 R0 非实施者确认后实施。高风险代码、生产部署、正式过账、旧版删除继续锁闭。
