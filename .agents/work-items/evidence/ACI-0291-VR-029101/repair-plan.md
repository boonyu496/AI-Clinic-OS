# ACI-0291 固定合同矩阵与一次性返修计划 v1

执行者：`codex@host`。原实施者：`antigravity@host`。本计划依据 ACI-0291 WorkItem、ADR-016、ADR-032、`docs/05-INTEGRATION-CONTRACT.md:159`、`docs/10-AUDIT-SPEC.md:68` 与仓库宪法。所有返修均在隔离工作树进行，原始独立报告保持 FAIL，返修者不签最终 PASS。

| 要求 ID | 来源、生产不变式 | 正常及对抗类别；关闭标准 | 原状态 |
| --- | --- | --- | --- |
| SP-00 | 复核协议 §0.1、步骤 1–2、WorkItem；候选、父提交、完整路径和必要原件可在干净 detached 树复算，治理 JSON 符合 Schema。 | 正常：三元组、Git blob 哈希、Schema/自哈希全通过。负例：未跟踪原件、错哈希、错路径或不合法 Schema 均阻断。 | FAIL / F01 |
| SP-01 | WorkItem 验收 1；ADR-032 §决策 3–7；显式唯一映射，核验绑定映射版本，歧义/停用/跨诊所失败关闭。 | 真实调用链与同类不同药品/诊所负例；至少隔离模拟测试，真实 ERP 映射待集成验证。 | 字节静态预检，正式 UNVERIFIED |
| SP-02 | WorkItem 验收 2–4；ADR-016 §决策 2、5–7；ERP Stock Entry DEDUCT/RETURN、FEFO、批次/单位和负库存。 | 正常、多批次、多单位、过期/隔离/不足、ERP 拒绝；精确十进制字符串和 409，禁止直接改余额。 | 字节静态预检，正式 UNVERIFIED |
| SP-03 | WorkItem 验收 5；ADR-016 §决策 3–4；`docs/05` 过账条款；同键、不同键并发、外部超时与 FHIR 补偿必须保留单一可恢复操作。 | 正常/重复/并发/超时后成功/结果不明/补偿不明；持久原键、读后恢复，未决时禁止新键。真实 PostgreSQL+ERP/FHIR 另取证。 | FAIL / F02、F03 |
| SP-04 | WorkItem 验收 5；`docs/10-AUDIT-SPEC.md:68`；审计失败 503，不把真实已过账事实写作未变动或成功完成，保留可核对的操作。 | ATTEMPTED、终态审计失败、持久化更新失败的前后边界；不可宣称无 ERP 变动，需待对账和同键恢复。 | FAIL / F02 |
| SP-05 | WorkItem 验收 6；协议步骤 5；测试、类型、Lint、格式、四项治理检查。 | 非实施者在冻结候选执行并记录原始输出；mock 仅为模拟级。 | UNVERIFIED |
| SP-06 | WorkItem 验收 7；GO_LIVE_WITHHELD、GL-OBS-5DAY 不解除。 | 不接真实患者/生产流量；真实 PostgreSQL、ERP、Medplum、浏览器及生产另需受控取证。 | WITHHELD |

## 根因、最小修复与关闭证据

| 发现 | 定位、触发与后果 | 最小修复与必补测试；关闭标准 |
| --- | --- | --- |
| F01 / SP-00 | WorkItem/AgentOutput 未给 Candidate SHA、Parent SHA、changed_paths；三份治理材料均未在 HEAD 提交树，TaskRequest 17 项、AgentOutput 8 项 Schema 错误。共享树有大量其他任务改动。无法证明被审对象。 | 在隔离树只引入本工单原件及必要合同原件，修正 JSON Schema、引用原件与自哈希，提交候选；候选外绑定完整 changed_paths、Parent 与逐 blob 哈希；另一位 AI 在干净 detached 检出复验。原始失败不改写。 |
| F02 / SP-03、SP-04 | `routes/stock-posting.ts:941-954` 在 ERP 和 FHIR 成功后才写 SUCCEEDED 审计，失败则 503，但 `stock_posting` 已标完成；`966-976` 对外部调用后任意异常写 `FAILED/stockMutated:false`。重放又在 `486-509` 直接返回旧记录，可能把实际已扣库的未知事实说成未扣库或已完成。 | 分阶段记录已发出 ERP 请求、已确认 ERP/FHIR，异常时以原键只读对账/未决锁保护，不能写假失败；终态审计前不得对外宣称完成。补测试：终态审计失败、ERP 结果未知/抛异常、FHIR 补偿未知、持久化故障；检查原键、状态、库存事实和新键闸门。 |
| F03 / SP-03 | `routes/stock-posting.ts:486-579` 查询、检查和 `save` 是分离操作；`database/stock-posting-repository.ts:54-85` 只约束同一幂等键，不约束同 Encounter 同时两个不同键。两请求都可按同一剩余量过闸并各自发 ERP Issue。 | 在持久仓储增加按 tenant/clinic/encounter 的原子未决预约或等效锁；在数据库与内存适配器确保并发只有一个请求进入外部写，另一个收到稳定冲突/待对账；用并发屏障测试两个不同键同时请求，不能双写。需物理 PostgreSQL 竞态验证。 |
| F04 / SP-02 | WorkItem 要求采购/发药单位集中精确换算，但当前提交中本工单只新增两条路由测试；正式 ERP writer `erpnext-rest-inventory-writer.ts:355-357` 固定 `conversion_factor:1`，仅因上游传 `baseQuantity` 才成立。采购单位转换的真实 ERP UOM 表接入和实库一致性没有 ACI-0291 候选证据。 | 先核对 `inventory-batch-read-model` 和 ERP reader 的转换来源，补不同单位及非整数倍率、版本/歧义负例；若写侧始终接基础单位，明确记录该不变式并由快照转换结果证明。真实 ERP 单位配置仍标 UNVERIFIED，不能用 synthetic 表冒充。 |
| F05 / SP-03 | `routes/stock-posting.ts:810-895` 对任何 FHIR `MedicationDispense` 同步异常立即发 ERP 反向事务。FHIR 写后丢回执时临床记录可能已存在，反向入库会造成两个事实源相反。 | 用原 `idempotencyReference` 调用已有 `queryMedicationDispense` 只读核对；查到原件则继续，查不到或查询异常视结果不明，保留 ERP 原事务、原键并阻断新键；只有可证明尚未发 FHIR 写入（如 sync adapter 未配置）才允许补偿。补写后丢回执、只读查询不明和明确未配置三类测试；真实 Medplum 待独立集成验证。 |

数据归属：ERPNext 是库存事实源，FHIR 是临床发药事实源，Integration 仅保留协调状态。权限仍为同诊所医生/护士的 `DISPENSE_VERIFY`；审计不能在外部成功后被描述为“绝无库存变动”。不改临床政策、迁移或生产配置。无真实患者、无 merge/push/deploy。
