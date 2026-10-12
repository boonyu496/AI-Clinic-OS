# ADR-049 账号绑定诊断材料草稿

状态：DRAFT，受控ACI0373；不是已批准临床政策。

上下文：空白纸表需要转成账号可追溯填写，资格/会签/用途本人决策不能因输入文字自动成立。

决策候选：Integration工作层提供只DRAFT材料提交/读取，服务端固定source pin、actor/scope/时间，限定权限；同事务保存记录和审计，追加不可变，不接任意URI/证件/第三方数据库。既有DIAGNOSIS_CATALOG_STAGE复用于非临床资料暂存/读取，PHYSICIAN_SUITABILITY另需DIAGNOSIS_CATALOG_REVIEW及有效PractitionerRole。所有材料都不进入现有FileSourceUse/PhysicianCosign provider或临床正式准入；不得以“草稿已提交”显示“审核通过”。

替代方案：仅纸表缺账户追踪；直接自动生成APPROVED破坏许可/本人会签与资格边界，拒绝；独立新服务增加P0成本，不采用。

归属/安全/临床：Integration只存资料说明与受控位置引用，无患者事实/ERP经营写入；可信身份、tenant/clinic/actor授权与敏感读取审计。输入URI只作为未验证文字，不SSRF/本地读取；数据不存浏览器storage，不普通日志。医师本人草稿不等于正式会签或资格核验。

运维与迁移：复用现有PG，0080加法两表与append-only触发器；明确缺库/失败/unknown；不schema startup。回滚停新接线保留已有记录和审计；回滚SQL只允许两表为空时删除本新增结构，非空拒绝。已有formal/手工链不依赖新资料收集。
