# ACI-0288 KP-02 执行合同草案（依 ADR-040）

状态：`IMPLEMENTATION_SCOPE_DRAFT`。这是 G1-03-B / Knowledge WP-2.3 的实施拆分，不把来源试采或 R2 局部修复升为临床可用。

| 顺序 | 交付 | 允许路径需增加 | 可复验关闭标准 |
| --- | --- | --- | --- |
| 1 | 官方正式来源结构化采集 | `tools/knowledge-ingestion/**`、`.agents/work-items/evidence/**` | 每条有来源机关、正式版本、URL、页/段定位、摘录哈希；草药/方剂通用身份不强制产品批准文号；征求意见稿与二手材料不得标现行适应证；无整本正文复制 |
| 2 | 草药、方剂知识模型和持久化 | `services/integration/migrations/**`、`services/integration/src/domain/knowledge*`、`services/integration/src/ports/knowledge*`、`services/integration/src/database/knowledge*` | 现有租户/诊所、批次/行审核与审计模型保持；新增适用证/证候、逐味成分、炮制与来源定位；旧行默认不可供 L4；加法迁移、可回滚 |
| 3 | 管理 API 与工作台 | `services/integration/src/routes/knowledge*`、`services/integration/src/domain/authorization-actions.ts`、`apps/doctor-web/src/**`、必要服务装配 | 管理员只维护来源/导入/版本；医生管理本诊所草稿、系统内审核/发布/撤回；软删除与历史版本；服务端鉴权、审计原子性、结果不明按原键核对；无逐条纸质签字上传要求 |
| 4 | 三类及合用候选 | ACI-0288 既有提出器/路由路径，必要时受控扩展 `ports/medication-candidate-proposer.ts` | 医生显式请求最多四条，真实审核来源与确诊诊断/证候匹配，逐味展开并跑确定性安全包；`state != ready`、来源/适用证/组成/规则覆盖不足即结构化弃答；候选不自动签方 |
| 5 | 独立证据 | 工单证据目录与独立复核允许路径 | 固定临床安全回归、类型/格式/治理，真实 PostgreSQL 与浏览器/身份/FHIR 分列；新的 exact-SHA Candidate 由其他 AI 按 KP-00～KP-06 复核 |

系统记录：知识归 Knowledge Engine；患者、Encounter、正式处方归 Medplum；库存/产品项目归 ERPNext。管理员对来源元数据的管理不授予临床审核权。撤回后旧候选仍可追溯但不再新提出。

前置来源核对：`pilot-source-dossier.json` 的当归补血汤 PDF 是征求意见稿；正式 2022 附件可定位但本轮未取得原件字节与逐项核对。银杏叶/华法林线索仍属证据冲突，不能写入确定性合用规则。正式来源未核对前，正向中药/跨药种测试只能用明确标记的测试夹具，不可充当真实内容验收。

当前受控 `ACI-0288.json` 只授权提出器等路径；执行 1–3 前须按多 AI 总纲登记相应受控工单或修改允许路径并重新冻结候选与证据。不得直接改写 R2 Candidate 或历史 VR。
