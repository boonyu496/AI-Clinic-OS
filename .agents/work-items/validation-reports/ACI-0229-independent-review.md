# ACI-0229 / WP-2.2 exact SHA 独立复核

- `antigravity@host` 独立复核 `cursor@host` 候选 `5386fcaaa0f002c3b32e1c99e2d4054086ac6b26`（分支 `candidate/knowledge-phase2-wp22`）；父提交为已验证通过的 WP-2.1 `fded750448ed6d7c30e8e35beabbdc6a30529f71`；2026-09-17 Asia/Shanghai。
- 从共享 Git 对象克隆至 `C:/Temp/clinic-aci0229-review-5386fca`，detached checkout exact SHA，27/27 AgentOutput changed_paths 一致；未切换共享 dirty main、未读实施者 D: 未提交内容、未修改候选业务代码。
- **结论：PASS。** 本切片将合成中医夹具成功导入为 DRAFT / STAGED 知识参考行。合并严格依据显式 `herbCode`/`formulaCode`/`textCode`/`code` 编码，坚决不按名称猜测；方剂组成严格绑定当前导入产物中已存在的饮片；古籍原文强制约束为「合成示范原文，非古籍全文。」，侵入性古籍/说明书散文均被拦截；live clone、官方 GB/T 抓取与预审核升格均被拒绝；自定义输出文件所有权保护（R6-1 模式）得到严格遵循；WP-2.1 西药导入路径仍保持拒绝 `TCM_HERB`，未见回退。

## 独立对抗性验证与负例关闭项

1. **外部源抓取与克隆完全阻断**：
   - 探针传入 `--clone-tcm-db`、`--clone-ancient-books`、`--clone-tcmoc`、`--live-gbt15657` 均退出码 2，报 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`，拒绝一切 live 请求。
2. **显式编码与方剂组成闭环**：
   - 方剂 `composition` 若引用未在当前合并饮片列表中登记的 `herbCode`，立即退出码 2，报 `KNOWLEDGE_AMBIGUOUS_IDENTITY` 失败关闭，产物文件不写入。
   - 编码复用（重复 `herbCode`/`formulaCode`/`textCode`/`code`）均触发 `KNOWLEDGE_AMBIGUOUS_IDENTITY` 失败关闭。
3. **版权与古籍原文保护**：
   - 古籍原文若非固定示范标记「合成示范原文，非古籍全文。」，或包含真实古代典籍大段正文，立即退出码 2，报 `KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN`。
   - 饮片、方剂、穴位中若携带 `indications`、`labelProse`、`functions`、`location` 等非身份散文，均被 `assert_no_prose` 拦截，报 `KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN`。
4. **诊断系统与许可受控**：
   - 诊断 `codeSystem` 必须为 `"urn:ai-clinic:synthetic-gbt-15657:test"`，传入官方系统报 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`。
   - 夹具 `licenseKind` 必须为 `"SYNTHETIC_TEST_ONLY"`，传入 `COMMERCIAL` 等报 `KNOWLEDGE_ROW_INVALID`。
   - 夹具 `reviewStatus` 若标记为 `APPROVED` 或 `PUBLISHED`，报 `KNOWLEDGE_REVIEW_NOT_AUTHORIZED`，拒绝预先批准。
5. **输出路径所有权保护**：
   - 已存在的自定义 `--output` 文件，正常运行拒绝覆盖（报 `refusing to overwrite existing output`），所有失败路径（克隆、坏 JSON、缺文件）均不删除，原文件字节 100% 保持未改。
   - 新自定义路径可正常原子写入。
6. **WP-2.1 兼容性回归**：
   - 运行西药导入脚本 `import_western_reference.py` 传入含 `TCM_HERB` 的夹具，稳定报 `KNOWLEDGE_TCM_HERB_NOT_IN_WP21` 拒绝，西药安全边界未被破坏。

## 独立测试和未验证

| 检查                                                                                         | 结果                                                |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| exact SHA、27/27 差异清单、`fded750..5386fca` diff --check、offline frozen install           | PASS；267 缓存包、零下载                            |
| Python scaffold（`test_ingestion_scaffold.py`）                                              | 27 PASS                                             |
| 定向 Integration Vitest（WP-2.2 3 个 + WP-2.1 4 个）                                         | 7 files / 38 PASS                                   |
| Integration 全套 Vitest                                                                      | 170 files / 1130 PASS；10 files / 20 SKIPPED        |
| Integration tsc、切片 ESLint/Prettier、check-work-items、3 工单 JSON 自哈希、11 处 repo 引用 | PASS                                                |
| check-handoffs                                                                               | FAIL；基点 ACI-0226 Task handoff 缺失，非本候选新增 |
| 独立对抗性探针（38 项负例与正例测试）                                                        | 38/38 PASS；字节级与错误码完全符合预期              |

本机无 `psql`/`docker`，未执行真 PostgreSQL 0048 主键、事务回滚/并发/tenant-clinic 隔离及审计持久化；未运行全量 `pnpm verify`（因基点 ACI-0226 handoff 缺失阻断）。未 live clone、官方 GB/T 抓取、全文古籍、WP-2.3 审核升格、L4、临床审核、浏览器 E2E、部署。知识参考 DRAFT/STAGED 不是患者病历或 ERP 库存；fake/静态 PASS 不能升格为真实集成/生产验收。

## 结论与后续

本轮独立复核结论为 **PASS**。

- 本轮仅新增本独立复核报告（`.md` / `.json`）、追加长期交接记录、覆盖系统临时交接快照、释放在岗锁；未修改候选业务代码，不自行 merge/push/deploy。
- 候选已满足工单 ACI-0229 软件切片验收标准，具备提交所有者人类门禁审批（Human Gate `approval_principal: project_owner@ai-clinic-os`）条件。
