# ACI-0367 W04诊所范围暂存与审核

codex@host；DRAFT / AWAITING_VALIDATION；V1 W04 / CLIN-01 / G1-02-D / B1。
基线0bc6337c3c3fb179c9654b0752671639cf4a11c3。AP-036501已接受ACI-0365来源软件；ACI-0366准备尚未独立接受，本后继使用其定位并自行验证。完整W04仍PARTIAL、GO_LIVE_WITHHELD。

## 复用与本次行为

复用ACI-0365的2022原件pin、buildNhc2022Preview、全量预览校验和nhc-clinical-workbook排名函数，2021/2022源文件无需重新取得；复用现行authorizeProtectedRequest/evaluateAuthorization及PostgresSqlDatabase事务。历史8a5333bc目录仓储的版本、幂等、事务审计职责改为独立scoped仓储，不覆盖旧0045/0046迁移和同名正式目录领域文件。NMPA/GitHub既有证据参照ACI-0366/source-evidence-inventory.json；它们不是2022目录的用途授权。药典历史记录目前是采集意向，没有在本任务补造版权凭据。

新增0079迁移、后端四类端点及server/clinical-write-runtime真实组装。Integration只持有诊所范围的知识参考/暂存目录和审计，Medplum仍独占临床事实，ERP经营事实不变；没有患者数据、跨系统写、Provider或依赖变化。

| 端点                                                        | 权限及行为                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| POST /v1/diagnosis-catalog/releases                         | 诊所DOCTOR或CLINIC_ADMIN，上传固定原件workbookBase64，必需Idempotency-Key；建立STAGED/DRAFT |
| GET /v1/diagnosis-catalog/releases                          | 本诊所DOCTOR + PHYSICIAN，最多100项，审计成功后返回                                         |
| GET /v1/diagnosis-catalog/releases/:releaseId/preview?q=... | 本诊所DOCTOR + PHYSICIAN，查询1–100字符，复用排名最多50条，保留原始编码、名称和来源行       |
| POST /v1/diagnosis-catalog/releases/:releaseId/review       | 本诊所DOCTOR + PHYSICIAN，显式APPROVE/REJECT、reason、expectedVersion及原Idempotency-Key    |

服务端可信principal的active membership/role/qualification共同授权；请求头只选择范围。应用服务也重新执行同一资格合同。APPROVE要求server管理、raw SHA-256固定的来源使用回执，精确绑定tenant/clinic、原件sha、previewsha、datasetVersion、证据URI/hash、用途、审核人/时间及有效期。回执文件是资料负责人审核结果的受控记录，不由患者或调用方授予；请求体额外sourceUseReceipt/资格字段拒绝。回执只覆盖内部诊断编码使用，不能授权再分发。SOLO医师可以做技术暂存后另行显式审核，不把普通保存或技术导入当临床确认。

DIAGNOSIS_SOURCE_USE_RECEIPT_FILE与DIAGNOSIS_SOURCE_USE_RECEIPT_SHA256是可选server配置；未配置/缺一/损坏/超64KiB/错scope/hash/过期时审核APPROVE失败关闭，手工就诊启动不依赖这份文件。文件不进Git，结构由sourceUseReceiptSchema定义，真实材料尚未配置。

## 状态、恢复与审计

所有版本只能STAGED，返回usableForFormalDiagnosis=false。DRAFT仅允许一次APPROVED或REJECTED决定，version从1到2；原件/预览/范围/导入者/时间不可修改或删除，审核后亦不可重写；撤回/替换将用受控后继，当前没有activate端点。原preview的UNVERIFIED/PENDING_REVIEW标记作为原始记录不改，审核状态与回执另存。

操作key哈希按tenant/clinic唯一，同key同actor/同请求指纹返回原操作结果（标记replayed=true，可能是历史DRAFT，不能当当前状态）；actor或载荷变化409。同原件不同key409，引导查看已暂存版本。并发同key/同source由事务advisory锁序列化。变更及实际actor/role/scope/correlation/version/hash结果审计同事务；审计插入失败回滚；敏感读取先完成事务审计才返回。unknown commit回读原key和指纹收据，无确证返回DIAGNOSIS_COMMIT_OUTCOME_UNKNOWN，保留原key，不能报成功或擅换key。

迁移不搬运、覆盖或激活历史global数据。回滚方式为停止新端点接线，保留新表和append-only收据，不删除业务历史。无当前6码、医师Condition确认或FHIR写入合同变化。

## 实测与边界

新测试35项全部通过，含10项私有PostgreSQL16.15测试、35,867行全量原件往返/空格与x组合码保真、并发幂等、跨诊所拒绝、资格与用途回执、不可ACTIVE/删除/重写审计、审计失败stage/review回滚及读取阻断、真实提交后结果不明的回读、失败提交后的原key重试、实际buildApp四端点。其使用依据是明确SYNTHETIC_FIXTURE_ONLY，不是真实授权/医师会签。Windows至本工单WSL Unix socket使用既有测试wire桥，真实SQL响应未mock，运行配置不含此桥。

现有2021/2022/6码、授权/guard/runtime及临床领域/应用/路由146项回归全部通过（官方原件环境变量已配置，没有跳过）。typecheck与治理检查见工单evidence。新候选需另一AI独立复核；实施者自测不算独立最终验收。真实FHIR/浏览器正式诊断E2E、实际目录使用依据/具资格医师会签、正式激活及部署尚未完成；本切片没有把目录接入Condition生产路径。

## 需要人完成的顺序

1. 由提名确认人核对自己是否为本诊所具资格医师，使用已核验的员工/PractitionerRole资格记录；若尚未核验，请提供已有记录的受控存放位置给负责人，勿把证号/身份证号发进普通聊天或Git。提名姓名不是资格验证。
2. 医师打开既有2022汇总版原件，确认它适合本诊所诊疗范围（西医/中医/中西医/专科按已有clinic medical profile）；说明是否同意纳入、适用范围、限制或不适用项和确认日期。由我绑定原件/预览完整hash并整理回执。不要把2022版本称作已证明最新版本。
3. 所有者/资料负责人审查这份目录的实际使用依据：原出处、内部诊断编码使用条款或书面授权、适用组织/用途/有效期；如果拟再分发，还需另行确认再分发依据。已下载的官方原件可复用，无需重新下载；下载回执和原件hash证明来源完整性，不能自动替代用途审核。如没有现成依据，明确“待审核”，不要求医师虚签。提供已有文件的受控位置，我来查重、核对和接入配置。

完成材料审核、新候选独立复核和所有者接受后，再新建受控后继，将正式检索和显式Condition确认绑定同一approved scoped release，验证真实FHIR精确回读、重试、刷新/重登/切患者/恢复。人不需要编写JSON或修改软件；实际临床确认必须本人执行。

W01历史保全：旧收据的server.ts live raw引用与本后继接线发生差异；新增REQ-W01-historical-custody-receipt.json及W01-custody原字节快照，绑定baseline Git和原hash，W01总账只转移历史实现证据引用/允许路径，原候选/AP/VR/证据等级均保留。新0367仍待独立接受，不能据此视作已接受集成版本。
