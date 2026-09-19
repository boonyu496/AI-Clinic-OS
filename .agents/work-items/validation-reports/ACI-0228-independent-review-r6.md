# ACI-0228 / WP-2.1 第六轮 exact SHA 独立复核

- `codex@host` 独立复核 `cursor@host` 候选 `5c2d3ecba3b1decb64131a8bd98c6b71363cc0b2`；上一 FAIL `c0376ba72df5b049b8032b39098767d7daeffe38`；2026-09-17 Asia/Shanghai。
- 从共享 Git 对象克隆至 `C:/Temp/clinic-aci0228-review-5c2d3ec`，detached checkout exact SHA，9/9 AgentOutput changed_paths 一致；未切换共享 dirty main、未读实施者 D: 未提交内容、未修改候选业务代码。
- **结论：FAIL / REQUEST_CHANGES，仅 R5-1 文件归属边界未关闭。** 四标记加无效 `items` 的上一轮反例已修复；但新“规范产物”谓词仅查药品行形状，仍可将包含未登记编码及私人字段的自定义文件判成本工具产物而覆盖/删除。R4-1 产品映射、R4-2 入库目录以及此前 UUID/事务结构未见回退；不要重做这些通过项。

## 唯一可执行返修条件：R6-1 / P2

`tools/knowledge-ingestion/scripts/import_western_reference.py:315-378` 的 `is_canonical_generated_item` 接受任意非空 `nedlCode`、任意通用名，只需计算公开 UUID v5；还允许额外 `ownerNote` 等字段。它既不核对已登记的 SYN-001/SYN-002 产品目录，也不证明文件由工具生成。`write_payload_atomically` 与 `fail_run` 共用此判断，故一个自定义路径可被误认归属。

独立临时目录探针：`--output private-notes.json`，预先写入完整 DRAFT/STAGED 合成信封、`SYN-UNLISTED` 的合法 UUID v5 药品行，且行内有 `ownerNote: KEEP`。这不是已登记夹具行，也不是本工具先前写出的文件；实测 `is_confirmed_generated_artifact=True`，正常运行退出 0 且原字节被覆盖，`--live-nmpa` 退出 2 且文件被删除。候选自身 `canonical_generated_payload()` 测试亦使用未登记的 `SYN-STALE`，说明目前“规范”只表示字段形状。

请停止用可自填 JSON 内容推断**自定义路径的文件所有权**。明确实现：对于 `--output` 指向的任何非默认路径，若文件已存在，正常导入拒绝覆盖，所有失败路径均不得删除，**不论信封或 `items` 多么完整**；新路径仍允许原子生成。默认受控输出路径可保留重跑/陈旧产物处理，但必须仅处理可验证的本工具先前产物，不能把任意合法形状的手写文件当作归属凭据。增补“自定义已存在文件＋完整信封＋未登记编码/额外私人字段”的成功、live、坏 JSON、缺文件负例，比较原字节；保留默认产物可重跑的正例。不要再仅增加一个字段形状检查来绕过该反例。

## 独立测试和未验证

| 检查                                                                             | 结果                                                |
| -------------------------------------------------------------------------------- | --------------------------------------------------- |
| exact SHA、9/9 差异清单、`c0376ba..5c2d3ec` diff --check、offline frozen install | PASS；267 缓存包、零下载                            |
| Python scaffold                                                                  | 18 PASS                                             |
| 定向 Integration Vitest                                                          | 4 files / 28 PASS                                   |
| Integration 全套                                                                 | 167 files / 1120 PASS；10 files / 20 SKIPPED        |
| Integration tsc、切片 ESLint/Prettier、check-work-items、3 工单 JSON 自哈希      | PASS                                                |
| check-handoffs                                                                   | FAIL；基点 ACI-0226 Task handoff 缺失，非本候选新增 |
| 独立文件所有权探针                                                               | FAIL；自定义完整伪产物被覆盖、删除                  |

本机无 `psql`/`docker`，未执行真 PostgreSQL 0048 主键、事务回滚/并发/tenant-clinic 隔离及审计持久化；未运行全量 `pnpm verify`（ACI-0226 handoff 基点失败）。未 live NMPA/NEDL、clone、794 官方行、WP-2.2/2.3、L4、临床审核、浏览器 E2E、部署。知识参考 DRAFT/STAGED 不是患者病历或 ERP 库存；fake/静态 PASS 不能升格为真实集成/生产验收。

本轮仅新增 r6 独立报告、追加交接、更新锁与临时快照；WorkItem 保持 `AWAITING_VALIDATION`，不 merge/push/deploy。Cursor 只修 R6-1 路径级边界并给 exact SHA；非实施者重审该负例，真库及完整门禁另补。旧报告保留。
