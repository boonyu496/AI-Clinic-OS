# ACI-0235 / WP-4.2 非实施者二次独立复核

- 复核者：`codex@host`，非实施者；2026-09-18，Asia/Shanghai。
- 固定对象：治理 tip `ade7f6fa64582cb80d1196bc4937044e067f7ae2`，直接父/代码 SHA `5dc6a313ca5cd351f3d9f4c2faa4c553f5ce8b1a`，代码父提交 `b8f0341633d4cb5c1bcbd5def8c18997ebd56cfa`，工单基线 `6239eac309b4c6d606f96eda8e86bfaf6bfc4902`。独立副本 `C:\Temp\clinic-aci0235-review-ade7f6` detached 检出治理 tip；业务代码未改。实施者所述 VM `D:` 路径在本宿主机未映射，使用本地可访问 Git 对象全新 clone，不复用脏共享工作树。
- **裁决：FAIL / REQUEST_CHANGES。** 工单仍 `AWAITING_VALIDATION`，不得自签、合入、推送或部署。原 FAIL 的 404 解锁、原键原载荷重放、空正式编码、原有同码歧义和已选来源/医学类型预读后变更，均有返修代码与模拟绿测；下列新负例仍不满足合同。

## P1-1：同一操作键可改绑 releaseId 并获得错误的成功回执

`services/integration/src/domain/knowledge-clinic-formula.ts:185-205` 的 `payloadHash` 不含 `releaseId`；`services/integration/src/database/knowledge-reference-catalog-repository.ts:995-1027,1076-1085` 和内存等价实现只比 `auditId` 与 `payloadHash`，不比原 `releaseId`。`knowledge-clinic-formula-entry.ts:255-264` 对 `replay` 直接返回旧 release。独立 HTTP 负例：医生先以 `auditId=A, releaseId=R1, payload=P` POST 成功 200；保持 A/P，将 releaseId 改为 R2 再 POST，实际 **200/replayed**，预期 **409 `KNOWLEDGE_CLINIC_FORMULA_IDEMPOTENCY_CONFLICT`**。这把 R1 的回执误呈为 R2 请求的成功结果，与 `docs/05-INTEGRATION-CONTRACT.md` 的原键绑定不符。

最小修复：保留内容 hash 语义，不要随意把 releaseId 混入内容 SHA；在 intent、receipt、并发注册、同键重放及 save 内部一律比较同 scope + actor + `auditId + releaseId + payloadHash`。同键任一字段不同稳定 409、不得新写或追加失败审计；完全相同只读重放原回执。补成功后改绑 releaseId、`IN_PROGRESS/OUTCOME_UNKNOWN` 时改绑、跨 actor/scope、原键原载荷重放测试。

## P1-2：提交时只检查选中饮片，不能拦住新的同码歧义

`knowledge-clinic-formula-entry.ts:305-328` 的歧义检测发生在事务外预读；`database/knowledge-reference-catalog-repository.ts:1106-1158` 的事务只锁定组成中选中的 source release/row，未重查本诊所该 `nedl_code` 的全部 `ACTIVE+APPROVED` 身份，也未与另一来源的发布使用共同 clinic 范围锁。内存仓储 `:596-650` 同样只复核选中行。独立交错探针在预读之后、save 前加入另一份已发布 `HERB-001`，其名称为不同饮片；接口实际 **200 并保存方剂**，预期 **409 `KNOWLEDGE_AMBIGUOUS_IDENTITY`**，且无方剂/成功审计。物理 PostgreSQL 交错未执行，此探针证明应用层无提交点全码复核，不冒充真库证明。

最小修复：在保存事务中锁定可串行化的 clinic 范围（或同等可证明的隔离机制），对组成每个正式编码重查当前全部有效身份并比较等价性；发布/撤销/审核有效饮片的事务必须参加同一锁协议，防止谓词幻影。再核对精确来源 release/row/version，歧义返回确定性 409 且 release、formula、成功审计全回滚。补预读后另一来源发布、同时发布/录入、同码等价与不等价、跨 clinic 同码的单元及真实 PostgreSQL 双会话测试。

## P1-3：其他医生的成功回执被当成本人的待处理写，界面无法解锁

`database/knowledge-reference-catalog-repository.ts:848-921` 在无未决 intent 时按 clinic 取**最近任意 actor**的成功回执；内存实现 `:491-509` 相同。`routes/knowledge-clinic-formulas.ts:225-254` 把它返回给医生 B，而操作核对 `:294-316` 按当前 actor 限定，只会给 B `OUTCOME_UNKNOWN`。`apps/doctor-web/src/workspace/ClinicFormulaAuthoringPanel.tsx:63-86,89-103` 因此在 B 打开页面时把 A 的成功回执设为 pending、锁住录入；B 无法得到 A 的同 actor 成功核对。独立双 actor HTTP 探针复现：A 已 200，B 的 pending-write 实际返回 A 的 `SUCCEEDED`（预期无待处理），B 按该三元组核对实际 `OUTCOME_UNKNOWN`。这不是未决写入，服务端本可接受 B 的新写，却被 UI 永久反压。

最小修复：区分 clinic 级未决 gate 与 actor 级最近成功回执；未决 gate 对同诊所医师可见且阻新写，已成功回执仅供原 actor 恢复，不得作为其他 actor 的 pending。操作核对保留 actor 范围。UI 对“他人未决”显示诊所锁及只读协调路径，不尝试用本人的操作核对；待服务器确认 gate 已解除后恢复可用。补 A 成功/B 新开页面可录入、A 未决/B 保持锁、A 核实成功/B 刷新 gate 后解锁、网络读失败仍锁住当前未决写的测试。

## P2：结果未知但最终回滚的恢复流程尚未闭合；真库交错测试需增强

`database/knowledge-reference-catalog-repository.ts:1228-1267` 可持久化 `OUTCOME_UNKNOWN` receipt；注册逻辑 `:1002-1028` 对原键永远返回 unknown、对新键永远阻断；当前代码没有受控调和或终态转换路径。若 COMMIT 不明而实际回滚，诊所自有方剂录入将长期锁闭。不能用一次 GET/404 或用户点击解锁；须给出同范围、原键、可审计的人工/受控对账与恢复合同，或明确列为生产阻断并提供操作手册、权限和审计。`knowledge-clinic-formula-persist.test.ts:218-493` 的 3 个 PostgreSQL 用例因无 `TEST_DATABASE_URL` 被 skip；前两项是第二会话先提交、再调用 save 的顺序测试，第三项是手工持有 `FOR UPDATE` 后直接更新，并未让真实 `saveClinicAuthoredFormula` 与第二会话重叠。补真正交错的双会话实测、0056 物理迁移与失败注入，未跑前只能标 `UNVERIFIED`。

## 独立检查记录与证据上限

- `git rev-parse HEAD`、治理父链与代码父链、`git diff --check 6239eac..HEAD` PASS；AgentOutput `changed_paths` 与 Git 实际变更 **45/45、差集 0**，全部在工单 allowed_paths。候选 exact tip 的原始工作树干净；独立探针只在临时副本修改 `services/integration/src/routes/knowledge-clinic-formulas.test.ts`，未进入候选提交。
- 独立离线固定依赖安装 PASS。Integration 原有定向 9 文件 **63 PASS / 3 skipped**；相关 profile、知识导入/检索扩大回归 8 文件 **49 PASS / 1 skipped**；doctor-web 2 文件 **14 PASS**。独立探针 4 项中 **3 FAIL / 1 PASS**：改绑 releaseId 实际 200、预读后同码歧义实际 200、跨 actor 已成功回执错误返回 pending；另一医生沿原 auditId 尝试时服务端保持不写入（503 unknown），证明未决门禁的基本失败关闭。
- Integration 与 doctor-web `tsc --noEmit` PASS；候选改动 TS/TSX 切片 ESLint PASS；除临时探针外改动 TS/TSX/Markdown 的 Prettier PASS。exact 治理 tip 的 `check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs --self-test` 与扫描 PASS。未跑全量 `pnpm verify`。
- `TEST_DATABASE_URL` 未设置，本机无 `psql`/`docker`；未执行真实 PostgreSQL 0056 迁移、事务交错、真实 OIDC/浏览器 E2E、部署。当前正向证据最多 `TESTED` 的模拟级；本轮因上述阻断项**独立复核 FAIL**，绝非 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
- 收尾清理：已核实临时副本精确路径 `C:\Temp\clinic-aci0235-review-ade7f6` 位于 `C:\Temp`，仅有本轮 clone、离线依赖与独立测试探针；尝试 `Remove-Item -LiteralPath ... -Recurse -Force` 被执行策略在启动前拒绝，未删除任何文件。该副本保留为复现证据，后续由有权限的本机维护者按核准流程清理，勿误删其他临时目录。

## 返修移交

实施者 `cursor@host` 仅在受控隔离候选按 P1-1/2/3 与 P2 一次性返修，不改药品信息、不替诊所安全包会签。交新代码 SHA、父 SHA、治理 tip、AgentOutput changed_paths/自哈希及正式负例；重跑定向/相关回归、双端 tsc、切片 ESLint/Prettier、治理四检。真实 PostgreSQL 不可用就仍标 `UNVERIFIED`，不声称交错已验证。交非实施者再次审查；工单维持 `AWAITING_VALIDATION`，不得 merge/push/deploy。
