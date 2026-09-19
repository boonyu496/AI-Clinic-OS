# ADR-035 / Knowledge Phase 1：exact SHA 独立复核入口检查

- 检查人：`codex@host`；交接声明实施人：`cursor@host`（包含接管的 `antigravity@host` 草稿）。
- 时间：2026-09-16 22:16 GMT+8。
- 结果：`BLOCKED`，未完成 exact SHA 独立复核，不能用于候选验收或 owner acceptance。
- 范围：ADR-035 所关联的 Phase 1 / WP-1.1、WP-1.2、WP-1.3；不是授权实施 L4。
- 观察到的仓库 HEAD：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`；这只是当前基点，不是包含本切片的候选 SHA。
- 候选 SHA / base SHA / 受控 WorkItem：未取得。本记录为入口阻塞记录，不代替绑定 WorkItem 和固定候选的结构化 ValidationReport。

## 当前证据

已读取在岗锁、最新长期交接、临时快照、多 AI 协作总纲、`.agents/README.md`、文档索引与 ADR-035；读取实施计划用于定位范围。

| 检查                                                   | 结果       | 证据与限制                                                                              |
| ------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------- |
| 复核人与交接声明实施人不同                             | PASS       | 本次未修改候选业务代码；只是入口主体核对，非安全验收                                    |
| 固定候选可复现                                         | BLOCKED    | 最新交接未给 candidate/base SHA；共享树存在大量未提交及未跟踪变更                       |
| 当前 HEAD 包含切片关键文件                             | FAIL       | `git ls-tree -r --name-only HEAD --` 查询下列三文件为空；`git status --short` 均为 `??` |
| 本地其他提交可定位该切片                               | BLOCKED    | `git log --all --format='%H %s' --` 查询下列三文件无输出；不排除尚未提供的外部候选      |
| 临床规则、哈希、迁移、采集授权、安全审计及回滚实施复核 | NOT TESTED | 未取得固定候选，未做逐文件实现结论                                                      |
| Vitest / 类型检查 / Python / 全量 verify               | NOT TESTED | 未运行，不能把可变共享树测试当作 exact SHA 验证；实施者所报 PASS 不计入独立证据         |
| 真数据库迁移、真实 Provider、采集、浏览器 E2E、部署    | NOT TESTED | 未执行，无新增外部操作授权                                                              |

关键未跟踪文件：

- `docs/adr/ADR-035-L4-MEDICATION-CANDIDATES.md`
- `services/integration/src/domain/tcm-prescription-safety.ts`
- `services/integration/migrations/0048_knowledge_reference_catalog.sql`

## 下一步（由实施者整理，不由复核者混合提交共享树）

1. 在隔离工作树整理仅本切片候选，保护共享树全部现有改动；提供完整 40 位 candidate SHA、base SHA 和明确 diff 范围。
2. 提供受控 WorkItem/批准范围、逐文件清单，标明承接草稿及依赖提交；若依赖此前未提交改动，列出组合范围供独立复核，不能只抽取关键文件。
3. 将自验命令与输出绑定 candidate SHA；状态保持 `AWAITING_VALIDATION`。提交冻结不等于 push/merge/deploy 授权，外部操作仍须所有者单独确认。
4. 非实施者在固定候选上逐文件复核、运行相应安全回归、迁移及采集测试，形成绑定 WorkItem 的独立 ValidationReport。

ADR-035 当前文本标记 `Proposed`；本次不接受该 ADR，不会签中药包，不提高实施、集成、E2E 或生产等级。Medplum/FHIR 临床事实、ERPNext 运营事实、知识参考层归属及权限/审计/显式医生签署边界均不改变。
