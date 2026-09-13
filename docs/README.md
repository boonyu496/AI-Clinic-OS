# 工程文档索引

状态约定：`BASELINE` 表示已冻结为首批开发边界；`DRAFT` 表示需要在对应阶段补充真实平台验证；`PLANNED` 表示尚未进入实现；`ASSESSMENT` 表示基于当前证据形成的治理快照，不产生实现或上线证明。

| 文档                                                                                                     | 状态       | 说明                                                                             |
| -------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------- |
| [AI Clinic OS 诊所可交付计划（12–16 周）](../AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md)           | BASELINE   | 当前交付范围、顺序与验收                                                         |
| [00-MASTER-DEVELOPMENT-PLAN.md](./00-MASTER-DEVELOPMENT-PLAN.md)                                         | BASELINE   | 主计划入口与校验值                                                               |
| [01-SYSTEM-ARCHITECTURE.md](./01-SYSTEM-ARCHITECTURE.md)                                                 | BASELINE   | 系统边界与首批运行单元                                                           |
| [02-DATA-OWNERSHIP.md](./02-DATA-OWNERSHIP.md)                                                           | BASELINE   | 双核心数据所有权                                                                 |
| [03-FHIR-DATA-MODEL.md](./03-FHIR-DATA-MODEL.md)                                                         | DRAFT      | P0 FHIR 资源约束                                                                 |
| [04-ERPNEXT-DATA-MODEL.md](./04-ERPNEXT-DATA-MODEL.md)                                                   | DRAFT      | P0 经营与库存模型                                                                |
| [05-INTEGRATION-CONTRACT.md](./05-INTEGRATION-CONTRACT.md)                                               | BASELINE   | 同步信封、幂等与失败语义                                                         |
| [06-KNOWLEDGE-ARCHITECTURE.md](./06-KNOWLEDGE-ARCHITECTURE.md)                                           | BASELINE   | 知识域隔离与摄取边界                                                             |
| [07-AI-CLINICAL-SAFETY.md](./07-AI-CLINICAL-SAFETY.md)                                                   | BASELINE   | AI 行为红线                                                                      |
| [08-EVIDENCE-POLICY.md](./08-EVIDENCE-POLICY.md)                                                         | BASELINE   | 证据可追溯规则                                                                   |
| [09-RBAC-PERMISSIONS.md](./09-RBAC-PERMISSIONS.md)                                                       | BASELINE   | Stage 02 服务端权限基线                                                          |
| [10-AUDIT-SPEC.md](./10-AUDIT-SPEC.md)                                                                   | BASELINE   | 审计事件最小字段                                                                 |
| [15-DEPLOYMENT.md](./15-DEPLOYMENT.md)                                                                   | DRAFT      | 本地开发与未来部署边界                                                           |
| [15-SYNTHETIC-CLOUD-TEST-HOSTS.md](./15-SYNTHETIC-CLOUD-TEST-HOSTS.md)                                   | DRAFT      | 两台合成测试云主机登录/维护入口；不是生产                                        |
| [16-TEST-STRATEGY.md](./16-TEST-STRATEGY.md)                                                             | BASELINE   | 分层测试与安全回归                                                               |
| [17-CLINIC-TRAINING.md](./17-CLINIC-TRAINING.md)                                                         | DRAFT      | 合成彩排用诊所培训；不是生产启用                                                 |
| [18-PAPER-CONTINUITY.md](./18-PAPER-CONTINUITY.md)                                                       | DRAFT      | 系统不可写时的纸质/手工连续性；恢复后禁止静默覆盖                                |
| [19-PILOT-MONITOR.md](./19-PILOT-MONITOR.md)                                                             | DRAFT      | 限量试点监控信号表；不是试点已启动                                               |
| [20-GO-LIVE-ROLLBACK.md](./20-GO-LIVE-ROLLBACK.md)                                                       | DRAFT      | 第 13.2 节上线/回退决策包；不是正式上线                                          |
| [21-OPS-ALERTING.md](./21-OPS-ALERTING.md)                                                               | DRAFT      | T-04 最小运营告警/值守/留存；不是生产监控已启用                                  |
| [22-OFFSITE-RESTORE.md](./22-OFFSITE-RESTORE.md)                                                         | DRAFT      | T-05 上海加密备份隔离恢复；不是 COS/KMS 已装配                                   |
| [23-PRODUCTION-PLATFORM.md](./23-PRODUCTION-PLATFORM.md)                                                 | DRAFT      | T-06 成都生产平台物料清单；不是 CVM 已装配                                       |
| [24-HISTORICAL-IMPORT.md](./24-HISTORICAL-IMPORT.md)                                                     | DRAFT      | T-07 空库起步历史导入闸；不是已授权真实迁移                                      |
| [25-FIELD-WALKTHROUGH.md](./25-FIELD-WALKTHROUGH.md)                                                     | DRAFT      | T-08 现场走查目录；不是打印机 E2E                                                |
| [26-LIVE-RELIABILITY.md](./26-LIVE-RELIABILITY.md)                                                       | DRAFT      | T-09 live 注入目录；不是真实平台故障注入                                         |
| [27-RELEASE-SUPPLY-CHAIN.md](./27-RELEASE-SUPPLY-CHAIN.md)                                               | DRAFT      | T-10 发布工件目录；不是 PRODUCTION-READY                                         |
| [28-DOCTOR-PILOT-REMEDIATION-PLAN.md](./28-DOCTOR-PILOT-REMEDIATION-PLAN.md)                             | PLANNED    | 医生端真实试用问题的修复顺序、验收与真实试点门禁；R0/R1 治理候选不是运行时已迁完 |
| [governance/MULTI-AI-COLLABORATION-PROTOCOL.md](./governance/MULTI-AI-COLLABORATION-PROTOCOL.md)         | BASELINE   | 多 AI 轮流开发总纲（在岗锁、防脱轨、评审分级、归档规范）                         |
| [governance/HANDOFF-PROTOCOL.md](./governance/HANDOFF-PROTOCOL.md)                                       | BASELINE   | 三层交接协议与执行 AI 身份                                                       |
| [governance/NEXT-TASK-ROADMAP.md](./governance/NEXT-TASK-ROADMAP.md)                                     | BASELINE   | 下一步任务推荐顺序                                                               |
| [governance/PROJECT-PROGRESS-AND-REMAINING-WORK.md](./governance/PROJECT-PROGRESS-AND-REMAINING-WORK.md) | ASSESSMENT | 当前项目证据等级、未完成执行清单与禁止重复建设项                                 |
| [governance/HUMAN-DECISION-PACK-D01-D02-D04.md](./governance/HUMAN-DECISION-PACK-D01-D02-D04.md)         | DRAFT      | D-01～D-07 唯一入口；禁止再拆分文件；不是上线                                    |
| [governance/D02-PRODUCTION-DESIGN-DRAFT.md](./governance/D02-PRODUCTION-DESIGN-DRAFT.md)                 | DRAFT      | D-02 运维模型已冻结；部署与 DNS 仍锁闭                                           |
| [ADR-INDEX.md](./adr/ADR-INDEX.md)                                                                       | PROPOSED   | Stage 02 决策治理索引                                                            |

Doctor Workspace、TCM、Pharmacy、Patient MiniApp 的详细产品规格会在对应 P0/P1 切片开始前创建，避免先写无实现约束的空文档。
