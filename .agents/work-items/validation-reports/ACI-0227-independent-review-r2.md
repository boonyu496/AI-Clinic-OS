# ACI-0227 / ADR-035：第二轮 exact SHA 独立复核

- 复核人：codex@host；实施人：cursor@host。本轮不改候选源码。
- 日期：2026-09-16，Asia/Shanghai。
- 结论：`FAIL / RETURN_FOR_REMEDIATION`。多项软件缺陷已修复，但尚不能完成候选验收；不接受 ADR-035，不会签中药规则，不授权合并、推送、部署或 L4。
- candidate：`7faaa079fe5c92be73ecf442553e79b8f9a21034`。
- previous FAIL：`bba7d5b87a01be46904d824c39a84355dd49ae4c`；完整切片 base：`e8cfc76ad81425d67c15c9bc4b9e7cd4d5261a12`。
- 独立 detached 验证树：`D:/chengxu/clinic-os-aci0227-review-r2`。首次状态干净；验证后 tracked diff 为空，仅新增 reviewer 的 `review-probes-r2.ts`。
- 比较范围：base..candidate 完整切片，加 previous..candidate 的 21 文件返修差异。上轮报告 `ACI-0227-independent-review.md/json` 保留不覆盖。

## 上轮 R1–R8 对照

| 项目             | 本轮结果              | 独立证据与限制                                                                                                                                               |
| ---------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1 无剂量规则    | PASS（软件子项）      | 原包 banxia="999" 现为 ABSTAINED / TCM_DOSE_RULE_UNWRITTEN，不再 PASS；毒性 NOT_APPLICABLE 的医学依据未验证，见下文                                          |
| R2 别名重复      | PASS                  | guangui+rougui 现为 BLOCKED；同物异名与配伍身份组分离，附子/川乌不会误判同一药品；累计剂量测试通过                                                           |
| R3 零/非法剂量   | PASS                  | 原 chansu="0" 输入被 ZodError 拒绝；零、小数零、负数、指数格式及倒置规则范围回归通过                                                                         |
| R4 包完整性      | PASS（已复跑反例）    | 伪造哈希、陈旧哈希的空族、重算哈希后的 COVERED 空十八反均被拒绝；加载器比较候选 pin，全正文 snapshot 比较与重算通过                                          |
| R5 tenant/clinic | PARTIAL / BLOCKED     | release/五类子行/audit 均为 NOT NULL scope，子行有 composite FK，dataset/hash uniqueness 已 scoped；真实 PostgreSQL 未验证；公共分支与保留 ID 仍有发现 B2/B3 |
| R6 治理证据      | PARTIAL / FAIL        | TaskRequest Schema 0 errors，10 处本地引用原始字节哈希匹配，5 个工件去 integrity 的规范化自哈希匹配；WorkItem 自身 schema 仍 FAIL，见 B1                     |
| R7 ADR 安全契约  | PASS（提案文本补全）  | 已补服务端患者快照、全处方/跨药种、逐族未知弃答、完整 provenance、正式动作审计失败关闭与手工降级；仍 Proposed，无 L4 实现验收                                |
| R8 计划冲突      | PASS（范围/否决标注） | 第二针灸临床表标 REJECTED，真实 rulePack ID 已更正，clinic_medical_profile 明确延后；临床阈值争议仅标待裁定，不把候选值当已核实临床标准                      |

固定候选中 16 对十八反、9 对十九畏及其配伍组成员的 reviewer 参数化输入，共 69 个组合，全部命中相应族的 BLOCK（0 漏阻断）。这是对包内声明的一致性验证，不是验证其医学正确性或覆盖所有药材。

## 本轮必须处理的发现

### B1 [P2] WorkItem 仍不满足自身强制 Schema

- 文件：`.agents/work-items/ACI-0227.json`。
- 使用候选自身 `.agents/schemas/work-item.schema.json` 与 jsonschema Draft202012Validator，返回 1 条 additionalProperties 错误：`implementation_approval_record` 与 `notes` 不在允许字段内。
- 两字段在上一版已存在，本轮是补全治理复核后明确定位；TaskRequest 的修复不能替代 WorkItem 合规。
- 验收：按现有允许字段/引用保存批准与范围信息，非 schema 信息保留在受控交接，不通过放宽 schema 容纳它们。重算关联自哈希/文件引用，分别验证 WorkItem 与 TaskRequest 为 0 errors。静态 work-items 门禁 PASS 不是完整 JSON Schema PASS。

### B2 [P1] 未接受的公共 tenant 模型已成为可通过的运行分支

- 文件：`services/integration/src/domain/knowledge-reference-scope.ts:57-70`；`migrations/0048_knowledge_reference_catalog.sql:51-82`。
- 动态证据：`evaluateKnowledgeReleaseScope({tenantId:"ten_platform_public",clinicId:"cli_platform_public",visibility:"PLATFORM_PUBLIC_CANDIDATE",sourceKind:"OFFICIAL"})` 返回 `{ok:true}`，没有授权/禁用状态。
- 静态 SQL：该公共 visibility 只约束保留 ID 与 INTERNAL，未限制其 status；因此 schema 本身允许公共候选为 ACTIVE（甚至 review_status=DRAFT），没有“候选不可启用”的约束。本轮没有真实插入数据库，不把静态约束判断写成数据库攻击 PASS。
- 文档与 Task handoff 均声明 tenant-model ADR 尚未接受；给模式起 CANDIDATE 名称不能代替禁用门禁。新公共模型需 accepted ADR，不能由本复核请求或实施者声明自动授权。
- 验收：本切片最小范围保持现有 CLINIC_SCOPED；公共 tenant 模型保留在待批准设计，不形成可启用分支。若保留候选存储设计，必须先取得明确的人类/ADR 裁定并证明接受前不可 ACTIVE/发布/跨诊所消费。不要为了通过本轮自行接受 ADR 或伪造授权。
- 限制：目前无新知识发布路由/生产调用，未证明已经泄漏资料；发现针对未接受模型的实现与 schema 门禁缺口。

### B3 [P2] 保留 ID 的领域校验与 SQL 不一致

- 文件：`knowledge-reference-scope.ts:73-80`；0048 `knowledge_ingestion_release_visibility_scope_check`。
- reviewer 两个反例：CLINIC_SCOPED 下使用 `ten_platform_public + cli_regular`，或 `ten_regular + cli_platform_public`，领域校验都返回 ok:true。
- SQL 对 CLINIC_SCOPED 要求 tenant 和 clinic 分别不等于保留值，两个输入都会违反 CHECK。领域代码却只在“两个都为保留值”时拒绝，导致预校验成功而持久化冲突。
- 验收：明确保留 ID 规则并统一领域/SQL；任意单个保留字段的普通诊所输入应在领域层拒绝，补两个负例与 SQL 边界测试。若按 B2 移除该模型，不要保留不一致死分支。

### B4 [P2] 本工单新增 handoff 门禁失败，不能全部归为基点债务

- 文件：`.agents/work-items/handoffs/ACI-0227.md`，结尾缺 `## 更新日志`。
- 固定 SHA 的 `corepack pnpm verify` 在 HANDOFF_CONTINUITY 阶段报告两项：基点已缺的 ACI-0226 Task handoff；以及 ACI-0227 缺更新日志章节。本候选删掉了之前的更新日志，后者属于本切片。
- 验收：按既有模板追加正确的时间/主体/状态更新日志，不删除历史、不改门禁；重跑 handoff 检查，本工单错误必须消除。ACI-0226 原有问题单独保持 BLOCKED，不混入无关业务返修。

## BLOCKED 与 NOT TESTED

- **真实 PostgreSQL scope/迁移/回滚：BLOCKED。** 本机无 postgres/psql 命令；Docker CLI 存在，但 `docker info --format '{{json .ServerVersion}}'` exit 1，Linux engine 命名管道不存在。未尝试启动/修复 Docker，未连接现有或远程数据库，未读取 DB 凭据。
- **完整 verify：FAIL / 未走完。** agent-governance、work-items 静态检查 PASS；handoff 同时有基点阻塞及本候选失败。后续扫描、部署/恢复门禁、依赖审计、format/lint、全工作区 typecheck/test/build 未由该命令执行；另跑的 Integration 验证见下表。
- **临床值/许可/来源/会签：NOT TESTED。** factory 在 toxicCodes 没收录时自动生成 NOT_APPLICABLE（`clinic-p0-tcm-core-rule-pack.ts:294-297`），不是已核实的毒性分类依据。本轮未证明这些豁免有逐药来源/适用性依据，不能将 R1 毒性覆盖或临床值整体标 PASS。未经维护人裁定的分类保持未知，显式豁免需可追溯理由；后续由具备资格的维护人审签，AI 不猜选阈值。
- **Provider/live NMPA/GitHub clone/数据库导入/浏览器/E2E/部署：NOT TESTED。** Python 4 项只验证离线脚手架默认、缺确认拒绝、registry 列表及包指针；不证明真实采集或版权授权。

## 独立执行记录

| 命令或检查                                                                 | 实际结果                                                                                          |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| detached worktree add candidate；rev-parse HEAD；status                    | exact SHA 匹配；初始干净                                                                          |
| corepack pnpm install --offline --frozen-lockfile --ignore-scripts         | PASS，267 包缓存复用，无下载、tracked lockfile 未变                                               |
| Integration 定向 Vitest（上轮 7 文件 + knowledge-reference-scope.test.ts） | 8 files / 63 tests PASS                                                                           |
| Integration corepack pnpm exec tsc --noEmit                                | PASS，exit 0                                                                                      |
| Integration corepack pnpm exec vitest run                                  | 163 files / 1092 tests PASS；既有 10 files / 20 tests SKIPPED                                     |
| python tools/knowledge-ingestion/scripts/test_ingestion_scaffold.py        | 4 tests OK                                                                                        |
| corepack pnpm verify                                                       | exit 1；handoff 两项错误，见 B4                                                                   |
| reviewer tsx ../../review-probes-r2.ts                                     | 成功重跑旧反例、重哈希空族负例、69 组合与新 scope 反例；输出见上文                                |
| TaskRequest / WorkItem Draft202012Validator                                | 分别 0 / 1 errors                                                                                 |
| 本地 URI 内容完整性检查                                                    | 10 refs PASS；WorkItem/TaskRequest/AgentOutput/approval/human-gate 共 5 个规范化 self hashes PASS |
| base..candidate 保护路径 diff                                              | server、western JSON、production pin、routes、doctor-web 全为空                                   |
| git diff --exit-code 7faaa07                                               | exit 0；仅 reviewer 新脚本未跟踪                                                                  |

候选 Integration README 不存在，已读取其 package/tsconfig、领域/适配器、tests、相关迁移及采集 README；ADR、索引、受控工件与上輪返修差异用于约束本轮范围。检查工件存在和内容哈希，不等于确认它是实际所有者签名。

## 交回边界

只新增本轮独立报告与交接/锁状态，候选与共享业务代码、受控候选工单状态、既有资产均保留；没有临床、ERP 或远端写入。Medplum 临床事实、ERPNext 运营事实、知识不存患者语料及医生显式确认边界不变。

由实施者在隔离候选仅处理 B1–B4，保持临床值待维护人裁定；公共模型不能擅自接受。固定新 candidate/base SHA 后交非实施者复核，并在可用的隔离合成 PostgreSQL 上补真实迁移/隔离/回滚证据。Docker 恢复若需新增操作，应另行明确范围。未取得证据前不提升到 VALIDATED_CANDIDATE、INTEGRATION-VERIFIED、E2E-VERIFIED 或 PRODUCTION-READY。

本结构化报告自哈希：移除根 integrity_sha256，递归按对象键排序、数组顺序不变，JSON.stringify 无空白，UTF-8 SHA-256；evidence_ref 为本 Markdown 原始字节 SHA-256。报告 Schema/哈希 PASS 仅是结构/完整性证据，不是人工批准。
