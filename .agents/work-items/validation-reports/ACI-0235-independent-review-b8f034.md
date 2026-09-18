# ACI-0235 / WP-4.2 非实施者独立复核（exact SHA）

- 复核身份：`codex@host`，非实施者；2026-09-18，Asia/Shanghai。
- 被审候选 `b8f0341633d4cb5c1bcbd5def8c18997ebd56cfa`，直接父提交/代码 SHA `db184f5290db6ec5e3b1fa00013e5318d87736df`；代码父提交/基线 `6239eac309b4c6d606f96eda8e86bfaf6bfc4902`。在 `C:\Temp\clinic-aci0235-review-b8f034` 新建隔离副本、detached 检出 exact 候选。临时独立探针只加在该副本，**未改候选业务代码**。
- **裁决：FAIL / REQUEST_CHANGES。** 工单维持 `AWAITING_VALIDATION`；不合入、不推送、不部署，不自行接受。原有定向测试的绿灯不能覆盖下列安全与数据一致性负例。

## 已验证的正向边界

路由使用同范围 `KNOWLEDGE_CLINIC_FORMULA_AUTHOR`（`DOCTOR + PHYSICIAN`）授权；西医/未配置默认拒绝；成功 DTO 固定 `INTERNAL + FIRST_PARTY_CLINIC_AUTHORED`、`DRAFT + STAGED`，不是患者事实、处方、库存或 L4。既有审核与发布为两个显式动作，第三方合成导入批次原有自审禁令仍在。成功保存的 release、formula 与审计由既有 `saveStagedRelease` 同一事务写入；已知审计插入失败的内存负例会回滚。0055 为审计事件 CHECK 的增量迁移，没有本轮改写 0048。以上仅到静态/模拟级，未替代真 PostgreSQL。

## 一次性返修清单

### P1-1：结果未知时一次旧 GET/404 就能解锁，刷新又丢失原键

`apps/doctor-web/src/workspace/ClinicFormulaAuthoringPanel.tsx:102-142,173-188`：`reconcilePending()` 的 GET 404 或读取异常都设置 `pendingNotSeen=true`；随后“确认未见提交后再操作”会清除 `pending`、通知父组件解锁。`knowledge-review-write.ts:25-44` 对 AUTHOR 只看 release 的 `STAGED+DRAFT`，不核对原 `auditId`；`GET /v1/knowledge/releases/:releaseId` DTO 根本不含操作回执或审计 ID。组件卸载/刷新还会丢失本地 `pending`，再次生成新 `releaseId/auditId`。独立 UI 探针模拟 `POST → 503 OUTCOME_UNKNOWN → GET 404 → 点击确认`，实际调用 `onLockChange(false)`，预期应保持锁定。旧 GET、404、读取失败或用户点击都不能证明原 COMMIT 未发生。

修复边界：服务端提供同权限、同 tenant/clinic/actor 下按原 `auditId+releaseId+payloadHash` 的**只读操作核对**，返回可证明的 `SUCCEEDED / OUTCOME_UNKNOWN`；未决状态必须在服务端可恢复，不能仅存在组件 state，也不能依赖浏览器长期敏感存储。只有匹配的持久成功审计/回执或受控、可审计的人工调和才解除写闸。UI 展示原 ID；GET 不见、404、超时、异常、组件 remount 及释放状态已由他人推进时均保持新写入锁。缺乏可核实的未提交证明，不提供点击解锁。

必补测试：COMMIT 已成功但响应丢失且首次 GET 旧/404；GET 500；后续读取见到相同状态但没有原 auditId；卸载/重载；两个管理员/新键绕过；确认原 auditId 的可靠成功后只读重放。断言新 POST 不发送、原键可查、正式手工诊疗仍可用。

### P1-2：原操作 `auditId+releaseId` 无幂等重放

`services/integration/src/domain/knowledge-clinic-formula-entry.ts:131-177` 在查询同键回执之前先用当前 `existingReleases` 做数据集冲突判断；同一 payload、同一 releaseId/auditId 成功后重放进入 `stageClinicAuthoredFormula` 的重复 dataset 分支（`knowledge-clinic-formula.ts:224-252`），随后对**已用过的 auditId**再次写失败事件。独立路由探针第一 POST 200、原请求原样重放实际 **409**（预期返回原回执且不追加审计）；在 PostgreSQL 审计主键冲突又可能被外层泛化为未知。新路由未接受 HTTP `Idempotency-Key`，与 `docs/05-INTEGRATION-CONTRACT.md` 的有副作用请求基线不符；body 中的 auditId 可以作为逻辑键，但必须具备持久的同键同载荷重放语义。

修复边界：在同范围及 actor 下为录入建立持久操作意图/回执，绑定原 `auditId`、`releaseId` 与规范化 payload hash；相同键同载荷只读重放既有结果，不再触发新业务写或失败审计；同键异载荷稳定 409；不同键不能绕过未决写。若以 auditId 兼任 `Idempotency-Key`，显式接受并校验请求头与 body 一致，或以受控 API 合同声明等价机制；不能只凭 dataset/code 冲突假充幂等。将 COMMIT 不明、成功回执、失败审计、旧键重放与异载荷冲突纳入测试。

### P1-3：饮片编码来源不唯一，且可把名称当编码

`knowledge-clinic-formula-entry.ts:22-51` 从各 `ACTIVE+APPROVED` release 聚合身份行时，遇到同 `code` 直接用 `seen` 丢弃后续来源；`:150-160` 只把纯 code 数组交给领域门禁，`knowledge-clinic-formula.ts:200-221` 只检查 `includes`。独立路由探针造出本诊所两份已审核发布批次，均有 `HERB-001` 却指向不同饮片名称；接口仍 **200** 并保存方剂（预期 `KNOWLEDGE_AMBIGUOUS_IDENTITY`、无方剂/成功审计）。此外 PostgreSQL `knowledge-reference-catalog-repository.ts:582-584` 将 `nedl_code = NULL` 的 `TCM_HERB` 映成 `generic_name` 作为 `code`，而 0048 表 `nedl_code` 可空；这允许名称穿过“必须引用饮片编码”的门禁。当前 composition 仅存 `{herbCode,role}`，缺少 source release/row/version，无法重现到底是哪一份已发布身份。

修复边界：对每味饮片使用本诊所受控、非空的正式身份编码并保留可追溯 source release/row ID 与版本；同 code 指向多条不等价有效身份时失败关闭或要求医生明确选择具体有效身份，绝不静默取第一条。对空 `nedl_code` 禁止用名称冒充编码；若合法编码另在别列，先明确合同与迁移。服务端不信客户端 display/name。补同码不同药、跨诊所同码、空码/仅名称、非现行 source 与明确唯一编码负例；入库后可回溯原批准来源。

### P1-4：医学类型与饮片有效性只在事务外读一次，保存时不再校验

`knowledge-clinic-formula-entry.ts:131-174` 先从独立仓储读 medical profile、ACTIVE+APPROVED herbs，然后才调用 `saveStagedRelease`；`database/knowledge-reference-catalog-repository.ts:365-490` 的保存事务只插 release、formula、audit，没有重读/锁定 profile 或组成来源。两个临时模拟交错负例分别在 save 前将 TCM 改为 WESTERN、将来源 release 改为 REVOKED，接口均 **200** 并写方剂（预期拒绝）。这不是物理 PostgreSQL 交错证明，但明确显示没有提交点校验，违反“仅 TCM/INTEGRATED 可录、每味药为本诊所 ACTIVE+APPROVED”的接受条件。

修复边界：把当前 medical profile 与每个精确饮片来源的状态校验移到保存同一事务，按稳定顺序锁定 scope/profile 与来源 release/identity 行；与切换类型、审核/撤销/发布的并发写保持互斥或 CAS。检查、方剂与成功审计应是一个可线性化提交；若状态变化，确定性 409，无方剂/成功审计。补两个会话的真实 PostgreSQL 交错：类型切换、饮片撤销、审核状态变化、同码并发导入与同键并发录入；无 `TEST_DATABASE_URL` 时仍标 `UNVERIFIED`，不能用 mock 代替。

### P2-5：切片 ESLint 未通过

`apps/doctor-web/src/workspace/ClinicFormulaAuthoringPanel.tsx:17` 的 `roles` 常量仅用于类型位置，独立 ESLint 报 `@typescript-eslint/no-unused-vars`。用明确的角色联合类型或实际运行时校验/选项复用处理，不削弱域端枚举；补跑全部改动 TS/TSX 的 ESLint。

## 独立执行与证据等级

- Git 父链、detached `HEAD=b8f034...`、`git diff --check 6239eac..b8f034` PASS；实际变更 38/38 与 AgentOutput `changed_paths` 完全一致，均在工单允许路径内。
- 离线 `pnpm install --frozen-lockfile --offline` PASS。原有 Integration 定向 8 文件 **55 PASS**（含知识仓储 SQL 假事务回归）；doctor-web 定向 2 文件 **13 PASS**。独立探针在临时副本共 **5 FAIL**：原键重放 409、同码歧义 200、饮片撤销交错 200、类型切换交错 200、旧 404 解锁。探针文件为临时副本的 `knowledge-clinic-formulas.test.ts` 与 `ClinicFormulaAuthoringPanel.test.tsx`，不计作候选原有绿测。
- 两端 `tsc --noEmit` PASS；改动 TS/TSX 的 ESLint **FAIL**（上文 1 项；两份临时探针文件排除），改动 TS/TSX/Markdown 的 Prettier PASS（同样排除探针）。exact 治理 tip 的 `check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs --self-test` 与正式扫描 PASS。
- `TEST_DATABASE_URL` 未设置，也无本机 `psql`/`docker`；未做物理 0055 迁移、PostgreSQL 并发/故障注入、真实 OIDC/浏览器 E2E、部署。当前通过证据仅静态与 mock/simulation；候选**不达独立验证 PASS**，更非 `INTEGRATION-VERIFIED` / `E2E-VERIFIED` / `PRODUCTION-READY`。
- 收尾尝试清理独立临时副本时，递归删除命令被执行策略拒绝；`C:\Temp\clinic-aci0235-review-b8f034` 仍保留，仅含此轮 clone、离线依赖和临时探针，不是候选提交。需由具备权限的本机维护者按核准流程清理，勿误删其他临时目录。

## 下一次交接要求

实施者只在受控隔离候选内按 P1-1 至 P2-5 一次性修复，保留本工单非目标边界，不启动药品信息修正或诊所规则会签；交付新代码 SHA、父 SHA、治理 tip、更新后的 changed_paths/自哈希与正式负例。逐层跑定向及相关事务回归、双端 tsc、改动切片 ESLint/Prettier、治理四检；真库不可用就如实留 `UNVERIFIED`。由非实施者再审新 exact SHA。工单在此之前继续 `AWAITING_VALIDATION`，不得 merge/push/deploy。
