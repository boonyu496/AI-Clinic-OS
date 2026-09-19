# ACI-0228 / WP-2.1 第二轮 exact SHA 独立复核

- 实施者 `cursor@host`，独立复核者 `codex@host`；2026-09-17，Asia/Shanghai。
- 新候选 `c97d1a5317dad031c2d6863cf763915ad837a55f`；上轮 FAIL `ee4e41169e91010f8139bae849f46678521a851f`；Phase 1 parent `60ff8703d5aafd07d50c84afb74a81d4858c6424`；base `e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- **结论：FAIL / REQUEST_CHANGES。** C1 已新增真正的导入入口、C2 release/drug/成功审计现共用 `PostgresSqlDatabase.transaction`；原“无入口、逐条自动提交”结构问题已关闭。以下实证缺陷使现行夹具仍无法按 0048 真库合同写入，也未守住合成来源与身份合并边界。此结论不是 Phase 1/0048 真库验收、ADR-035 接受、L4 或 merge/push/deploy 许可。
- 来源：从共享仓库 Git 对象克隆到本机独立 `C:/Temp/clinic-aci0228-review-c97d1a5`，detached checkout exact SHA、clean；没有使用共享 dirty main 或实施者隔离树的未提交文件。主机 `D:/chengxu/clinic-os-phase2-candidate` 不可见。

## 给 Cursor 的集中返修要求

1. **R2-C1 / P1：夹具主路径的药品 ID 与实际 SQL 类型不兼容。** `tools/knowledge-ingestion/scripts/import_western_reference.py:160` 输出 `drug:nedl:SYN-001`；`services/integration/migrations/0048_knowledge_reference_catalog.sql:73-74` 定义 `knowledge_reference_drug.id UUID PRIMARY KEY`，`knowledge-reference-catalog-repository.ts` 原样传参。独立 `uuid.UUID()` 探针对默认 ID 报 `ValueError`；当前端到端测试只在内存仓储读回，SQL fake 也接受任意字符串，不能证明“写入 knowledge_reference_drug”。请为每条稳定生成合法 UUID（并校验 CLI 的 release/audit UUID），保持同一夹具可复现；增补按 0048 类型合同校验的测试。真实 PostgreSQL 可用前只可称软件/合同子检查通过，不能称 INTEGRATION-VERIFIED。
2. **R2-C3 / P1：歧义身份仍可静默拼接。** `unique_match(..., nedl_approval)`（Python:101-122）分别只与 NEDL 批准号比较；默认 NEDL 没有批准号。独立探针同名 NMPA 批准号 A、yuanyanyao 批准号 B，合并结果仍是 `approvalNumber=A` + B 来源 `pinyin`，未报冲突。NEDL 内自身两个同名但不同编码也会生成两行并以 CLI 成功输出，直到后续 TS 阶段才拒绝。请在合并前对所有来源的可用复合身份（至少批准号、剂型/规格冲突、NEDL 编码及来源）交叉校验；无足够身份时保留独立未匹配行/拒绝合并，不按单一通用名猜测。覆盖跨来源不一致、NEDL 自身同名、同名多批准号、完全匹配四组；失败 CLI 不产生可被下一步误用的成功 payload。
3. **R2-C4 / P1：新持久化入口未限于本工单的合成夹具，也未建立可信操作身份。** `knowledge-western-import-entry.ts:259-279` 接受任意 JSON 路径和 `sourceKind`/`licenseKind`，只验证行 `dataSource` 属于宽泛枚举；`stage-western-knowledge.ts:25-83` 仅拒绝 `--live-*` 字面标志，`--tenant-id`/`--actor-role` 是自填值。独立 TS 探针以 `sourceKind=NMPA_PUBLIC_QUERY, licenseKind=NMPA_PUBLIC_QUERY, datasetId=unverified-live` 成功保存一行（`ok=true`），无 Python 合成 `persistStatus` 或来源绑定。这允许非夹具数据伪装为本 WP-2.1 已导入，且审计 actor/role 与租户没有已验证授权。请收紧此 CLI 到合成、未持久化的受控 payload，拒绝 live/official/source/license 越界及无来源证明输入；以可信执行身份/最小权限与允许诊所范围约束入库，不能把命令行角色当授权。负例必须从真实 CLI/文件入口到零行、失败审计；同时处理前次成功输出文件在本次合并失败后仍存在的陈旧 payload 重放风险。
4. **R2-C2 / P2：只把内容哈希唯一约束映射为内容冲突。** `knowledge-reference-catalog-repository.ts:58-64,157-174` 把任何 PostgreSQL `23505`（包括 drug/release/audit ID 的主键冲突）都改写为 `KNOWLEDGE_CONTENT_HASH_CONFLICT`。按 `constraint` 名区分并给稳定的 ID/审计冲突语义，保留事务回滚；分别注入内容哈希唯一约束和主键唯一约束错误，断言故障分类及失败审计行为。不得以 mock 排队器的串行化代替真实数据库并发证据。

这四项都只在 WP-2.1 导入与身份/审计边界内。Cursor 不必重写已通过的事务结构，不得扩到 WP-2.2/2.3、794 官方行、live/clone、L4、临床会签或基点 ACI-0226 治理修复。返修给新 exact SHA、parent/base、四组负例及故障恢复证据，由非实施者继续复核；若环境无法提供真 PostgreSQL，保持该验收层级 BLOCKED 而非反复把 mock PASS 升格。

## 本轮实际检查与未验证边界

| 检查                                                                       | 结果                                                                              |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| clean detached exact SHA；`ee4e411..c97d1a5` changed_paths 19/19；差异空白 | PASS                                                                              |
| offline frozen install                                                     | PASS，267 cached packages，0 downloads，未改 lockfile                             |
| 定向 Vitest（导入入口、仓储、CLI、领域、scope）                            | 5 files / 19 tests PASS；内存仓储与 SQL fake                                      |
| Integration 全套 Vitest                                                    | 167 files / 1108 tests PASS；10 files / 20 tests SKIPPED                          |
| Integration typecheck、切片 ESLint、目标 Prettier；Python scaffold         | PASS；Python 8 tests PASS                                                         |
| WorkItem/TaskRequest/AgentOutput 自哈希与 repo 引用；changed_paths         | 3 自哈希、11 引用、19/19 路径 PASS；哈希非人类签名                                |
| `check-work-items` / `check-handoffs`                                      | PASS / FAIL；后者仅基点 ACI-0226 缺 Task handoff                                  |
| 独立身份/UUID/来源探针                                                     | 非 UUID、A/B 交叉拼接、NEDL 同名双行、非合成来源 `ok=true` 均复现；见 R2-C1/C3/C4 |

未运行完整 `pnpm verify`（ACI-0226 基点交接门禁既有阻断）；当前主机无 `psql`/`docker`，没有真实 PostgreSQL 0048 迁移、事务/回滚、唯一性/并发、跨诊所的集成证据。未访问远端 NMPA/NEDL/GitHub、真实患者、Medplum/ERPNext、浏览器/E2E/部署。单元/假事务的 1108 PASS 不代表真实数据库、人工审核、临床安全或生产就绪。知识仍非病历，生产 `clinic.p0.core` v1 未改，ADR-035 Proposed。

本次不修改被审候选、WorkItem 状态或共享业务代码；仅新增长期独立报告、交接与锁/临时快照。旧 VR-022801 FAIL 报告保留。
