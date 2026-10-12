# ACI-0369 W04正式目录检索与同版诊断确认

DRAFT / AWAITING_VALIDATION；codex@host；W04 / CLIN-01 / G1-02-D / B1。基线fb1f3744c87038f5e657fa95750b2274e4a05548由VR036801/AP036801接受，保留旧冻结。

## 复用与范围

复核0366差异清单及历史8a5333bc的diagnosis-codes路由。旧全局active检索未把可信scope传库，不能整段恢复。复用0365原件/preview/排名、0367 scoped不可变APPROVED审核/审计/来源用途回执、0368 strict临床输入及现行FHIR写意图/成功精确回读。新增受控服务端医师exact会签收据门禁及正式codes只读API，Condition携带catalogSelection；检索和确认调用同一准入解析。既有STAGED/list/preview合同不变，不以STAGED或reviewStatus单独授权正式使用。

会签收据是另行核准、服务端保管并固定原始字节的材料，包含tenant/clinic、release及其version/source/preview/dataset、reviewedBy、有效期、scope/profile版本、具资格医师绑定与证据引用。它与来源用途回执都不接受请求体提供。软件实现不生成真实APPROVED材料、不配置实际收据。真实启用须资料负责人审核内部诊断编码使用依据、具资格医师本人exact会签及当前诊所注册核验，之后另受控非秘密配置发布。此DRAFT合同及合成收据不能当已批准事实。

正式检索须可信当前scope/资格/已配置medical profile支持NHC；目录必须完整固定2022原件、APPROVED且review actor与会签一致，现行用途与会签未过期。返回原始单一PRIMARY码/名称/行号及固定版本。复合编码/附加码/非规范空白码暂不允许自动转换或拆分正式提交，原件和preview仍保留供审核。Condition仅一个NHC编码并要求exact selection，服务端重核code/display/row/profile/版本/哈希，固定FHIR Coding.version和catalog selection来源extension，禁止混入旧码或客户端授权字段。临床事实唯一写Medplum；目录仓储不保存患者，不接ERP；权限/临床审计/显式医师确认与幂等恢复沿用现行链。

本切片不新增状态机/SQL/依赖或普通管理员activate按钮。已APPROVED目录在0079不可变，后继仅读；配置凭证每次读取校验固定字节和有效期。新写失败关闭；原成功和未知结果恢复仍只查原Condition，不授权重复写。FHIR/browser实际边界另验。完整W04 PARTIAL、GO_LIVE_WITHHELD。

## 验证

相称测试覆盖真实原件解析、正式检索/确认同版绑定、跨tenant/clinic与资格、缺失/过期/错版收据、草稿/拒绝、profile漂移、复合码、未知字段、FHIR输出及成功/unknown恢复。新增仓储读返回已存用途收据，不改SQL语义；若修改SQL另真PG验证。实际HTTP用buildApp；mock transport只证明FHIR合同，不称真实FHIR/浏览器E2E。新exact由其他AI独立复核。

## 实际交付与验证

后端IMPLEMENTED/TESTED；347项/23文件全部执行通过0skip：74个新单位/HTTP/FHIR transport合同反例与1个新真PG正式读取/选择测试，272现行回归（包括10真PG事务/审计/幂等/unknown/隔离）。原件仍35867行，2021 preview和2022原件均复用。类型/源码lint通过。所有临床资格、用途/会签都是显式SYNTHETIC测试fixture；实际配置未写。PG16.15新建空集群已停止，库/schema审计保留在私人临时目录，没有接诊所数据库。Win→WSL桥接初轮失败及DB时钟164ms领先导致即时合成会签被严格门禁拒绝，记录initial-failures；最终显式fixture clock按真实DB审核时间设定，不加生产宽容值、不削弱时间检查。

新API/runtime已实际接入buildApp/server候选，当前没有医师工作台目录选择UI变化：下一后继复用既有EncounterDiagnosisPanel/clinic-api，补携带selection、刷新/切人/错版提示，并在资料门禁满足后真实FHIR与浏览器验证。正式输入需规范单一原始码，真实2022中的+/*复合码保持原文供preview审核且被正式路径拒绝；不拆分/裁剪/猜测。没有SQL语句或迁移变更（read的SELECT *已包含用途字段），本项真PG证明新增返回字段与正式服务接线，不冒充FHIR。

原成功POST仍在当前准入有效时精确回读；收据过期后此新请求会被门禁拒绝，已存临床历史与独立unknown对账读取继续可用，不删除事实/重签或改键。此边界不等于凭证撤销事务或全系统发布完成。旧STAGED/preview、profile规则、来源内容及严格拒绝未知字段保持。待非实施者exact独立复核与owner签收，完整W04 PARTIAL、GO_LIVE_WITHHELD。

FHIR调用前第二次准入核验覆盖患者/意图I/O后的会签撤回与用途到期；确定未调用FHIR的失败记录原意图FAILED，失败审计不可用才保留unknown，不能改键自动重写。最终75新测试（74单位/HTTP/transport、1真PG），272现行回归，共347项0skip。
