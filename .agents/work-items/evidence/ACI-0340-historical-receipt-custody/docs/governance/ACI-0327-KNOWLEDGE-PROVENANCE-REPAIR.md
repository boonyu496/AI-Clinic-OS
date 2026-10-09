# ACI-0327：W12 来源边界 F01–F04 软件后继

状态：DRAFT / IMPLEMENTED，实施者 codex@host。独立复核及所有者接受待完成；完整 W12/W04 PARTIAL、GO_LIVE_WITHHELD。

## 授权、版本与范围

所有者直接要求“针对ACI-0322的F01~F04是不是复核不通过？请你执行修复”，见 ACI-0327-owner-repair-request.md。VR-032201 的 PASS 是 ACI-0322 **只读核查交付**通过，其 F01–F04 为尚未修复业务问题；原报告、红探针、已接受 AP/tag 均保留。返修从 `3c5d3fc50400f1886845fdf8109806af98c35334` 创建 `codex/aci0327-knowledge-provenance-repair`，仅在既有干净隔离工作树实施，共享业务与 index 不汇入。

## 四项修复合同

| 发现 | 后继行为                                                                                                                                                                  | 证据范围                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| F01  | 来源/许可类型须一致；非合成清单须原件 SHA256、许可引用、审核人和时间，缺失返回 insufficient；未来/无效日期与过期来源不 current                                            | 实际目录领域函数与 PostgreSQL 目录映射       |
| F02  | APPROVE 和 publish 共用来源合同；合并 payload digest 不替代原件凭据，许可用途/版本/有效期/显式审核不完整拒绝；REJECT/撤回仍保留处置路径                                   | 实际领域、HTTP、入库与审核发布事务           |
| F03  | 发布身份投影保留许可、原件、用途和审核；检索/建索引先排除历史不合法行，旧向量不能补可信性；官方身份 L0 显示“官方药品身份（非说明书）”                                     | 领域投影、检索入口、cached-vector 反例       |
| F04  | 说明书导入、审核、生效读取分别验证许可用途、原件/版本及文号、剂型、规格、厂家和明确 drugCode；批次审核不代替说明书审核；保存说明书导入/审核人，自审拒绝；已审核行不可覆盖 | 实际 Fastify、内存合同及隔离 PostgreSQL 事务 |

`KnowledgeReleaseProvenance` 是服务端摄取适配器提供的加法字段，审核 HTTP 请求不能自填该字段。K1 从已有验证许可 allowlist 固定 `STRUCTURED_DRUG_INSTRUCTION`、原结构化来源/摘录字节哈希、用途与产品清单；不得把它称为未取得的完整 PDF hash。官方导入仍可 STAGED/DRAFT：只有摄取适配器另有可信 `officialSourceReceipt`，与摘录 SHA、URL、版本相符并限定 IDENTITY_ONLY，才可通过显式医师审核发布 L0。当前 CLI 没有这种真实凭据，不从 caller sourceKind/extractSha256 或未核验 URL 自动制造可信凭据。合成批次保持 SYNTHETIC_TEST_ONLY，API 明示 syntheticTestOnly，不能升格成真实临床来源。

## 持久化、并发与失败

加法迁移 `0078_knowledge_release_provenance.sql`：清单许可/审核凭据、release.source_provenance、说明书原件/厂家及导入/审核元数据、audit.resource_id。历史行默认 NULL，保留原状态/内容/审计，不回填假审核或自动改旧 ACTIVE；可信读取失败关闭。release 来源元数据不可更新；来源补齐须新批次与新审核。已共享 0037/0048/0058/0059 等迁移未改写。

说明书写入/审核在事务内锁 release，再核草稿生命周期、scope、原件及产品，审计同事务；APPROVED/REJECTED 说明书不能 upsert 覆盖。批次审核不批量批准说明书。未知提交使用原 auditId、release/资源 ID、actor、决定或完整导入 payload hash 对账；确认成功不重写，证据不完整返回 KNOWLEDGE_INSTRUCTION_OUTCOME_UNKNOWN，不能声称回滚或换键盲重试。许可摄取未知提交也绑定准确来源合同、内容哈希和产品，部分或冲突状态仍 unknown。

迁移在一次性本地测试库/随机 schema 中验证；开发过程中早期迁移草案只用于隔离实验库，最后版本另在全新库及 schema 应用，未用于共享/生产环境。正式迁移须部署 exact 后继并遵循受控发布；回滚操作注释在迁移中，写入后继证据后优先前向修正，旧 app 回滚会失去这些校验，不能默默降级。

## 验证与剩余输入

原 ACI-0322 探针保持原字节：4 FAIL/2控制 PASS 基线，返修后 6 PASS。原脚本固定的 `code_repaired:false` 是历史输出字段，并未为了返修修改；以本工单实际命令、候选源码与 tests 结果判断修复。新增回归先红后绿；正确官方身份 L0、正确许可说明书、多种缺失/冲突/过期/自审/跨 scope、审计回滚、已审核不可覆盖及原键提交回执丢失均相称验证。精确数量/命令/退出码见 ACI-0327-tests/checks.json 与 implementation-tests.json。

无真实来源资料、患者、Provider、FHIR/ERP、生产数据库、SSH、push/merge/deploy 或知识内容发布。Knowledge 仍非患者事实源；Medplum 临床事实与 ERP 运营事实归属不变。API 是加法字段与对不合法历史/输入的失败关闭，无新依赖；Safety Engine、开方确认、权限资格与租户隔离未放宽。源资料/许可包目前仍空，真实临床来源补齐、产品清单与医师纳入、生产运行态、正式 E2E 和部署独立门禁仍未完成；实施者自测不代替其他 AI 最终技术复核。

## 独立复核入口

在外链 ACI-0327-candidate.json 的 exact SHA 上复核，自 `3c5d3fc5...` 累计逐路径比对，原 F01–F04 探针、知识全回归、隔离 PostgreSQL、类型/格式/治理/来源哈希均应重跑。对新候选签独立报告；不复用 VR-032201 或原软件 AP，不代所有者签收或发布。


历史接受证据保管：W01旧实施回执曾直接引用共享知识适配器，后继编辑使当前路径hash变化。按既有0321/0325模式建立0327-W01-custody，从原精确base提取旧blob并核原SHA，原AP/VR/receipt/tag不改；仅隔离总账的历史implementation_evidence指向新保管描述。共享W01既有未解决状态不提升。此保管不是本软件后继的独立接受。
