# ACI-0228 / WP-2.1 第五轮 exact SHA 独立复核

- 复核人 `codex@host`，实施人 `cursor@host`；2026-09-17 Asia/Shanghai。候选 `c0376ba72df5b049b8032b39098767d7daeffe38`，上一 FAIL `967b79c6c03ffdc8e1e96702737943dd226e2539`。
- 独立来源：共享仓库 Git 对象克隆至 `C:/Temp/clinic-aci0228-review-c0376ba`，detached checkout exact SHA；13/13 AgentOutput 差异路径一致。未切换共享 dirty main、未读实施者 D: 未提交内容、未修改候选业务代码。
- **结论：FAIL / REQUEST_CHANGES（仅剩 R4-3 文件归属子项）。** R4-1 与 R4-2 的原反例已关闭；R4-3 对普通非生成文件与固定临时文件也已关闭。但现有输出的“本工具产物”判定仍只靠四个可自填的 JSON 字段，导致任意带这些字段的自定义文件在成功时被覆盖、失败时被删除。这是有实证的数据丢失边界，不是要求实现 IAM/live 或重新修改已通过的药品身份逻辑。

## 已独立确认关闭

- **R4-1：** 三份默认 fixture 的 SHA256 与 `wp21-import-allowlist.json` 匹配；无登记 `productLinks` 时，同名同剂型不同批准号探针产出 `NEDL_SYNTHETIC`、批准号为空。默认正例两行分别是 SYN-001/NEDL+NMPA、SYN-002/NEDL-only；产品映射不再由剂型推断。
- **R4-2：** Integration 要求 `sourceIdentityId`，逐字段匹配仅两行受控目录，`SYN-FORGED` 负例被拒且无成功审计。目录仍只是建设期合成内容约束，不能视为真实来源或操作者 IAM。内存仓储另证同诊所两个不同内容 release 可并存，相同 NEDL 编码的持久化行 ID 不同；真 PostgreSQL 0048 仍未验证。
- **R4-3 的普通路径：** `--output` 指向普通 `notes.json` 时退出 2 且原内容保留；预存固定 `.wp21-tmp` 不再被截断，新写入使用 `mkstemp`。

## 唯一返修要求：R5-1 / P2

`tools/knowledge-ingestion/scripts/import_western_reference.py:316-334,337-353,362-408` 的 `is_confirmed_generated_artifact` 仅检查 `generatedBy`、`persistStatus`、`licenseKind`、`datasetId` 四个自声明字段，不验证 `items` 或文件确是本工具产物。独立探针在临时目录写入 `notes.json`，内含上述四字段以及 `items:[{"ownerNote":"KEEP"}]`（没有合法药品行）：

- 正常默认夹具执行 `--output notes.json`：退出 0，`ownerNote` 丢失，用户文件被替换。
- 同一文件执行 `--live-nmpa --output notes.json`：退出 2，文件直接被删除。

请使**成功替换与失败清理共用真正受控的产物判定**：最小可行方案是现有自定义输出路径只允许新建，不替换/删除任何已存在的自定义文件；如需重跑覆盖，仅在固定受控输出位置且现有内容与可验证的本工具规范产物匹配时替换/清理。也可采用等效的完整性校验，但不能再只信任四个可复制的字符串。保留现有正常重跑和陈旧产物处理能力，增加“带四标记但 `items` 非法的外部文件，成功与 live/坏 JSON/缺文件失败均保留原字节”的负例。此项与药品目录准入分开，不要求新授权模型或全量官方数据。

## 实跑证据与未验证

| 检查                                                                          | 结果                                                |
| ----------------------------------------------------------------------------- | --------------------------------------------------- |
| detached exact SHA、13/13 changed paths、diff --check、offline frozen install | PASS；267 缓存包，零下载                            |
| Python scaffold                                                               | 16 PASS                                             |
| 定向 Integration Vitest                                                       | 4 files / 28 PASS                                   |
| Integration 全套                                                              | 167 files / 1120 PASS；10 files / 20 SKIPPED        |
| Integration tsc、切片 ESLint/Prettier、check-work-items                       | PASS                                                |
| check-handoffs                                                                | FAIL；基点 ACI-0226 Task handoff 缺失，非本候选新增 |
| 独立受控夹具、弱键、跨 release 行 ID、伪造行及外部文件探针                    | 前四项 PASS；标记伪装文件覆盖/删除 FAIL             |

本机无 `psql`/`docker`，未运行真 PostgreSQL 0048 的 PK、回滚、并发、隔离、审计持久化；未跑全量 `pnpm verify`（ACI-0226 handoff 基点失败）。未 live NMPA/NEDL、clone GitHub、794 官方行、WP-2.2/2.3、L4、临床医生审核、浏览器 E2E 或部署。知识参考行仍应 DRAFT/STAGED，非患者病历/ERP 库存；不能把 fake/静态 PASS 称为 Integration/E2E/Production 验收。

仅新增 r5 独立报告、追加交接、更新在岗锁与临时快照；WorkItem 保持 `AWAITING_VALIDATION`，不 merge/push/deploy。Cursor 只需解决 R5-1 并给新 exact SHA；非实施者复审文件探针，真库与完整门禁另补。旧 r1–r4 报告保留。
