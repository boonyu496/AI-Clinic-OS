# ACI-0231 / WP-3.1 exact-SHA 独立复核

- 复核者：`codex@host`；实施者：`cursor@host`；2026-09-17 Asia/Shanghai。
- 代码 SHA：`24d024a319019e1eafdcc7b9b44463b4def36f20`；交接 tip：`e45fb739e7ef9c9f288dc5512cd030730e8c8b12`；基线：`603ea19650e0406e286462f901a9cc9a615a804a`。tip 只补交接。`D:\chengxu\clinic-os-phase3-wp31` 在本复核主机不可访问；从共享 Git 对象克隆至 `C:\Temp\clinic-aci0231-review-e45` 并 detached checkout tip，未触碰候选业务代码、未 merge/push/deploy。
- **结论：FAIL / REQUEST_CHANGES；ACI-0231 保持 AWAITING_VALIDATION。** 下列缺口需一次性修复，不能把定向测试绿灯视作独立验收。

## 一次性返修要求（均补对应负例）

1. **R1 / 未审核子行进入 Evidence Pack（阻断）**：`services/integration/src/domain/knowledge-retrieval-entry.ts:26-51` 只检查 release `ACTIVE+APPROVED`，`services/integration/src/database/knowledge-reference-catalog-repository.ts:511-565` 对药品、方剂、经典、诊断、穴位的查询仅按 tenant/clinic/release，不检查子行 `review_status`；内存仓储亦如此。独立探针建立 ACTIVE+APPROVED release + DRAFT drug，查询 `SYN-001` 得到 `ready` 与 1 条出处。请在数据库查询及内存/领域边界只允许 APPROVED 子行，覆盖所有五表、跨诊所、DRAFT/REJECTED；不得依赖批次状态推断每个子项审核状态。
2. **R2 / 合成身份被宣称官方出处（阻断）**：`services/integration/src/domain/knowledge-profile.ts:64-112` 对任意 drug 都映射 `KB-DRUG-OFFICIAL` 并标注“药品说明书/药典标准”；`services/integration/src/domain/knowledge-retrieval.ts:126-136,213` 丢弃 `sourceKind`，把 `sourceType` 错设为 domain。`SYNTHETIC_TEST_ONLY` 身份在独立探针中复现此标签，而本工作包只有编码/名称，并无说明书正文或官方审批验证。请保留真实 sourceKind/许可/版本作为溯源，不得让合成、开放或内部来源显示为官方说明书/药典或享受官方排序权重；对缺失的官方溯源保守标为非官方/夹具或不出现在临床检索，增加来源矩阵负例。
3. **R3 / 无证据时错误返回 ready（阻断）**：`services/integration/src/domain/knowledge-retrieval.ts:190-198,291-315` 以 `weighted > 0` 为唯一门槛，独立探针证明关键词 0、余弦仅 `0.001` 的无关查询得到 `ready`。请设置可解释、可回归的最低相关性/证据门槛，低相关或无匹配结构化弃答，覆盖向量-only 的弱相似、负相似、词命中和经典排序。
4. **R4 / 可选向量故障未降级且患者自由文本可能外送（阻断）**：`services/integration/src/domain/knowledge-retrieval-entry.ts:104,180` 无异常降级；提供方失败使本可用的 `SYN-001` 关键词检索直接 reject。`services/integration/src/routes/knowledge-retrieval.ts:26-30` 接受任意 200 字查询，再传至 embedding provider，独立探针证明 `张三 13800138000` 被原样交给 provider。请保证提供方失败返回关键词检索或明确安全弃答，不得伪称已降级；患者/就诊自由文本绝不能进入向量请求、索引或外部适配器，可默认仅关键词并设计明确隐私门控后再开 query embedding。`server.ts` 目前未接线 live provider，故这是配置后可触发的缺陷，不声称已在生产外送。
5. **R5 / 向量响应身份错配（阻断）**：`services/integration/src/adapters/knowledge/openai-compatible-knowledge-embedding-provider.ts:70-99` 只核对总条数/维度，排序后不核对 `index` 完整、唯一、范围；独立探针证明两个输入对应的两个 `index:0` 被接受并按位置分配向量。请拒绝缺失、重复、越界和非整数 index，确保向量与输入项一一对应；失败时遵循 R4 的降级，不把错配向量变为出处。
6. **R6 / 医生界面检索失败显示上次出处（阻断）**：`apps/doctor-web/src/workspace/KnowledgeRetrievalPanel.tsx:14-30,55-75` 在第二次查询失败时仅更新错误，没有清掉第一轮结果；独立组件探针复现新查询错误与旧药品出处同时显示。请在查询变化/开始/失败时清除或明确绑定并标示旧结果，使失败绝不展示为当前查询出处；覆盖成功→失败、成功→空查询/改词、并发或重复点击状态。
7. **R7 / 交接空白卫生（非行为阻断）**：`git diff --check 24d024a..e45fb7` 报 `AI-HANDOFF.md:4721` 行末空白；修复该行，并对新候选执行 exact-SHA diff check。基线到 tip 的 `AI-HANDOFF.md` 另有历史 CRLF 行尾提示，不应借此做全文件重排。

## 证据级别与保留边界

- 独立临时探针：Integration 6/6 PASS（**复现缺陷**；其中 5 项领域、一项适配器）；doctor-web 原用例 + 独立失败后旧出处探针 3/3 PASS（同为缺陷复现）。探针只位于 `C:\Temp\clinic-aci0231-review-e45`，不属于候选提交。
- 候选原定向 Integration 9 文件/36 测试 PASS；Integration / doctor-web `tsc --noEmit` PASS；`validate:work-items`、`validate:handoffs`、`validate:agent-governance` PASS。定向测试并未覆盖上述负例。
- 原有诊所 scope、医师鉴权、L0 `isL4=false/assistanceOnly=true`、经典 cap2/排官方后、0051 JSONB/无 pgvector 强制依赖已在静态/假仓储范围核查；这不是针对真实数据库的认证。当前 runtime 未装配 live embedding provider，索引端点配置下返回 503，关键词路径可用；不宣称 hybrid 已上线。
- 未跑全量 `pnpm verify`、真 PostgreSQL 0048–0051、真实 provider、浏览器 E2E、部署。修复后由非实施者按 R1–R6 负例与原回归在新 exact SHA 重审，再考虑独立门禁；不得自行把状态改为 ACCEPTED 或 merge/push/deploy。
