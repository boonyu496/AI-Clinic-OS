# ACI-0228 / WP-2.1 第三轮 exact SHA 独立复核

- 复核人 `codex@host`；实施人 `cursor@host`；2026-09-17，Asia/Shanghai。
- 候选 `0c7ed0d0b2407a320698ae4354dc9499d8101a60`；上一 FAIL `c97d1a5317dad031c2d6863cf763915ad837a55f`；Phase 1 parent `60ff8703d5aafd07d50c84afb74a81d4858c6424`；base `e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- **结论：FAIL / REQUEST_CHANGES。** 上轮四个具体反例（非 UUID、A/B 批准号、NEDL 同名、宽泛 `23505`）有实质修复；但新 UUID 方案与 0048 全局主键在多批次/多诊所下冲突，合并仍允许只有姓名匹配、合成来源与操作身份只由调用者可设置的标签/环境变量声明。真 PostgreSQL/完整门禁仍是独立 BLOCKED，不可将 fake 事务 PASS 升格。
- 独立来源：从共享仓库 Git 对象克隆 `C:/Temp/clinic-aci0228-review-0c7ed0d`，detached checkout exact SHA、clean；未读取实施者 `D:/chengxu/clinic-os-phase2-candidate` 未提交内容，也未切换共享 dirty main。

## 已关闭部分

- R2-C1：Python `uuid.uuid5` 与 TS 同一 namespace / `nedl:SYN-001` 均得 `14a21d91-485b-531e-9988-5c37a0faa41b`，输入 release/audit 和药品 ID 都有 UUID 格式校验。**只证明单行类型合同，不证明跨发布批次 ID 唯一。**
- R2-C3：NMPA/yuanyanyao 非空批准号 A/B 冲突及 NEDL 同名均被 Python 拒绝，已覆盖现有负例。
- R2-C2：仓储只把 `knowledge_ingestion_release_sha_unique` 的 `23505` 解释为内容哈希冲突，其余 `23505` 映射 `KNOWLEDGE_ID_CONFLICT`；事务结构未退化。
- R2-C4：CLI 拒绝 `--actor-role`，导入只接受声明为 `SYNTHETIC_TEST_ONLY` / `nedl-2026-synthetic` / `NOT_PERSISTED` 的 payload，并从 `KNOWLEDGE_WP21_*` 读身份。**这些是输入格式检查，不是来源或权限真实性证明。**

## 给 Cursor 的集中返修/裁定条件

1. **R3-1 / P1：同一药品第二次入库撞全局主键。** Python `import_western_reference.py:63,192` 与 TS `stableWesternKnowledgeDrugId` 仅按 `nedlCode` 得固定 UUID；0048 `knowledge_reference_drug.id UUID PRIMARY KEY`（第 73–74 行）全局唯一。两个诊所可各自合法导入同一夹具（release 内容哈希唯一约束按 tenant/clinic 分区），或同诊所新版本含同一药，第二批 drug ID 必相同而被拒为 `KNOWLEDGE_ID_CONFLICT`。请区分“来源药身份”和“发布批次中的行身份”：让持久化行 ID 包含 release/作用域的唯一性，或在正式迁移方案中调整主键；`nedlCode` 保留可追溯来源。测试必须按 0048 全局 PK 语义演练同夹具跨诊所、同诊所不同 release/版本、重复同 release 三种情形，并验证审计/回滚。不能因静态单行 UUID 合法就称真库可导入。
2. **R3-2 / P1：姓名唯一不等于可确认匹配。** `unique_match` 在没有共同批准号时按唯一通用名返回；`conflict_identity_fields` 只比较双方都有的非空字段。独立探针 NEDL `sample/SYN-1`，NMPA 同名仅 `manufacturer=UNRELATED`（无批准号/剂型/规格），结果仍标记 `NEDL_NMPA_MERGED_FIXTURE` 并拼入该制造商。另有 NEDL 不同通用名但复用同一 `nedlCode`，Python 输出两个相同 UUID。请要求足够的共同身份键才合并（缺证据时不猜，保留未匹配或失败），并在合并前检测 NEDL 编码唯一性；增补“姓名相同但关键字段都缺失”“重复编码异名”“跨来源字段冲突”“确证匹配”的入口负例/正例。
3. **R3-3 / P1：合成标签和环境变量仍可自证来源/权限。** `resolveWesternKnowledgeImportAuthority` 仅检查 `KNOWLEDGE_WP21_TENANT_ID/CLINIC_ID/ACTOR_ID` 非空；独立探针由调用者设成任意诊所和 `someone-else`，返回 `ok=true`。另一探针用任意 UUID、无 `nedlCode`、`dataSource=NMPA_PUBLIC_QUERY_FIXTURE` 的行，手填三个合成元数据和固定 role，内存入库 `ok=true`、审计记录伪造 actor。这没有证明输入确由受控 Python 夹具生成，也没有验证 actor 对 tenant/clinic 的权限。请从可信执行/授权来源绑定身份及允许诊所，用可核查的夹具清单/内容完整性或限定的受控生成路径约束数据，拒绝自填合成标签、NMPA-only/无 NEDL 身份行；至少对准入的合成来源、稳定 ID 与 `nedlCode` 关系作端到端校验。若打算依赖离线操作员及专用 DB 凭据，须写明最小权限和独立授权证据，不能把普通进程 env 命名为 trusted 即视为已验证。
4. **R3-4 / P2：失败输出处理仍有失效与误删边界。** Python 仅在 `except MergeError` 中对任意 `--output` 现有路径执行 `unlink()`（:227–230）：指定到其他文件也会删；JSON 解码/缺文件/`--live-*` 提前失败却不清除旧输出。请限制操作到可验证、预定的生成物，采用原子临时输出与本次运行的完整性标记；非业务输入错误也不得留下可被入库入口当成新结果的旧文件。测试覆盖已有生成物、已有非生成物、自定义输出路径、坏 JSON/缺文件与 live 标志。

上述范围仍仅是 ACI-0228 WP-2.1 的身份、租户、来源、审计与可恢复导入，不扩 WP-2.2/2.3、794 官方行、live NMPA/PDF、GitHub clone、L4。若身份或授权模型需要改变已接受的租户/临床规则，停止并按 ADR/人类门禁办理，而非在本返修中自行放宽。新候选须给 exact SHA、针对四项的测试与未验证边界；不得继续用只接收任意字符串/未执行真实 0048 的 SQL fake 宣称 INTEGRATION-VERIFIED。

## 实跑证据与未验证

| 检查                                                                           | 实际结果                                                                                   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| detached SHA、16/16 AgentOutput changed_paths、`c97d1a5..0c7ed0d` diff --check | PASS                                                                                       |
| offline frozen install                                                         | PASS；267 cached packages，0 downloads                                                     |
| 定向 Integration Vitest（含 scope）                                            | 5 files / 26 tests PASS                                                                    |
| Integration 全套                                                               | 167 files / 1115 tests PASS；10 files / 20 tests SKIPPED                                   |
| Integration typecheck、切片 ESLint/Prettier、Python scaffold                   | PASS；Python 10 tests PASS                                                                 |
| WorkItem / TaskRequest / AgentOutput 自哈希、repo 引用                         | 3 自哈希 / 11 引用 PASS；不是人类签名                                                      |
| `check-work-items` / `check-handoffs`                                          | PASS / FAIL；后者仅基点 ACI-0226 缺 Task handoff                                           |
| 独立反例                                                                       | 姓名空键合并、重复 NEDL 编码 ID、跨诊所固定 ID、自填 env 和合成标签准入均复现；见 R3-1/2/3 |

当前主机没有 `psql`/`docker`；未执行真 PostgreSQL 0048 迁移、跨诊所 PK/并发、事务回滚和失败审计，亦未执行全量 `pnpm verify`（ACI-0226 交接门禁先阻断）。未访问真实患者、Medplum/ERPNext、live 外部来源、浏览器/E2E、部署。知识参考层不是病历；`clinic.p0.core` v1 生产钉扎不变，ADR-035 仍 Proposed；没有独立临床会签或发布许可。

本轮仅新增 r3 独立报告、追加交接、更新锁与临时快照；不修改候选业务代码/WorkItem 状态，不 merge/push/deploy。先前 r1/r2 FAIL 报告保留。
