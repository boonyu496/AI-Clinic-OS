# ACI-0227 / ADR-035：第六轮验收缺口独立复核

- 实施人：`cursor@host`；独立复核人：`codex@host`；时间：2026-09-21，Asia/Shanghai。
- exact candidate：`60ff8703d5aafd07d50c84afb74a81d4858c6424`；parent：`f2f4bd0b40ffb533af872ccfcf8d2cbbd91770e0`；base：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- 当前治理基线：`09a637f79bef53776c745f1ba86b26c89c78f0c8`；ACI-0226 已为 `ACCEPTED` 且交接文件存在。
- **结论：PASS / AWAITING_HUMAN_GATE。** 仓库状态应为 `VALIDATED_CANDIDATE`，等待 `project_owner@ai-clinic-os` 人工门禁；本报告不接受 ADR-035、不作临床会签、不授权生产钉扎、merge、push、deploy 或 go-live。

## 独立环境与范围

- 候选在干净 detached worktree `C:\Temp\clinic-aci0227-r6-candidate-60ff870` 复核，HEAD、parent 与 AgentOutput 一致。
- parent..candidate 实际 6 个变更文件与 AgentOutput `changed_paths` 逐项一致；`git diff --check` PASS。
- base..candidate 29 个 Markdown/JSON/TypeScript 文件通过 Prettier，10 个 TypeScript 文件通过 ESLint。
- 当前治理状态在独立 detached worktree `C:\Temp\clinic-aci0227-r6-governance-09a637f` 与共享树只读取证；未把共享树未提交内容当成 candidate 代码证据。

## 软件与安全负例

| 检查                       | 结果                                                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| frozen lockfile install    | PASS，267 packages                                                                                                                        |
| 定向 Integration Vitest    | PASS，8 files / 59 tests                                                                                                                  |
| Integration `tsc --noEmit` | PASS                                                                                                                                      |
| Integration 全套 Vitest    | PASS，163 files / 1092 tests；另有既有 10 files / 20 tests skipped，不计 PASS                                                             |
| Python ingestion scaffold  | PASS，4 tests                                                                                                                             |
| 候选治理                   | agent-governance、work-items、sensitive-log scan PASS                                                                                     |
| ADR / 路由 / 生产钉扎边界  | ADR-035 仍为 Proposed；无 L4 route；`clinic.p0.tcm-core` 仅被测试和候选适配器引用；西药生产包、server/routes、doctor-web 相对 base 无变更 |

既有 r5 对抗性负例在本轮定向与全套回归中复跑：缺剂量规则与异常量保持 ABSTAIN；同物异名重复 BLOCK；零/非法剂量、伪造哈希及 COVERED 空族失败关闭；配伍组成员未被错误折叠为同一药品。该结论只证明候选软件与候选包内声明一致，不证明医学阈值、药材覆盖或临床会签。

## 真实 PostgreSQL 16.15

Docker Desktop 因用户目录下 Unix socket/reparse-point 故障无法启动。复核者未用 SQLite、PGlite 或 mock 替代，而是在 WSL Ubuntu 24.04 的 `/tmp/aci0227-postgres-r6` 解包 Ubuntu 官方 PostgreSQL 16.15 二进制，以普通用户启动仅监听 `127.0.0.1:55427` 的临时集群。未安装系统包、未连接远程或共享数据库。

- candidate 自带 migration runner 对空库执行 0001..0048：PASS。
- 0048 文件 SHA-256 与 `integration_schema_migration` 记录均为 `f6d3735aa9c2b61afd51383b0c20349eee3741f770a448f7d74e1ac078aafbf7`。
- 0048 的 7 张目标表全部存在；7 张表的 `tenant_id` / `clinic_id` 共 14 列均为 NOT NULL。
- 同 scope 重复 `content_sha256`：拒绝；相同哈希跨 clinic：允许。
- 同 tenant/clinic/dataset 第二个 ACTIVE release：拒绝；另一 clinic 的同 dataset：允许。
- 子行以 `(release_id, tenant_id, clinic_id)` 引用另一 clinic：复合外键拒绝；同 scope：允许。
- audit 缺 tenant scope：NOT NULL 拒绝；合法 scope audit：允许。
- 显式事务插入后 ROLLBACK：零残留。
- 独立回滚库按 0048 注释逆序 DROP 7 张表：事务提交后目标表计数为 0，DDL rollback PASS。

因此 r5 的“真实 PostgreSQL 迁移/隔离/唯一性/回滚未验证”阻断已关闭。

## 治理基点复核

- exact candidate 的 `validate:handoffs` 仍按历史提交事实报告 ACI-0226 handoff 缺失；这是 60ff 冻结后才补齐的基点事实，不伪造为 candidate 内 PASS。
- clean 当前基线 `09a637f...` 已包含 ACI-0226 `ACCEPTED` 工单与交接；该树的全量 `pnpm verify` 在后续无关 ACI-0251 状态/报告指针不一致处停止。
- 当前共享治理树只读执行 agent-governance、work-items、handoffs、sensitive-log scan 四项均 PASS，证明 ACI-0226 历史前置阻断已在当前治理状态关闭；共享树不用于证明 candidate 软件内容。

## 未验证边界与保留风险

- 未验证医学阈值、毒性 NOT_APPLICABLE 来源与许可、维护人裁定、医师会签；`clinic.p0.tcm-core` 不得生产钉扎。
- 未执行 live NMPA、GitHub 正文导入、Provider、浏览器 E2E、部署或真实患者流程。
- 未接受 ADR-035，未授权 L4/L5、正式签方、发药或自动医疗行为。
- 当前全仓 `pnpm verify` 的后续检查未形成单一 clean-commit 全绿证据；后续 ACI-0251 治理变更与本工单无关，应由其自身候选闭环。
- 这不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`，`GO_LIVE_WITHHELD` 不受影响。

本报告关闭 ACI-0227 软件候选的独立验证缺口并移交人工门禁。所有者若接受，可另行签发最终验收；未经该门禁不得将 `VALIDATED_CANDIDATE` 解释为生产、临床或发布授权。
