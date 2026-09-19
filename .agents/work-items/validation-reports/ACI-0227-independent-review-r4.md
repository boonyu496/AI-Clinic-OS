# ACI-0227 / ADR-035：第四轮 exact SHA 独立复核

- 日期：2026-09-16，Asia/Shanghai；实施人 cursor@host，独立复核人 codex@host。
- candidate：`f2f4bd0b40ffb533af872ccfcf8d2cbbd91770e0`。
- previous FAIL / 当前提交父节点：`35ac505c3cbde190a7487d7fa4b7a7880da13dc8`。
- 完整切片 base：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- 结论：`FAIL / RETURN_FOR_REMEDIATION`。C1 已关闭；补齐切片 TS lint 后发现 C2 两处错误，仍不能验收候选。真实 PostgreSQL 与完整 verify 仍分别阻塞。不是 ADR 接受、临床会签、L4 或发布授权。
- 验证树：`D:/chengxu/clinic-os-aci0227-review-r4`，新建 detached、起始干净；验证后 tracked diff 为零，仅有 reviewer 的 `review-probes-r4.ts`。
- 范围：base..candidate 完整 36 文件切片及 previous..candidate 15 文件格式/治理证据修复。实施工作树另有未提交 `docs/06-KNOWLEDGE-ARCHITECTURE.md`，未覆盖、未纳入本 exact SHA 结论；它不影响 detached 内容固定。

## C1 关闭与语义等价核对

| 核对                                        | 独立结果                                                                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 完整切片变更 md/json/ts 的 Prettier         | PASS；包含上轮 C1 所列 10 文件                                                                                            |
| git diff --check base..candidate            | PASS，无上轮新计划尾空格/候选交接 EOF 空行错误                                                                            |
| 本轮变更的 5 个业务/测试 TS 文件            | TypeScript parse 无诊断；AST 节点种类、标识符、字面值与递归子节点指纹相同。未见业务规则/临床值或断言变化                  |
| ADR-035 / implementation_plan / docs README | 使用同配置格式化 previous 内容，与 candidate 归一 CRLF 后全文相等，PASS                                                   |
| drug-catalog schema                         | JSON 深层对象排序后相等，无 schema 放宽                                                                                   |
| WorkItem / TaskRequest                      | 去除各层 integrity_sha256 后结构和值均与 previous 相同，PASS；引用刷新另校验实际字节                                      |
| AI-HANDOFF                                  | 仅 EOF 空白改变，trimEnd 后原记录全文相等                                                                                 |
| HANDOFF-INDEX                               | 除 ACI-0227 当前修复摘要由 r2 B1–B4 更新为 r3 C1 外，等于 previous 的格式化结果；状态仍 AWAITING_VALIDATION，没有验收升级 |
| AgentOutput / Task handoff                  | 人工核对范围、当前修复摘要、previous SHA、命令与更新日志变化；AgentOutput 的 15 个 changed_paths 与真实提交列表完全一致   |
| 0048 / 中药候选包 JSON                      | 相对 previous 字节无变化；未更改迁移语义或医学阈值                                                                        |
| 西药生产路径 / server/routes / doctor-web   | 相对 base 受保护路径 diff 为空；未改变已会签西药包正文/生产加载路径，未实现 L4                                            |

最初对 HANDOFF-INDEX 做严格格式化全文比较时有 1 个不等项；随后精确定位为 ACI-0227 摘要更新，按该已声明元数据变化重算后 PASS，未将它误报为纯空白或业务语义变化。其余业务 TS、ADR/计划与 schema 的等价核对通过。

## C2 [P2] 切片新增中药文件仍不能通过强制 lint

- `services/integration/src/domain/tcm-prescription-safety.ts:290`：`packPayloadForHash` 的 `const { contentHash: _contentHash, ...payload } = pack`，`_contentHash` 被赋值但未使用。
- `services/integration/src/domain/tcm-prescription-safety.test.ts:44`：`payloadWithoutHash` 的同类解构，`_contentHash` 未使用。
- 使用冻结候选现有 `eslint.config.mjs`，两处均命中 `@typescript-eslint/no-unused-vars`，共 2 errors，exit 1。当前配置没有 varsIgnorePattern；变量名以 `_` 开头不豁免本规则。
- 对 base..candidate 的全部变更 TS 文件运行 ESLint，仅检出上述两处。随后单独运行两文件命令再次 exit 1。
- 这不是 f2f4bd0 格式修复引入的错误：在 previous detached 树 35ac505 同命令也 exit 1，两处分别为 engine:297、test:44。本次 AST 指纹也证明局部业务表达式未变。
- 上轮独立报告仅对 scope 两 TS 文件运行 ESLint，没有覆盖这两个中药文件。本轮补齐切片 TS 覆盖后检出，不能把上轮局部 lint PASS 当全切片 lint PASS。两个文件均为 base..candidate 新增文件，不是 base 既有 lint 债务。
- 验收：只调整这两处去哈希正文辅助函数的局部写法，维持“正文不含根 contentHash”的规范化哈希语义及输入不变性；不得全局放宽规则、添加 disable 注释、删除/弱化哈希负例或改临床规则值。复验切片 TS lint、Prettier、diff --check、tsc、完整性/安全回归及关联工件哈希，提供新 exact SHA。

## 实际验证

| 检查                                                               | 结果                                                                                         |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| corepack pnpm install --offline --frozen-lockfile --ignore-scripts | PASS，267 cached packages、0 downloads，lockfile 未变                                        |
| 定向 Integration Vitest（与上轮相同 8 文件）                       | 59 tests PASS                                                                                |
| Integration exec tsc --noEmit                                      | PASS                                                                                         |
| Integration exec vitest run                                        | 163 files / 1092 tests PASS；既有 10 files / 20 tests SKIPPED                                |
| Python test_ingestion_scaffold.py                                  | 4 tests PASS，仅离线脚手架                                                                   |
| reviewer 既有反例 / 69 个配伍组成员组合                            | PASS，0 个预期配伍族漏阻断                                                                   |
| reviewer visibility / scope                                        | 公共/未知/空 visibility 拒绝；三个跨租户/诊所子行组合拒绝；同 scope 允许                     |
| WorkItem / TaskRequest 自身 schema                                 | Draft202012Validator + FormatChecker，分别 0 errors                                          |
| 9 处 repo 文件字节引用 / 5 工件规范化自哈希                        | 全部 PASS，0 mismatch；内容完整性不等于所有者签名或批准                                      |
| 切片 Prettier / base diff --check                                  | PASS / PASS；C1 已关闭                                                                       |
| 切片 TS ESLint / 两文件复跑                                        | FAIL / FAIL，C2 两处 errors                                                                  |
| corepack pnpm verify                                               | FAIL；agent-governance/work-items PASS；HANDOFF_CONTINUITY 仅报基点 ACI-0226 缺 Task handoff |
| docker info ServerVersion；postgres/psql                           | Docker exit 1，Linux engine pipe 不存在；无 postgres/psql 命令                               |

既有软件反例：缺剂量规则 banxia=999 -> ABSTAINED；guangui+rougui -> BLOCKED；chansu=0 -> ZodError；伪造哈希、COVERED 空十八反、重算哈希后的空族 -> 拒绝。16 对十八反与 9 对十九畏及声明身份组成员的 69 个组合均命中相应 checkKind BLOCK。这只证明软件对包内声明的一致性，不证明医学正确性、全药材覆盖或 L4 安全通过。

主要命令（仓库根）：

```text
corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/tcm-prescription-safety.test.ts src/adapters/safety/clinic-p0-tcm-core-rule-pack.test.ts src/domain/knowledge-reference-scope.test.ts src/domain/clinical-safety-regression.suite.test.ts src/database/migration-numbering.test.ts src/domain/prescription-safety.test.ts src/adapters/safety/clinic-p0-core-rule-pack.test.ts src/adapters/safety/local-safety-rule-pack-provider.test.ts
corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit
corepack pnpm --filter @ai-clinic/integration exec vitest run
corepack pnpm --filter @ai-clinic/integration exec tsx ../../review-probes-r4.ts
corepack pnpm exec eslint services/integration/src/domain/tcm-prescription-safety.ts services/integration/src/domain/tcm-prescription-safety.test.ts
python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py
corepack pnpm verify
```

切片 Prettier 输入为 base..candidate 变更列表的全部 md/json/ts，切片 ESLint 输入为该列表的全部 TS，不包含 reviewer 新增文件。equivalence 检查按候选安装的 TypeScript/Prettier 与现有配置执行；不修改候选源文件。

## BLOCKED / NOT TESTED 与下一步

- **BLOCKED：**真实 PostgreSQL 0048 迁移/隔离/唯一性/回滚。无 postgres/psql，Docker engine 不可用；未启动/修复环境、未读取 DB 凭据、未连接现有或远程数据库。不以文本测试替代真库证据。
- **完整 verify 未完成：**基点 ACI-0226 缺 Task handoff。已用 base 的 WorkItem 内容及 handoff 路径不存在核对其既有性。后续扫描、部署/恢复/供应链门禁及全仓 format/lint/typecheck/test/build 未由 verify 执行。C2 即使基点 handoff 修好也会导致候选相关 lint 失败；不能只等待真库而忽略 C2。
- **NOT TESTED：**医学阈值、毒性 NOT_APPLICABLE 来源/许可、维护人裁定/医师会签、Provider、live NMPA/HTTP 故障、GitHub clone/正文导入、浏览器/E2E/部署；20 项既有跳过不得记为通过。
- 无患者或平台写入，无 Medplum/ERPNext 运行态变化。知识仍非病历；医生显式确认、tenant isolation、audit 和生产签署边界未放宽。ADR-035 仍 Proposed，本轮不接受 ADR、不签署中药包、不授权 L4/merge/push/deploy。
- 下一步：仅 C2 局部 lint 返修与必要证据刷新，给新 exact SHA。ACI-0226 治理债务单列处理，真库证据另在受控隔离合成环境补齐。临床规则与 ADR 接受由所有者/医师决定。
- 本轮只写独立报告、长期中文交接追加、临时快照、在岗锁与独立 reviewer 脚本；共享/候选业务资产均保留。

结构化报告自哈希：去根 integrity_sha256，递归对象键排序、数组顺序保留、JSON.stringify 紧凑 UTF-8 SHA-256。证据引用使用本 Markdown 原始字节 SHA-256；结构/哈希 PASS 不是人工批准。
