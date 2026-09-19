# ACI-0228 / WP-2.1 第七轮 exact SHA 独立复核

- `antigravity@host` 独立复核 `cursor@host` 候选 `fded750448ed6d7c30e8e35beabbdc6a30529f71`；上一 FAIL `5c2d3ecba3b1decb64131a8bd98c6b71363cc0b2`；2026-09-17 Asia/Shanghai。
- 从共享 Git 对象克隆至 `C:/Temp/clinic-aci0228-review-fded750`，detached checkout exact SHA，9/9 AgentOutput changed_paths 一致；未切换共享 dirty main、未读实施者 D: 未提交内容、未修改候选业务代码。
- **结论：PASS。** VR-022806 要求的 R6-1 自定义输出路径文件所有权边界已彻底闭合：对于 `--output` 指向的任何非默认路径，若文件已存在，正常导入无条件拒绝覆盖（exit 2，提示 `refusing to overwrite existing output`），所有失败路径（`--live-nmpa`、坏 JSON、缺文件、TCM 草药等）均不删除已存在的自定义文件，严格保留原文件字节；新自定义路径仍可原子生成；默认受控输出路径（`data/processed/western-reference-draft.json`）仅在已验证为规范生成产物时允许覆盖重跑或在失败时清理陈旧产物。此前通过的 R4-1 显式产品映射、R4-2 入库目录匹配、R5-1 规范产物判定、UUID/行 ID 租户隔离等均未发生回退。

## 独立确认关闭项：R6-1 / P2

`tools/knowledge-ingestion/scripts/import_western_reference.py` 实现了 `is_default_controlled_output` 与 `may_replace_or_discard_output`：

1. 任何非默认路径，`is_default_controlled_output(path)` 恒为 `False`，`may_replace_or_discard_output(path)` 恒为 `False`。
2. `write_payload_atomically`：自定义输出文件若已存在，直接抛出 `MergeError("KNOWLEDGE_ROW_INVALID", "refusing to overwrite existing output ...")`，退出码为 2，原文件原字节绝不修改。
3. `discard_stale_generated_output`：自定义路径由于 `may_replace_or_discard_output` 为 `False`，在任何失败路径（`fail_run`）下均绝不执行 `unlink`，原文件原字节绝不丢失。
4. 默认受控路径 `DEFAULT_OUTPUT`：仅当存在且为规范生成产物（完整信封与合法药品行，`sourceIdentityId` 绑定 `nedl:{code}`）时，才允许正常重跑覆盖或在失败时清理陈旧产物；若默认路径被置入非规范外部文件，同样拒绝覆盖且失败不删。

独立临时目录探针验证：

- 场景 1（已存在自定义文件＋完整信封＋未登记 NEDL 编码＋私人字段 `ownerNote`）：
  - 正常运行退出 2，提示 `refusing to overwrite existing output`，原字节 100% 保留。
  - `--live-nmpa` 退出 2，文件未删除，原字节 100% 保留。
  - 坏 JSON 夹具退出 2，文件未删除，原字节 100% 保留。
  - 缺失夹具退出 2，文件未删除，原字节 100% 保留。
  - TCM 草药夹具退出 2，文件未删除，原字节 100% 保留。
- 场景 2（新自定义路径不存在）：
  - 正常运行退出 0，原子写入成功，2 行生成产物完整。
- 场景 3（默认受控路径）：
  - 规范产物在成功时可安全重跑覆盖；在 `--live-nmpa` 失败时陈旧产物被清理。
  - 非规范外部文件置于默认路径时，成功拒绝覆盖，失败拒绝删除，原字节完整保留。

## 独立测试和未验证

| 检查                                                                                         | 结果                                                |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| exact SHA、9/9 差异清单、`5c2d3ec..fded750` diff --check、offline frozen install             | PASS；267 缓存包、零下载                            |
| Python scaffold（`test_ingestion_scaffold.py`）                                              | 22 PASS                                             |
| 定向 Integration Vitest（4 个测试文件）                                                      | 4 files / 28 PASS                                   |
| Integration 全套 Vitest                                                                      | 167 files / 1120 PASS；10 files / 20 SKIPPED        |
| Integration tsc、切片 ESLint/Prettier、check-work-items、3 工单 JSON 自哈希、11 处 repo 引用 | PASS                                                |
| check-handoffs                                                                               | FAIL；基点 ACI-0226 Task handoff 缺失，非本候选新增 |
| 独立自定义路径与默认路径覆盖/删除探针（16 项自定义 + 9 项默认路径）                          | 全部 PASS；字节级完全符合预期                       |

本机无 `psql`/`docker`，未执行真 PostgreSQL 0048 主键、事务回滚/并发/tenant-clinic 隔离及审计持久化；未运行全量 `pnpm verify`（因基点 ACI-0226 handoff 缺失阻断）。未 live NMPA/NEDL、clone GitHub、794 官方行、WP-2.2/2.3、L4、临床审核、浏览器 E2E、部署。知识参考 DRAFT/STAGED 不是患者病历或 ERP 库存；fake/静态 PASS 不能升格为真实集成/生产验收。

## 结论与后续

本轮独立复核结论为 **PASS**。

- 本轮仅新增 r7 独立报告（`.md` / `.json`）、追加交接记录、更新在岗锁与系统临时快照；未修改候选业务代码，不自行 merge/push/deploy。
- 候选已满足工单 ACI-0228 软件切片验收标准，具备提交所有者人类门禁审批（Human Gate `approval_principal: project_owner@ai-clinic-os`）条件。
