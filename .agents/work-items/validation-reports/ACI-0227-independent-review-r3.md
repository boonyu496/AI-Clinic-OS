# ACI-0227 / ADR-035：第三轮 exact SHA 独立复核

- 复核人：codex@host；实施人：cursor@host；日期：2026-09-16，Asia/Shanghai。
- candidate：`35ac505c3cbde190a7487d7fa4b7a7880da13dc8`。
- previous FAIL：`7faaa079fe5c92be73ecf442553e79b8f9a21034`；完整 base：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- 结论：`FAIL / RETURN_FOR_REMEDIATION`。B1–B4 的软件/治理修复已通过本轮检查；另补出的候选格式门禁失败 C1 仍须修复，真实 PostgreSQL 验证仍 BLOCKED。不是 ADR 接受、临床会签、L4 授权或 merge/push/deploy 许可。
- 独立 detached 树：`D:/chengxu/clinic-os-aci0227-review-r3`，首次干净，安装及检查后 tracked diff 为空，仅有 reviewer 的 `review-probes-r3.ts` 未跟踪。
- 覆盖：base..candidate 36 文件完整切片；previous..candidate 8 文件返修差异。旧报告保留，不覆盖。

## B1–B4 关闭核对

| 项目               | 本轮结果               | 独立证据与限制                                                                                                                                                                                                                                               |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1 WorkItem schema | PASS                   | 候选自身 Draft202012Validator + FormatChecker：WorkItem 0 errors、TaskRequest 0 errors；没有放宽 schema。9 处 repo URI 文件字节哈希、5 个去根 integrity 的规范化自哈希全部匹配                                                                               |
| B2 未接受公共模型  | PASS（本阶段设计路径） | 领域对 PLATFORM_PUBLIC_CANDIDATE / PLATFORM_PUBLIC / UNKNOWN / 空 visibility 均拒绝，code=KNOWLEDGE_PUBLIC_MODEL_NOT_AUTHORIZED；0048 删除 visibility 列及公共分支，所有行仅按 tenant/clinic 限定。未新增公共读写/激活/跨诊所消费路径；真实 SQL 执行仍未验证 |
| B3 保留 ID 不一致  | PASS（移除该模型分支） | 移除保留 ID 的特殊领域语义及 SQL 限制。省略 visibility 或 CLINIC_SCOPED 时，旧 ID 字符串与普通 scope 字符串同等处理，不再授权公共语义。未证明真实租户归属；后续 API 必须取已认证服务端 membership，不能把本纯函数当作权限校验                                |
| B4 本工单交接门禁  | PASS                   | ACI-0227 恢复更新日志与历史节点；本轮 verify 的 handoff 错误只剩基点既有 ACI-0226 缺文件，无 ACI-0227 缺章节错误                                                                                                                                             |

原 R1–R4 反例复跑：banxia=999 -> ABSTAINED / TCM_DOSE_RULE_UNWRITTEN；guangui+rougui -> BLOCKED；chansu=0 -> ZodError；伪造哈希、COVERED 空族以及重新计算哈希后的空十八反均拒绝。包内声明的 16 对十八反、9 对十九畏及身份组成员共 69 个组合，全部命中对应 checkKind 的 BLOCK，0 漏阻断。这是软件声明一致性，不是医学准确性或全药材覆盖验收。

租户/诊所分别变化的三个跨 scope 子行组合全部拒绝；同 scope 允许。0048 的 NOT NULL、scoped uniqueness 和五类子行 composite FK 为静态审查证据，不是 PostgreSQL 真库证据。ADR-035 保持 Proposed，R7 完整安全契约与 R8 否决/延后标注未被本轮返修改回；中药候选包正文与前一 FAIL SHA 相同。

## C1 [P2] 候选格式门禁尚未满足

- 独立对完整切片中所有 md/json/ts 变更文件运行 `corepack pnpm exec prettier --check`，exit 1，10 文件报警。此前仅验证通过的单元/tsc 或停在 handoff 的 verify 不覆盖该门禁。
- 本次新修改的 `services/integration/src/domain/knowledge-reference-scope.ts` 单独检查同样失败；这是 previous..candidate 返修范围内的格式问题，不应归为基点债务。
- 完整切片新增、且格式失败的 7 文件：
  - `docs/adr/ADR-035-L4-MEDICATION-CANDIDATES.md`
  - `docs/implementation_plan.md`
  - `services/integration/src/adapters/safety/clinic-p0-tcm-core-rule-pack.ts`
  - `services/integration/src/domain/knowledge-reference-scope.ts`
  - `services/integration/src/domain/tcm-prescription-safety.test.ts`
  - `services/integration/src/domain/tcm-prescription-safety.ts`
  - `tools/knowledge-ingestion/schemas/drug-catalog.schema.json`
- 另 3 个变更文件整文件检查报警：`HANDOFF-INDEX.md`、`docs/README.md`、`clinical-safety-regression.suite.test.ts`。不据整文件报警将其所有已有格式问题都归于本候选，返修先核对基点和实际修改范围。
- `git diff --check previous..candidate` PASS；`git diff --check base..candidate` FAIL：新增 implementation_plan 空行尾空格与候选 AI-HANDOFF EOF 空行。前者确属新增切片，不能当无关既有债务。
- 验收：仅在隔离候选做受控格式修复，保持 AST/业务值/临床阈值不变；不得格式化或改写已会签西药包。计划/ADR 原始字节发生变化后，更新所有受控引用与自哈希，复验 WorkItem/TaskRequest schema、文件哈希、定向回归与格式门禁。不得用删除/弱化测试、放宽 schema 或把已接受临床包重生成换取绿灯。

## 实际执行

| 检查                                                               | 结果                                                                                                       |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| detached 固定 SHA；保护生产/业务路径 diff                          | PASS；candidate 实施树干净；reviewer tracked diff 为空；未改主树业务资产                                   |
| corepack pnpm install --offline --frozen-lockfile --ignore-scripts | PASS；267 cached packages，0 downloads，未改变 lockfile                                                    |
| Integration 定向 Vitest，8 文件                                    | 59 tests PASS（具体选择见下文；不与上轮不同选择的 63 项混算）                                              |
| Integration exec tsc --noEmit                                      | PASS                                                                                                       |
| Integration exec vitest run                                        | 163 files / 1092 tests PASS；既有 10 files / 20 tests SKIPPED                                              |
| Python test_ingestion_scaffold.py                                  | 4 tests PASS，仅离线脚手架                                                                                 |
| reviewer review-probes-r3.ts                                       | 原反例/visibility/scope/69 配伍组合结果如上                                                                |
| WorkItem/TaskRequest 自身 schema；9 引用/5 自哈希                  | PASS；哈希不等于人类签名或批准                                                                             |
| 新 scope 两个 TS 文件 ESLint                                       | PASS                                                                                                       |
| candidate 变更范围 Prettier                                        | FAIL，10 files；C1                                                                                         |
| previous..candidate / base..candidate diff --check                 | PASS / FAIL；C1                                                                                            |
| corepack pnpm verify                                               | FAIL；agent-governance/work-items PASS，HANDOFF_CONTINUITY 仅基点 ACI-0226 缺 Task handoff；后续门禁未执行 |
| postgres/psql 可用性；docker info ServerVersion                    | 无 postgres/psql；Docker info exit 1，dockerDesktopLinuxEngine pipe 不存在                                 |

定向命令（仓库根执行）：

```text
corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/tcm-prescription-safety.test.ts src/adapters/safety/clinic-p0-tcm-core-rule-pack.test.ts src/domain/knowledge-reference-scope.test.ts src/domain/clinical-safety-regression.suite.test.ts src/database/migration-numbering.test.ts src/domain/prescription-safety.test.ts src/adapters/safety/clinic-p0-core-rule-pack.test.ts src/adapters/safety/local-safety-rule-pack-provider.test.ts
corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit
corepack pnpm --filter @ai-clinic/integration exec vitest run
corepack pnpm --filter @ai-clinic/integration exec tsx ../../review-probes-r3.ts
python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py
corepack pnpm verify
```

最初另跑 7 文件/57 tests PASS；上表列第二次实际选择的 8 文件/59 tests，不相加。Prettier 输入为 `git diff --name-only base HEAD` 中所有 md/json/ts 文件，不包含 reviewer 新增文件，不使用 write。schema 检查使用候选本地 schema 和 jsonschema，附 FormatChecker。

## BLOCKED / NOT TESTED 与交付边界

- **BLOCKED：**真实 PostgreSQL 0048 迁移/隔离/唯一性/回滚。未连接现有或远程数据库，未读取凭据，未启动/修复 Docker。C1 格式修复不能替代真库证据。
- **完整 verify 未走完：**基点 ACI-0226 缺 Task handoff；后续安全扫描、部署/恢复/供应链门禁、全仓 format/lint/typecheck/test/build 未由 verify 执行。另跑的有限检查如表，不作完整 CI PASS。
- **NOT TESTED：**医学阈值、毒性 NOT_APPLICABLE 来源与许可、维护人裁定/医师会签、真实 NMPA/HTTP 故障、GitHub clone/内容导入、Provider、浏览器/E2E、部署。无真实患者或平台写入。
- 固定切片未修改已会签西药正文/签署资产、server/routes 或 doctor-web。知识仍非病历，Medplum/ERPNext 事实源和医生显式确认边界不变。不得依据单元测试或中药 overall PASS 推定 L4 安全通过。
- 下一步：C1 最小格式返修并更新关联哈希，给新 exact SHA；ACI-0226 治理债务单列处理。受控隔离 PostgreSQL 可用后补真库证据。所有者/医师处理 ADR 接受与临床会签，不推定 merge/push/deploy 权限。

结构化报告自哈希约定：移除根 integrity_sha256，递归对象键排序、数组顺序保留、JSON.stringify 紧凑 UTF-8 SHA-256；证据引用使用本 Markdown 原始字节 SHA-256。只表示结构与完整性，不表示人工批准。
