# ACI-0228 / WP-2.1 第四轮 exact SHA 独立复核

- 验证主体 `codex@host`，实施主体 `cursor@host`；2026-09-17 Asia/Shanghai。
- 候选 `967b79c6c03ffdc8e1e96702737943dd226e2539`，上一 FAIL `0c7ed0d0b2407a320698ae4354dc9499d8101a60`。从共享 Git 对象在 `C:/Temp/clinic-aci0228-review-967b79c` 独立 detached checkout exact SHA；未切换共享 dirty main，未读实施者 D: 未提交内容，未修改候选业务代码。
- **结论：FAIL / REQUEST_CHANGES。** R3-1 的全局主键、R3-2 的空键/重复编码、R3-4 的失败路径清理已有实质改善；但同名弱键仍可能误并入不同批准产品，入口的生成标记仍可自填、任意合成行可成功入库。另有成功路径覆盖非生成文件。三个问题与前轮验收条件同属身份/来源/输出边界，应一次性关闭，而非继续逐次补标签。

## 一次性返修条件（只改 WP-2.1 范围）

1. **R4-1 / P1：剂型单一重合不是药品产品身份。** `import_western_reference.py:88-95,211-220` 的 `any` 使“同名＋同为片剂”即可吸收另一个批准号和厂商。独立探针：NEDL `SYN-1/合成同名药/片剂`，NMPA 同名、片剂、批准号 `国药准字HOTHER`、制造商“另一个厂商”；`merge_rows` 输出 `dataSource=NEDL_NMPA_MERGED_FIXTURE`，将该批准号/厂商归到 `SYN-1`，虽没有共同批准号或可核查的 NEDL→NMPA 映射。请以确定的产品身份键或夹具内受控交叉映射约束 NMPA/yuanyanyao 关联；仅通用名、剂型，甚至剂型+规格，不足以推断注册产品。无证据时保留 NEDL-only 或失败，不拼批准号/厂商。测试必须同时覆盖同名同剂型异批准号的负例、现有 SYN-001 的确证正例、NMPA→yuanyanyao 的关联链。
2. **R4-2 / P1：`generatedBy` 和允许名单不是产物完整性。** `knowledge-western-import-entry.ts:184,246-275,542-568` 只比较自填字符串、可自填的 `nedlCode` 和数据源；`sourceIdentityId` 甚至可缺省。独立入口探针传 `ten_a/cli_a/importer@host`、合法 UUID 和手填合成元数据，行 `SYN-FORGED / Forged arbitrary name / FAKE` 不存在于三份已提交夹具，结果 `ok=true`、药品 1、成功审计 1。允许名单限制字符串取值，却不验证提交的夹具来源/内容，亦非 IAM。请固定可审计的三份夹具清单/哈希及明确的跨来源身份映射，或等效地验证受控生成产物的规范化内容/完整性；持久化入口验证后才接受行，不可仅信任 JSON `generatedBy`、`sourceKind`、环境变量或 NEDL-looking 字符串。测试从 CLI/file 入口覆盖篡改行、缺失/错误来源身份、伪造标记，确认零 release/drug/成功审计；保留受控合成夹具正例。若需真实操作者权限，另走正式 IAM/ADR 门禁；本次不能把建设期 allowlist 称作临床授权。
3. **R4-3 / P2：成功写入仍会覆盖任意自定义输出及固定临时文件。** `import_western_reference.py:276-283,323` 用固定 `<output>.wp21-tmp` 的 `write_text` 和 `replace`；独立临时目录探针先写 `notes.json=USER NOTES`，以 `--output notes.json` 执行正常夹具，退出 0 且用户文件被替换。`<output>.wp21-tmp` 如预存也会被截断。失败清理只删除标记产物的修复不能保护成功路径。请在成功和失败路径都只替换经验证的本工具产物，已有其他文件则拒绝且保持原样；使用唯一、安全创建的临时文件并在失败时只清理本次临时文件。加上正常输出、非生成物、预存临时名、坏 JSON/缺文件/live 标志回归。

以上可以用一个固定、版本化的合成输入/身份映射清单同时解决 R4-1/R4-2，避免引入 live/IAM/工作包 2.2/2.3。复核者不要求在本轮开发真实 794 行、NMPA 采集、GitHub clone、L4 或生产部署；不得通过把假行标成 synthetic、只新增正向 fake 测试来关闭这两个负例。

## 已验证与边界

| 检查                                                                                   | 独立结果                                                                         |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| exact SHA detached、15 项差异、`0c7ed0d..967b79c` diff --check、offline frozen install | PASS；安装 267 缓存包、零下载；生成的 Python `__pycache__` 仅在本地验证 checkout |
| Python ingestion scaffold                                                              | 13 PASS                                                                          |
| 定向 Integration Vitest                                                                | 4 files / 27 PASS                                                                |
| Integration 全套                                                                       | 167 files / 1119 PASS；10 files / 20 SKIPPED                                     |
| Integration `tsc --noEmit`、切片 ESLint/Prettier、`check-work-items`                   | PASS                                                                             |
| `check-handoffs`                                                                       | FAIL；候选基点 ACI-0226 缺 Task handoff，非本候选新增                            |
| 独立反例                                                                               | R4-1 误并字段；R4-2 伪造行入库且成功审计；R4-3 外部文件被覆盖：均复现            |

未运行真 PostgreSQL 0048（当前主机无 `psql`/`docker`），因此不能证明数据库事务、主键、回滚、并发、隔离和审计持久化；未运行全量 `pnpm verify`（已有 ACI-0226 handoff 基点失败）；未 live 采集、浏览器 E2E、Medplum/ERPNext、部署。`knowledge_reference_drug` 是知识参考层而非病历；仅 DRAFT/STAGED，正式审核、生产启用与 ADR-035/L4 均无授权。软件测试 PASS 不等于 Integration/E2E/Production 验收。

本轮只记录独立报告/交接/锁与临时快照；WorkItem 保持 `AWAITING_VALIDATION`，不 merge/push/deploy。待新的 exact SHA 且三项负例关闭后由非实施者重审，并另补真实 PostgreSQL 与完整门禁。
