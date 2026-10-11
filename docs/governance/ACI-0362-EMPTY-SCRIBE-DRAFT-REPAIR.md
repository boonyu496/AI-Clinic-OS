# ACI-0362 转写后空提炼与原文核对返修

- 状态：DRAFT / 实施与验证中；Parent/review_base `84cee52bd390f713829673bd0a32a24d5a4a5055`。交付计划 W11 的受控后继，旧候选与 VR/AP 保留。所有者本轮授权日志采集与修复，不推定新版本发布。
- 现场脱敏证据：2026-10-11 13:58、14:01 第二/第三段上传与 finalize HTTP 200；讯飞转写分别 3/6 段，DeepSeek 草稿 fields 数组均为空，仍标成 DRAFT_READY。第一段有事实字段，但 sourceSpanIds 为空；ASR 说话人均 UNKNOWN。仅采集哈希标识、状态、计数、长度与时间，未读取临床正文、音频或 Provider 原始输出。详见 `.agents/work-items/evidence/ACI-0362-field-*`。

## 固定范围与修复

1. Provider 适配器严格验证现有 chiefComplaint/exam/limitations JSON 字段，拒绝数组、未知键、畸形类型、空事实和无有效来源。空事实以 `LLM_NO_EXTRACTABLE_FACTS` 结构化弃答，避免伪造文字。未改变模型、提示词、允许医疗行为或字段范围。
2. 领域层在保存前拒绝空/空白字段与无有效转写来源，覆盖所有 Provider。UNKNOWN 仍为未识别，不猜患者/医生；来源引用包含可用 UNKNOWN 原文，标注不确定性。引用是输入来源，不代表模型语义准确性已经验证。
3. 提炼失败进入既有 FAILED 并释放设备及医生活跃占位，持久化 `CAPTURE_DRAFT_EMPTY/INVALID/UNAVAILABLE`，审计结果 FAILED；只有 CAPTURE_DRAFT_* 失败允许显式重试原转写，不重新ASR，也不把旧段重新置为活跃DRAFTING。成功清除失败标记；设备释放查询检查其他活跃run，旧成功/失败不得释放新BUSY。并发旧重试串行保存一份草稿和生成审计，晚失败不得降级已完成结果，撤回期间晚草稿不可保存。原始转写保留；音频仍按既有转写后删除政策处理。
4. 电脑端显式、同范围、审计读取本段转写，显示原文、医生修订、未知说话人及听辨不确定性。切换接诊/录音、关闭或撤回后清除显示，丢弃晚响应；无浏览器持久存储或自动回填。历史空草稿准确显示无可用内容，禁止空采纳。
5. construction 捕获仓库清除失败标记与真实 PostgreSQL 保持一致；模拟测试不冒充数据库验证。

## 归属与边界

转写和 AI 草稿仍属 Integration 工作层；正式临床事实仍只由医生显式确认写入 Medplum。使用既有 CLINICAL_SCRIBE_READ/CONTROL、tenant/clinic/Encounter 校验、有效医师资格与审计；不授予护士/管理员/AI 临床读取权。无 ERP 写入、无迁移、无新端点/依赖、无同意或保留政策变化。

历史空草稿保持原版本。现有数据库每会话只有一份草稿，不伪造“历史重新提炼”或覆盖原结果；可通过原文核对、手工记录及明确补充录音继续。真实 Provider 为什么语义弃答尚未确定；本轮未主动调用现场模型或重跑实际会话。合成合同绿测只能证明验证、隔离与恢复，不代表实际中文识别/提炼质量或正式运行验收。

## 验证与下一步

固定 12 个原失败反例，连续同 Encounter 第二段空结果、显式恢复与幂等重放，原文读取/晚响应/撤回/错绑定，真实 PostgreSQL 空结果不落库、失败审计、审计故障回滚与跨范围拒绝，以及既有 W11/病历补正回归。原始记录与执行回执位于 `.agents/work-items/evidence/ACI-0362-tests/`。

冻结 clean exact candidate 后由其他 AI 独立复核；所有者签收及新后继测试站发布分别确认。实际语音质量由所有者实体复验；`GO_LIVE_WITHHELD` 保持。

## R1 独立失败与本轮返修

原 `329145cee937aa376cd8dc653a949e3b78ac3e7e` 保持冻结，VR-036201 FAIL/REQUEST_CHANGES 保留。独立自然BUSY反例证实DRAFTING持续弃答占位，新后继采用上面的FAILED恢复合同，并修正ACI0361残留gate_id。新增真实PG覆盖自然bind BUSY、重复空结果、下一段、同/跨Encounter旧重试与新BUSY隔离、并发幂等、非draft失败禁止复活、同意撤回晚响应；无迁移。用户确认第二段是主诉或症状，但未授权读取现场正文或重跑真实Provider，模型语义失败原因仍未直接验证。
