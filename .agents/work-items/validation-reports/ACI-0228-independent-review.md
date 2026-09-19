# ACI-0228 / WP-2.1 exact SHA 独立复核

- 复核人：`codex@host`；实施人：`cursor@host`；2026-09-17，Asia/Shanghai。
- 候选：`ee4e41169e91010f8139bae849f46678521a851f`；父提交 Phase 1：`60ff8703d5aafd07d50c84afb74a81d4858c6424`；base：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- 结论：**FAIL / REQUEST_CHANGES**。不修改候选业务代码，不接受候选、不升级工单、不 merge/push/deploy。所称“合并后写入 knowledge_reference_drug”在此 SHA 不成立；已有测试只证明独立的领域函数、内存仓储、SQL mock 和 Python dry-run。Phase 1 0048 真库验证仍独立 BLOCKED，ADR-035 仍 Proposed。
- 独立只读来源：从共享仓库 Git 对象克隆到 `C:/Temp/clinic-aci0228-review-ee4e411`，detached checkout exact SHA；候选 Git 工作树 clean。主机 `D:/chengxu/clinic-os-phase2-candidate` 不可见，故未把共享 dirty main 或实施者隔离树未提交内容作为候选证据。

## 必须一次性返修的根因与验收条件

1. **C1 / P1：入库链路未接通。** `tools/knowledge-ingestion/scripts/import_western_reference.py:91-119` 仅输出 `dryRun: true` JSON；输出行没有 `id`，没有 tenant/clinic/actor/correlation/release 元数据。`stageWesternKnowledgeRelease` 与 `saveStagedRelease` 在非测试代码中没有调用点（`git grep` 仅命中声明和测试）。因此没有把夹具经授权、校验、暂存写入 `knowledge_reference_drug` 的可执行路径。请提供一个仅限合成夹具、显式诊所作用域的受控导入入口，接通 Python/等效转换、领域校验、仓储保存和审计；输入必须有来源、许可、稳定 ID、tenant/clinic、actor、correlation。默认不得接 live/clone、不得公开 L4 路由。端到端测试从夹具入口启动，断言持久层读回 DRAFT/STAGED 与准确行数；若有意只交 dry-run，须由所有者缩窄工单/交付声明，不能称“已写入”。
2. **C2 / P1：持久化不是原子操作，审计可在正式写入后失败。** `services/integration/src/database/knowledge-reference-catalog-repository.ts:75-122` 依次用独立 query 写 release、每行 drug、最后 audit；没有事务/rollback。第 N 行或 audit 失败会留下部分 release/drug，违反行数、重放和审计 fail-closed。内存实现同样没有原子性/重复约束。请在一个 DB transaction 内保存 release + 所有 drug + 成功 audit；失败回滚且以独立、可追溯的失败审计路径记录，失败审计不可假装成功。并发/重复哈希以数据库唯一约束为最终裁决，映射为稳定冲突结果；测试在中途 drug、audit 失败及并发/重复场景后断言无半批次、无可见成功假象。
3. **C3 / P1：Python 合并和失败关闭不满足工单。** `import_western_reference.py:35-85` 只拒绝 `reviewStatus == APPROVED`，按通用名建字典时同名行静默覆盖，直接透传 NEDL 的 `drugType`。独立内存探针给 NEDL `TCM_HERB` 和两个同名 NMPA 批准号，实际输出 `TCM_HERB`，批准号取后一个；`dataSource` 却称已合并。请在夹具入口严格校验允许药品类型/来源状态/许可/身份字段，拒绝 TCM_HERB、重复或歧义匹配、非身份正文及冲突来源，不以单一通用名自动绑定注册号；可用显式复合身份键与冲突隔离，但不得静默猜测。负例要从 CLI/导入入口验证“失败、无输出写入/无数据库行、可追踪原因”，不只调用 TS 领域函数。

以上 C1-C3 均属本 WP-2.1 的源码返修，不要求 Cursor 顺带实现 WP-2.2/2.3、live 采集、794 行、L4 或修 ACI-0226/0227。返修后给新 exact SHA、parent/base、改动清单与完整负例矩阵，由非实施者再次复核；不要以增添 mock 断言代替实际写入和故障恢复证据。

## 本次实跑与边界

| 检查                                                            | 实际结果                                                       |
| --------------------------------------------------------------- | -------------------------------------------------------------- |
| detached SHA / parent 差异空白 / offline frozen install         | PASS；267 cached packages，0 download，`git diff --check` PASS |
| 定向 Integration Vitest（western/domain、repository、scope）    | 3 files / 7 tests PASS；仅内存/SQL mock/纯函数                 |
| Integration 全套 Vitest                                         | 165 files / 1096 tests PASS；10 files / 20 tests SKIPPED       |
| Integration `tsc --noEmit`、本切片 TS ESLint、目标文件 Prettier | PASS                                                           |
| Python ingestion scaffold                                       | 6 tests PASS；均不写 PostgreSQL                                |
| `check-work-items` / `check-handoffs`                           | PASS / FAIL；后者仅报告基点 ACI-0226 缺 Task handoff           |
| 自定义歧义/饮片内存探针                                         | 复现 `TCM_HERB` 和同名覆盖，C3 FAIL                            |

未运行真 PostgreSQL 0048 迁移/事务/回滚/跨诊所实测；前序 ACI-0227 也因环境缺真库证据而 BLOCKED。未跑全量 `pnpm verify`（已知 ACI-0226 交接门禁先阻断）；未触碰 live NMPA、NEDL PDF、GitHub、真实患者、Medplum/ERPNext、浏览器或部署。静态和 mock 绿灯不是 INTEGRATION-VERIFIED/E2E/生产许可。数据所有权仍是知识参考层，医生确认、租户隔离、审计与生产 `clinic.p0.core` v1 不得松动。

下一步：Cursor 仅按 C1-C3 在原候选隔离树返修并冻结新 SHA；真库/全量门禁仍列为独立环境/基点阻塞，恢复后补证，不能靠无限小修把 BLOCKED 伪装成 PASS。此次共享工作树只增加本报告与结构化报告、追加交接并更新在岗锁/临时快照；没有修改候选业务代码。
