# ACI-0227 / ADR-035：第五轮 checkout exact SHA 独立复核

- 实施人 cursor@host，独立复核人 codex@host；2026-09-16，Asia/Shanghai。
- 新 candidate：`60ff8703d5aafd07d50c84afb74a81d4858c6424`，由最新在岗锁、根交接、Task handoff 与临时快照一致指向。已在本轮 commentary 明确更新目标，不把旧候选当作新候选。
- previous FAIL / 当前提交父节点：`f2f4bd0b40ffb533af872ccfcf8d2cbbd91770e0`；base：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- **结论：BLOCKED / SOFTWARE_SUBCHECKS_PASS / NO_NEW_SOURCE_REMEDIATION。** C1/C2 与既有软件负例通过本轮复验；没有新增源码返修项。完整验证仍受基点 ACI-0226 交接门禁与不可用真 PostgreSQL 环境阻塞，不能给候选最终 PASS。不接受 ADR、不作临床会签、不授权 L4/merge/push/deploy。
- 本轮实际 checkout：`git worktree add --detach D:/chengxu/clinic-os-aci0227-review-r5 60ff8703d5aafd07d50c84afb74a81d4858c6424`，新独立树首次干净；未切换共享 main，review tracked diff 为零，仅 reviewer 的 `review-probes-r5.ts` 未跟踪。
- 范围：base..candidate 完整 36 文件切片；previous..candidate 6 文件 C2 局部写法/治理证据修复。原 r4 报告保留，旧 SHA 的 FAIL 不覆盖为 PASS。候选 docs/06 既有未提交文档资产排除于冻结 SHA 并保留。

## C2 修复前后独立对照

- 旧 f2f4bd0 detached 树两文件 ESLint 实际复跑 exit 1：engine:290 / test:44 的 `_contentHash` 未使用，旧结论不变。
- 新 60ff870 detached 树完整切片全部变更 TS 的 ESLint exit 0。仅把去根 contentHash 辅助函数改为 `Object.fromEntries(Object.entries(...).filter(([key]) => key !== "contentHash"))`，没有改 ESLint 配置、添加 disable、放宽 schema 或弱化测试。
- 通过实际候选 pack 对比旧解构正文与新 entries 正文，JSON 相等；两者规范化哈希与候选 pin 均为 `1f65c96a768a6a46b6e32c7fd1ba5393b977e895cf74829f0cce450b6c2fd57c`。
- reviewer 使用深层冻结的合成 pack 调用评估，调用后输入序列化内容不变且能正常完成。对符合本包 JSON schema 的输入，未见本次局部写法改变正文哈希或临床值。
- 0048、中药候选包 JSON、TaskRequest、ADR-035、implementation_plan 与 eslint.config 相对 previous 字节未变。西药生产加载路径、已会签西药正文、server/routes、doctor-web 相对 base 的保护路径 diff 为空；无 L4 实现。
- AgentOutput 的 changed_paths 与真实 6 文件提交列表完全一致，parent SHA 匹配；治理元数据人工核对仍为 AWAITING_VALIDATION，无自行 acceptance 升级。

## 本轮实际检查

| 检查                                             | 结果                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| offline frozen install --ignore-scripts          | PASS，267 cached packages，0 downloads，lockfile 未变                                    |
| 完整切片变更 md/json/ts Prettier                 | PASS；C1 保持关闭                                                                        |
| git diff --check base..candidate                 | PASS                                                                                     |
| 完整切片变更 TS ESLint                           | PASS；C2 关闭                                                                            |
| Integration 定向 Vitest，8 文件                  | 59 tests PASS                                                                            |
| Integration exec tsc --noEmit                    | PASS                                                                                     |
| Integration 全套 exec vitest run                 | 163 files / 1092 tests PASS；既有 10 files / 20 tests SKIPPED                            |
| Python test_ingestion_scaffold.py                | 4 tests PASS，仅离线脚手架                                                               |
| 原软件反例、69 配伍身份组成员组合                | PASS；0 个相应 checkKind 预期配伍漏阻断                                                  |
| 公共 visibility / cross tenant/clinic 子行负例   | 非诊所 visibility 拒绝，三个跨 scope 组合拒绝，同 scope 允许                             |
| WorkItem / TaskRequest 自身 schema               | Draft202012Validator + FormatChecker，各 0 errors                                        |
| 9 repo 引用原始字节哈希 / 5 工件自哈希           | 全部 PASS，0 mismatch；不是人类签名验证                                                  |
| corepack pnpm verify                             | FAIL 于基点 ACI-0226 缺 Task handoff；agent-governance/work-items PASS，无本工单交接错误 |
| postgres/psql 可用性 / docker info ServerVersion | 无 postgres/psql；Docker exit 1，dockerDesktopLinuxEngine pipe 不存在                    |

原软件反例再次复跑：缺剂量规则 banxia=999 -> ABSTAINED；guangui+rougui -> BLOCKED；chansu=0 -> ZodError；伪造哈希、COVERED 空十八反以及重新计算哈希后的空族均拒绝。16 对十八反、9 对十九畏及声明身份组成员的 69 个组合命中对应族 BLOCK。仅验证软件对包内声明的一致性，不证明医学阈值、完整药材覆盖或 L4 安全通过。

主要命令（新独立树仓库根）：

```text
corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/tcm-prescription-safety.test.ts src/adapters/safety/clinic-p0-tcm-core-rule-pack.test.ts src/domain/knowledge-reference-scope.test.ts src/domain/clinical-safety-regression.suite.test.ts src/database/migration-numbering.test.ts src/domain/prescription-safety.test.ts src/adapters/safety/clinic-p0-core-rule-pack.test.ts src/adapters/safety/local-safety-rule-pack-provider.test.ts
corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit
corepack pnpm --filter @ai-clinic/integration exec vitest run
corepack pnpm --filter @ai-clinic/integration exec tsx ../../review-probes-r5.ts
python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py
corepack pnpm verify
```

切片 formatter/ESLint 输入分别为 base..candidate 的变更 md/json/ts 和 TS 文件，排除 reviewer 新文件；schema 和哈希使用冻结候选自身文件，不读取实施树未提交版本。

## BLOCKED / NOT TESTED / 下一步

- **BLOCKED：完整 verify。** ACI-0226 缺 Task handoff 为已核对的 base 既有治理问题。本轮 verify 未进入后续安全扫描、部署/恢复/供应链门禁及完整工作区 format/lint/typecheck/test/build；独立另跑的有限验证只按上表报告。
- **BLOCKED：真实 PostgreSQL。** 0048 迁移/隔离/唯一性/回滚尚无真库证据。未读取 DB 凭据、连接现有/远程数据库、启动或恢复 Docker；文本/schema/纯函数测试不替代真库。
- **NOT TESTED：**医学阈值、毒性 NOT_APPLICABLE 来源/许可、维护人裁定/医师会签、Provider、live NMPA/HTTP 故障、GitHub clone/正文导入、浏览器/E2E/部署。既有 20 skipped 不记 PASS。
- 未访问真实患者或 Medplum/ERPNext 运行态，无数据归属/权限/审计/临床安全边界改变。知识非病历；AI 中药包未会签，ADR-035 保持 Proposed，无 L4/发布授权。
- 下一步不再发明业务返修：在单列、获授权的治理任务处理 ACI-0226 缺交接，再对验收候选补完整门禁证据；受控隔离合成 PostgreSQL 可用后对固定候选补 0048 实测。若需合并基点治理提交，绑定新的组合 candidate/base SHA 后由非实施者核对。临床值/ADR/会签/发布由人类决定。
- 本轮只新增 r5 报告、长期中文交接追加、临时快照、在岗锁与独立 reviewer 脚本，未改候选/共享业务代码或工单状态。旧候选与旧报告全部保留。

结构化报告自哈希：移除根 integrity_sha256，递归对象键排序、数组顺序保留、JSON.stringify 紧凑 UTF-8 SHA-256；证据引用为本 Markdown 原始字节 SHA-256。仅校验结构/完整性，不代表人类批准。
