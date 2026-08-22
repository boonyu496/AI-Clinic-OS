# DLV-00 对账草案（待人类裁决）— 2026-08-23

状态：`DRAFT_FOR_HUMAN_ADJUDICATION / READ_ONLY_ANALYSIS / NO_FILE_MUTATION_OF_EXISTING_ASSETS`

本文件是交付计划第 9.1 节 DLV-00 三项交付物的**草案**：逐文件归属表、未跟踪资产分组裁决表、平行轨道最终对账表。每项裁决给出三选一建议（A=采纳进干净基线 / B=隔离待审 / C=归档为证据），并标注推荐项与原因。**未经用户逐项或整体确认前，不执行任何删除、移动、覆盖或提交。**

## 0. Git 身份记录（实测快照）

- 分支：`delivery/p0-doctor-workspace`，HEAD `95ea59619b2805d940cb8ffc9120aa67bcae7da4`（落后远程 3 个提交）。
- 远程交付头：`origin/delivery/p0-doctor-workspace` = `38b20974fb2496179c7b4dfc5189724d1a0ad57a`，中间提交 `0358d1b`（restore integration module closure）→ `5fddc98`（record remote verification）→ `38b20974`（restore pending drafts on refresh）。
- `main` = `origin/main` = `8a84107e87c66666b95500350f568c9bd887b162`，且为交付分支与处方候选链的共同祖先（merge-base 实测）。
- 工作树规模：19 个已跟踪修改 + 167 个未跟踪条目 = 186；持续告警 `.runtime-diagnosis-worktree-link/` 无法读取。
- 注册 worktree 共 43 个（含主工作区内嵌套 3 个）。
- 内容级比较方法：`git hash-object`（工作树 blob）对比 `git rev-parse <rev>:<path>`（HEAD 与远程交付头 blob），逐文件实测。

## 1. 已跟踪修改逐文件归属表（19 项）

### 组 T1：本地修改与远程交付头字节一致（8 个，推荐 A）

本地脏副本内容 == `origin/delivery/p0-doctor-workspace` blob（hash 实测一致）。归属：远程轨道 `0358d1b..38b20974`（integration module closure + pending drafts restore）。

| #   | 文件                                                                            | 归属/来源        | 建议                                                  |
| --- | ------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------- |
| 1   | services/integration/src/adapters/construction/fixed-principal-resolver.ts      | 远程 0358d1b     | **A（推荐）**：以远程为准；基线切换后本地差异自然消失 |
| 2   | services/integration/src/adapters/construction/fixed-principal-resolver.test.ts | 同上             | **A（推荐）**：同上                                   |
| 3   | services/integration/src/domain/doctor-workspace.ts                             | 远程 38b20974 链 | **A（推荐）**：同上                                   |
| 4   | services/integration/src/ports/principal-resolver.ts                            | 同上             | **A（推荐）**：同上                                   |
| 5   | services/integration/src/routes/clinical-notes.ts                               | 同上             | **A（推荐）**：同上                                   |
| 6   | services/integration/src/routes/doctor-workspace.ts                             | 同上             | **A（推荐）**：同上                                   |
| 7   | services/integration/src/routes/doctor-workspace.test.ts                        | 同上             | **A（推荐）**：同上                                   |
| 8   | services/integration/src/routes/patients.ts                                     | 同上             | **A（推荐）**：同上                                   |

理由：内容零差异，不存在"本地独有信息"；保留脏状态只会制造漂移与误报。备选：B=保留本地副本逐行复审（无收益）；C=拒绝本地改动采用 HEAD 旧版（等于回退远程已交付修复，不可取）。

### 组 T2：本地独立文档/导航更新（5 个）

| #   | 文件                               | 归属/来源                                | diff 规模 | 建议                                                                        |
| --- | ---------------------------------- | ---------------------------------------- | --------- | --------------------------------------------------------------------------- |
| 9   | README.md                          | 2026-08-22 22:25 会话（交付计划入库）    | +3/-1     | **A（推荐）**：主入口必须指向唯一执行计划                                   |
| 10  | docs/README.md                     | 同上                                     | 32 行     | **A（推荐）**：文档索引同步，随计划走                                       |
| 11  | docs/00-MASTER-DEVELOPMENT-PLAN.md | 同上 + 校验值更新                        | 15 行     | **A（推荐）**：主计划入口与 SHA 校验值一致性依赖它                          |
| 12  | docs/adr/README.md                 | ADR 索引补充                             | +4        | **A（推荐）**：与未跟踪 ADR-001~006 配套（见 U4）                           |
| 13  | docs/09-RBAC-PERMISSIONS.md        | 来源会话待考（疑 Stage02/WP01 身份工作） | 78 行     | **B（推荐）**：权限是安全边界文档，导入前必须 diff 审查并与 IAM-01 设计核对 |

### 组 T3：WP-MVP-04A 轨道日志（4 个，推荐 B）

| #   | 文件                             | 说明                                       | 建议                                                                                   |
| --- | -------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------- |
| 14  | WP-MVP-04A Decision Log.md       | 本地与远程版本均被不同会话更新过，互不相同 | **B（推荐）**：内容级比较定哪边为最终版；最终随 WP-MVP-04A 对账归档（C），不直接进基线 |
| 15  | WP-MVP-04A Feature Log.md        | 同上                                       | **B（推荐）**：同上                                                                    |
| 16  | WP-MVP-04A Risk Log.md           | 同上                                       | **B（推荐）**：同上                                                                    |
| 17  | WP-MVP-04A Technical Debt Log.md | 同上                                       | **B（推荐）**：同上                                                                    |

理由：append-only 历史日志含证据，禁止丢弃；但 WP-MVP 轨道已被 12–16 周计划取代为执行基线，日志不应阻塞干净基线。

### 组 T4：交接与测试（2 个）

| #   | 文件                                              | 说明                                 | 建议                                                                                      |
| --- | ------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------- |
| 18  | AI-HANDOFF.md                                     | 本地比远程多出 8-22 之后全部交接记录 | **A（推荐）**：以本地为权威纳入基线；远程旧版由下次提交覆盖                               |
| 19  | services/integration/src/routes/ai-drafts.test.ts | 本地独有 +154 行测试增强，与远程不同 | **B（推荐）**：在干净基线（建议 ef6e0e7）重放该测试，确认通过且不与远程测试冲突后再定 A/C |

## 2. 未跟踪资产分组裁决表（167 项）

三选一：**A**=采纳进干净基线；**B**=隔离待审（保持现状，登记后另行审查/验证）；**C**=归档为证据（移入归档/证据目录并留索引；移动动作须在用户批准后执行）。

### U1 与远程交付头字节一致的冗余源码副本（40 个）→ 推荐 A

hash 实测 == `origin/delivery/p0-doctor-workspace` 同路径 blob。范围：identity-domain 全套（adapters 10、domain 8、ports 9）、billing（domain/ports/routes 5+test）、clinic-admin（5）、drug-catalog（domain/ports/routes/provider 7）、inventory-status（domain/ports/routes/provider 5）、synthetic-identity-fixtures（2）、unconfigured providers（3）。

**推荐 A**：干净基线从远程 base（建议 ef6e0e7）出发即自带同内容文件；本地重复副本届时自然消失，不单独导入。理由：字节相同，双份必然漂移；这些只读模型同时是"不得顺手扩展为写侧"的范围锁定对象。

### U2 本地独有迁移候选（2 个）→ 推荐 B

| 文件                                                                      | 说明                                               |
| ------------------------------------------------------------------------- | -------------------------------------------------- |
| services/integration/migrations/0004_create_drug_catalog_item.sql         | 远程交付头的 drug-catalog 只读模型没有对应迁移入库 |
| services/integration/migrations/0005_create_inventory_status_snapshot.sql | 同上（inventory-status 快照）                      |

**推荐 B（高优先审查）**：(a) 编号与处方候选链的 `0004_create_diagnosis_draft`/`0005_create_prescription_draft` 冲突，合并前必须全局重排；(b) 迁移属高风险资产，须按宪法走迁移评审；(c) 它们疑似远程已交付只读模型缺失的配套迁移，是强复用候选——但必须先在干净基线验证远程代码是否依赖这些表。

### U3 本地独有代码/测试（5 个）

| 文件                                                                      | 建议          | 原因                                             |
| ------------------------------------------------------------------------- | ------------- | ------------------------------------------------ |
| services/integration/src/database/local-inventory-status-provider.test.ts | **A（推荐）** | 补齐远程缺失的 provider 单测；低风险；导入前跑通 |
| apps/doctor-web/src/App.integrated-workflow.test.tsx                      | **B（推荐）** | 集成工作流测试，须在干净基线验证通过后再采纳     |
| runtime-diagnosis-config.ts                                               | **C（推荐）** | 诊断工具，不入交付基线；归档至诊断目录           |
| runtime-diagnosis-server.ts                                               | **C（推荐）** | 同上                                             |
| runtime-diagnosis-env.example                                             | **C（推荐）** | 同上                                             |

### U4 治理与规则文档（15 个）→ 推荐 A

| 资产                                        | 数量 | 建议                  | 原因                                                       |
| ------------------------------------------- | ---- | --------------------- | ---------------------------------------------------------- |
| .clinerules/01-03.md                        | 3    | **A（推荐）**         | 上轮已 Prettier 验证的操作层规则                           |
| .agents/work-items/follow-ups/NB-003.json   | 1    | **A（推荐）**         | 治理工单数据，属既有治理体系                               |
| docs/adr/ADR-001~005 + ADR-INDEX.md         | 6    | **A（推荐）**         | 数据所有权/租户边界/平台职责等基础 ADR，宪法引用的治理资产 |
| docs/adr/ADR-006（drug catalog read model） | 1    | **A（推荐，附条件）** | 与 U2 迁移联动审查后定稿                                   |
| docs/governance/STAGE02-GATE0-*.md          | 4    | **A（推荐）**         | 已在规范位置，作为 Stage02 历史治理证据保留                |

### U5 现行执行与试用方案文档（5 个）

| 资产                                                | 建议          | 原因                                                   |
| --------------------------------------------------- | ------------- | ------------------------------------------------------ |
| AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md    | **A（推荐）** | 唯一执行计划，必须入基线                               |
| 2026-08-24-Controlled-Doctor-Trial-Recovery-Plan.md | **A（推荐）** | 现行受控医生试用方案                                   |
| 2026-08-24-DEMO-RUNBOOK.edit.md                     | **C（推荐）** | 修订草稿变体；正式 RUNBOOK 在 366b97b 分支内；归档留痕 |
| 2026-08-24-DEMO-RUNBOOK.env-fix.md                  | **C（推荐）** | 同上                                                   |
| 2026-08-24-DEMO-RUNBOOK.runtime-review.md           | **C（推荐）** | 同上                                                   |

### U6 根目录历史报告（61 个 md）→ 推荐 C

范围：WP-MVP-01/01A/01B/02/02A/03A/04/04A/05A 全部日志与报告（27）；AI_CLINIC_OS_STAGE01*（7）；AI_CLINIC_OS_STAGE02_GATE0*（9）；STAGE02_SINGLE（1）；STAGE02_WP01_*（14）；WP03_A（2）；DELIVERY_FAST_TRACK（1）；MASTER-DELIVERY-BOARD-REASSESSMENT（1）；PROJECT_HANDOVER_STATUS（1）。

**推荐 C**：按计划 §14 归档到专门目录并留索引；每份归档前绑定其对应 SHA 与真实证据等级，过期或不可复现结论不得继承。理由：DLV-00 明确要求根目录只留导航性文档；报告是证据输入，不是现行基线。

### U7 ACI-0106 工单脚本（15 个 py）→ 推荐 C

aci0106_step11*.py（10）+ verify_aci0106_*.py（5）。**推荐 C**：一次性治理执行/校验脚本，归档至 `.agents/work-items/evidence/aci0106/` 类目录，保留可追溯性；不入交付基线。

### U8 批处理与打包物（7 个）

| 资产                              | 建议          | 原因                                                                                                    |
| --------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------- |
| archive_candidate.bat             | **C（推荐）** | 一次性操作脚本，归档                                                                                    |
| review_git_checks.bat             | **C（推荐）** | 同上                                                                                                    |
| .package-release-integrity.ps1    | **C（推荐）** | 发布完整性脚本，归档至脚本/证据目录                                                                     |
| candidate-7664b01.tar             | **B（推荐）** | 二进制打包物：不入库、不删除；来源对应 `fix/aci0106-prettier-baseline-v2@7664b01`；登记后由用户授权处置 |
| diagnosis-governance.bundle       | **B（推荐）** | git bundle 备份物；同上                                                                                 |
| integrated-demo-governance.bundle | **B（推荐）** | 同上                                                                                                    |
| .release-integrity-sources.zip    | **B（推荐）** | 同上                                                                                                    |

### U9 Manus 编排快照（5 个）→ 推荐 C

.manus_git_ancestry.txt、.manus_git_local_refs.txt、.manus_git_status.txt、.manus_integration_files.txt、.manus_vite_pid.txt。**推荐 C**：编排过程快照/pid，非交付资产；归档或登记后加入 `.gitignore` 候选（改 .gitignore 需用户批准）。

### U10 证据目录 .evidence/**（13 个）→ 推荐 A

p0-closure（6）、stage01a-revalidation-366b97b（3）、stage01b-browser-366b97b（2）、stage01br-browser-366b97b（2）。**推荐 A**：已是规范证据路径，绑定 366b97b 等 SHA；纳入基线作为证据导航的一部分。

### U11 worktree 与链接异常（3 条目）→ 推荐 B

| 资产                             | 说明                                      | 建议                                                                   |
| -------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------- |
| .runtime-diagnosis-worktree-link | 指向不存在目标，是持续告警源头            | **B（推荐）**：本轮只登记；任何修复/删除须用户明确授权（涉及删除操作） |
| .diagnosis-worktree/             | 注册 worktree @1acd451（diagnosis-draft） | **B（推荐）**：保持注册；建议后续迁出主工作区（需授权）                |
| .manus-worktrees/（2 个）        | 注册 worktree @b0e67ca、@d2a2251          | **B（推荐）**：同上                                                    |

## 3. 平行轨道最终对账表

谱系（merge-base 实测）：

```
main@8a84107 ─┬─ delivery/p0-doctor-workspace：…→95ea596(本地,脏) →0358d1b→5fddc98→38b20974(远程)→ef6e0e7(codex 质量门禁)
              └─ ad4622e→8d83c3d(runtime-local-proof)→1acd451(diagnosis-draft)→d2a2251(prescription-draft-safety)
                          ├─ b0e67ca(observability-baseline)
                          └─ 366b97b(evidence-closure)
```

| #   | 轨道/资产                                         | 可证实内容                                                                                                                                                                                                                                | 映射                                               | 真实最低证据等级                                                                                       | 裁决建议（五选一口径）                                                                                                  |
| --- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| 1   | origin/delivery/p0-doctor-workspace@38b20974      | 身份域骨架/授权、billing·clinic-admin·drug-catalog·inventory-status 只读路由、ai-drafts 恢复、发布核验文档                                                                                                                                | IAM-01 骨架；CLIN-01 部分；DISP-01/OPS-01 只读输入 | TESTED（在 ef6e0e7 上 verify 全绿：integration 141 项 + doctor-web 16 项 + build；非 E2E/生产）        | **REUSE_AS_FOUNDATION（推荐）**                                                                                         |
| 2   | codex/doctor-trial-quality-gates@ef6e0e7          | 38b20974 子提交；type-only import 修复 + prettier 排除；verify 全绿                                                                                                                                                                       | 全部工作包的干净 base                              | TESTED（同上，全量 verify 通过）                                                                       | **REUSE_AS_FOUNDATION（推荐为干净基线起点）**                                                                           |
| 3   | delivery/p0-prescription-draft-safety@d2a2251     | 处方草稿 + 结构性安全检查 + diagnosis drafts + 迁移 0004/0005（draft 表）；非交付头祖先                                                                                                                                                   | RX-01/CLIN-01 候选                                 | NOT_VERIFIED_AT_CURRENT_BASELINE（无可复现当前测试证据）；结构检查≠宪法要求的确定性 Safety Engine 全项 | **REBASE_AND_REVERIFY（RX-01 启动时在干净 base 重放并按 Safety Engine 升级）；现在隔离**                                |
| 4   | delivery/p0-diagnosis-draft@1acd451               | 处方链前缀子集                                                                                                                                                                                                                            | CLIN-01 候选（被 #3 包含）                         | 同上                                                                                                   | **ARCHIVE_AS_EVIDENCE（被 #3 取代）**                                                                                   |
| 5   | delivery/p0-workspace-runtime-local-proof@8d83c3d | 链前缀（workspace gateway fixture 测试）                                                                                                                                                                                                  | CLIN-01 历史                                       | 同上                                                                                                   | **ARCHIVE_AS_EVIDENCE**                                                                                                 |
| 6   | delivery/p0-observability-baseline@b0e67ca        | operational logger + redaction + 含 #3 全部内容                                                                                                                                                                                           | SEC-01/CHK 可观测性输入                            | NOT_VERIFIED_AT_CURRENT_BASELINE                                                                       | **REBASE_AND_REVERIFY（SEC-01 期；含独特 observability 资产）**                                                         |
| 7   | delivery/p0-evidence-closure@366b97b              | 正式 DEMO-RUNBOOK、local-test clinical gateway、postgres-sql 测试、migrate.ts；Stage01A/B 证据绑定此 SHA                                                                                                                                  | REL-01/OPS 证据与联调环境输入                      | TESTED（Stage01A/B 验证在其上进行；报告为证）                                                          | **ARCHIVE_AS_EVIDENCE；其中 local-test gateway/RUNBOOK 在 REL-01 内容级复审后可 REUSE**                                 |
| 8   | delivery/wp-mvp-05a-w1@8a84107                    | 无 delta 占位；W1 证据 SHA（58c77dec/ab17eb06）不可达；W2 BLOCKED                                                                                                                                                                         | CLIN-01 未来                                       | NOT_IMPLEMENTED（无可达完成证据）                                                                      | **RECREATE（按 CH-G1/G5 契约在新基线重做 W1）**                                                                         |
| 9   | main@8a84107                                      | 两條 lineage 共同祖先；note draft recovery                                                                                                                                                                                                | 历史基线                                           | TESTED（历史）                                                                                         | **REUSE_AS_FOUNDATION（作为共同历史；后续交付基于 lineage A）**                                                         |
| 10  | ACI-0106/NB-001/NB-002 治理分支群（约 15 个分支） | 治理流程闭环分支，多数已合入 main 或纯流程                                                                                                                                                                                                | 治理证据                                           | DOCUMENTED                                                                                             | **ARCHIVE_AS_EVIDENCE（保留 refs 不删；登记索引）**                                                                     |
| 11  | Stage 01/02 报告集 + DELIVERY_FAST_TRACK          | 证据输入，绑定各自 SHA                                                                                                                                                                                                                    | DLV-00/IAM-01/SEC-01/REL-01 证据输入               | 各报告自述等级；过期或不可复现结论不得继承                                                             | **ARCHIVE_AS_EVIDENCE（归档+索引）**                                                                                    |
| 12  | 43 个注册 worktree                                | 试用类（doctor-trial-2026-08-24@38b20974、quality-fix@ef6e0e7、DEC01×2）；验证类（stage01a-validation@366b97b、p0-evidence-closure）；治理评审类（ACI0102-0106、NB001/NB002 约 30 个）；嵌套类（.diagnosis-worktree、.manus-worktrees×2） | 试用/证据/治理                                     | —                                                                                                      | **隔离登记（B）；试用类保留至试用结束；治理评审类任务已闭环可分批清理（须用户授权）；嵌套类建议迁出主工作区（须授权）** |

## 4. 关键发现（供裁决参考）

1. **两条平行 lineage 自 main@8a84107 分叉**：交付头 lineage（A）与处方/诊断/可观测/证据 lineage（B）。B 不含 A 的身份域/billing/drug-catalog 工作；A 不含 B 的处方草稿/可观测性工作。任何"干净基线"都必须显式选择以哪条为主干、另一条按工作包重放。
2. **迁移编号三方冲突**：本地 U2（0004 drug_catalog / 0005 inventory_status）vs 处方链（0004 diagnosis_draft / 0005 prescription_draft）。合并任何一方前必须全局重排迁移号。
3. **远程交付头的 drug-catalog/inventory-status 只读模型疑似缺少配套迁移**（U2 未入库）——需在干净基线上验证 fresh clone 是否可运行。
4. **8 个已跟踪代码修改与远程字节一致**：本地脏工作树的"代码修改"大部分只是远程已交付内容的未提交镜像，真正需要裁决的本地增量集中在文档、ai-drafts.test.ts 和 U2/U3。
5. **推荐干净基线起点：`ef6e0e7`（codex/doctor-trial-quality-gates）**——它是远程交付头的直接子提交、verify 全绿、且不含未裁决资产。
6. DLV-00 其余退出清单项（文档基线签字、数据/设备初盘、worktree 异常处置、干净分支建立、子工作项队列、平台联调环境初备、D-01 人类签署）不在本轮范围，本轮三项表格关闭前不得开始实现类工作包。

## 5. 裁决方式

请对每个组（T1–T4、U1–U11、轨道 1–12）回复"接受推荐"或给出改选（A/B/C 或五选一口径）。收到确认后将本草案升格为最终对账表，并在获授权后才执行任何归档移动、基线建立或清理动作。
