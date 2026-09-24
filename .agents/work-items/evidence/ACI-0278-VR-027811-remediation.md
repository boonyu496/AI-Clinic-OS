# ACI-0278｜VR-027811 F1/F2 返修实现记录

- 执行者：`codex@host`。本文件记录返修实现与本地验证，**不是**独立复核报告或 §13.1-03 验收。
- 起点：主线提交 `180a47e0a6c2ff404de4b7144f78568d077afcbb`；独立报告 `VR-027811` 识别原候选 `df72063c41be89179d1ba8044f4dc42c462f7455` 的同键重放缺陷。
- 范围：Integration 临床审计、病历确认及签方仓储重放、处方签署响应、ACI-0278 离线回执验证器与对应回归测试。未修改 Medplum 或 ERPNext 事实源、数据库结构、权限、临床安全规则、库存数量、真实远程主机或历史回执。

## F1 修复

`PostgresClinicalRecordAuditRepository` 对已有 `SUCCEEDED` 终态采用数据库唯一约束驱动的幂等复用：仅当原事件的 tenant、clinic、actor、role、patient、encounter、resource type 和 resource ID 逐项一致才承认同操作成功审计。插入失败、原事件缺失或身份/资源不符仍抛错，由现有路由映射为 503 失败关闭。`ATTEMPTED` 仍追加，未改写审计历史，也未绕过首执行审计。

病历确认仓储在重放原 revision 前核对 Encounter、Patient 和确认人；处方签署仓储在同键 `SIGNED` 路径核对签方人以及原安全确认代码/文本。不同内容拒绝复用原键。病历路由仍在本地重放时调用 `syncFormalNote`，保留“本地已确认而 Medplum 同步未完成”的恢复路径；处方签署成功响应新增 `data.replayed`，供回执验证器区分重放。

## F2 修复

离线验证器现在对五项操作逐一固定完整幂等键、POST 路径与作用域、HTTP 200 成功响应、原业务资源 ID、重放标志/零重复断言，以及逐项前后读回数与最终对账水位。重复操作、请求头键不一致、失败响应、错误原单据或缺读回均失败关闭。内置自检将**临时副本**中的两项旧 503 响应改造成正例形状，只用于证明验证器可接受合法结构；仓库归档的原始 503 回执保持不变，正常 `--verify-raw-receipts` 应返回 `FAIL_RAW_RECEIPTS_INVALID`。新增重算 SHA-256 的失败响应、错误请求键、错误单据、重复操作、错误体与缺读回对抗负例。

## 本地检查与未完成边界

- `corepack pnpm install --frozen-lockfile`：PASS（267 包）。
- `corepack pnpm verify`：PASS；Integration 1448 通过/36 跳过，医生端 267 通过；类型、Lint、格式、构建与治理检查通过。
- 定向 Integration 五文件测试：78 通过；涵盖已有 Medplum 同步失败后同键补同步、审计库不可用失败关闭、审计成功事件严格复用、跨医生及变更安全确认内容拒绝。
- ACI-0278 验证器 `--self-test`：36 个对抗负例、3 个正例通过。归档原始回执机检按预期 FAIL，原因包括两项 503 与五项缺少逐项前后读回。
- 本轮未部署本候选、未在双机执行新的合成 POST、未生成 5/5 成功重放的真实回执，也未独立重测现场认证。代码与合成测试不能提升为 `INTEGRATION-VERIFIED` 或 `E2E-VERIFIED`。

下一步由受控执行者另行按既有授权边界部署/实测新合成就诊，保留五项原始请求/响应及逐项前后只读读回；冻结新 exact SHA 后由**非本候选实施者**独立复核。§13.1-03 维持 `UNVERIFIED_REAL_INTEGRATION / WITHHELD`，整体 `GO_LIVE_WITHHELD`。
