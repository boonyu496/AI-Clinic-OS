# DLV-00 对账裁决记录（人类确认）— 2026-08-23

状态：`ADJUDICATED / HUMAN_CONFIRMED / FINAL`

## 1. 裁决事实

- 裁决人：项目所有者（本仓库唯一人类决策人），于 2026-08-23 约 01:45 GMT+8 在当前会话中对 `DLV-00-reconciliation-draft-2026-08-23.md` 的全部裁决组给出结论：**T1–T4、U1–U11、轨道 1–12 全部"接受推荐"**。
- 据此，`.agents/work-items/evidence/DLV-00-reconciliation-draft-2026-08-23.md` 由 `DRAFT_FOR_HUMAN_ADJUDICATION` 升格为 **FINAL**；草案正文内容不变，以本记录为最终裁决依据。

## 2. 各组操作含义（随裁决生效）

| 组                                                               | 推荐口径                       | 生效后的操作含义                                                            |
| ---------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------- |
| T1（8 个代码文件）                                               | A                              | 以远程交付头 `38b20974` 内容为准；基线切换到 `ef6e0e7` 后本地脏差异自然消失 |
| T2 文档导航（README/docs 入口/ADR 索引）                         | A                              | 随干净基线纳入                                                              |
| T3 WP-MVP-04A 四份日志                                           | B                              | 保持现状不动，登记待审；内容级比较后随 WP-MVP-04A 归档                      |
| T4 AI-HANDOFF.md                                                 | A                              | 以本地为权威纳入基线                                                        |
| T4 ai-drafts.test.ts                                             | B                              | 保持现状；在干净基线重放测试后再定采纳或重做                                |
| U1（40 个冗余源码副本）                                          | A                              | 不单独导入；基线切换后副本自然消失                                          |
| U2 本地迁移 0004/0005                                            | B                              | 保持现状；高优先审查（编号冲突 + 远程只读模型缺配套迁移的验证）             |
| U3 local-inventory-status-provider.test.ts                       | A                              | 随基线导入前跑通                                                            |
| U3 App.integrated-workflow.test.tsx                              | B                              | 保持现状；干净基线验证后再定                                                |
| U3 runtime-diagnosis 三件套                                      | C                              | 后续授权后归档至诊断目录                                                    |
| U4 治理/规则文档（.clinerules、NB-003、ADR-001~006、GATE0 记录） | A                              | 随干净基线纳入                                                              |
| U5 执行计划 + 试用恢复方案                                       | A                              | 随干净基线纳入                                                              |
| U5 DEMO-RUNBOOK 三个变体                                         | C                              | 后续授权后归档留痕                                                          |
| U6 根目录历史报告（61 个）                                       | C                              | 后续授权后按 §14 归档 + 索引，归档前绑定 SHA 与证据等级                     |
| U7 ACI-0106 脚本（15 个 py）                                     | C                              | 后续授权后归档至工单证据目录                                                |
| U8 bat/ps1 脚本                                                  | C                              | 后续授权后归档                                                              |
| U8 二进制打包物（tar/bundle/zip ×4）                             | B                              | 不入库、不删除；登记来源后由所有者授权处置                                  |
| U9 Manus 编排快照（5 个）                                        | C                              | 后续授权后归档/加入 .gitignore 候选                                         |
| U10 .evidence/**（13 个）                                        | A                              | 随干净基线纳入                                                              |
| U11 worktree 与链接异常（3 条目）                                | B                              | 保持注册现状；修复/删除/迁出须单独授权                                      |
| 轨道 1–2（交付头 + quality-gates）                               | REUSE_AS_FOUNDATION            | 干净基线起点定为 `ef6e0e7`                                                  |
| 轨道 3 处方链 d2a2251                                            | REBASE_AND_REVERIFY            | RX-01 启动时在干净 base 重放并按 Safety Engine 要求升级；现在隔离           |
| 轨道 4–5（diagnosis-draft/runtime-local-proof）                  | ARCHIVE_AS_EVIDENCE            | 被 #3 取代，保留 refs 不删                                                  |
| 轨道 6 observability b0e67ca                                     | REBASE_AND_REVERIFY            | SEC-01 期处理                                                               |
| 轨道 7 evidence-closure 366b97b                                  | ARCHIVE_AS_EVIDENCE            | local-test gateway/RUNBOOK 在 REL-01 复审后可复用                           |
| 轨道 8 wp-mvp-05a-w1                                             | RECREATE                       | 按 CH-G1/G5 契约在新基线重做 W1                                             |
| 轨道 9 main@8a84107                                              | REUSE_AS_FOUNDATION            | 作为共同历史基线                                                            |
| 轨道 10–12（治理分支群/报告集/worktree 群）                      | ARCHIVE_AS_EVIDENCE / 隔离登记 | 保留 refs 与注册状态；清理须授权                                            |

## 3. 边界声明（重要）

1. 本记录只关闭交付计划第 9.1 节 DLV-00 十项退出清单中的**前三项**：逐文件归属表、未跟踪资产分组裁决表、平行轨道最终对账表。
2. **DLV-00 整体尚未关闭**。其余七项仍开放：④文档基线裁决（v1.2 缺失/v2.0 采用）签字、⑤数据/设备初盘、⑥worktree 告警处置、⑦干净可复现分支建立、⑧子工作项队列登记、⑨平台联调环境初备、⑩D-01 人类签署。
3. 在上述十项全部关闭前，不得开始 `IAM-01`、`CLIN-01`、`RX-01`、`DISP-01`、`OPS-01` 等实现类工作包。
4. 所有涉及文件移动/删除/覆盖的动作（C 组归档、U8 二进制处置、U11 worktree 处置）均须在执行前再次获得明确授权；本轮及本记录本身不执行任何此类动作。
5. 干净基线建立（第⑦项）是下一个可执行步骤，建议按草案推荐从 `ef6e0e7` 出发；建立过程中必须先完成 U2 迁移编号冲突与远程只读模型缺迁移问题的验证。
