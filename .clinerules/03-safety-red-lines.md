# 安全红线速查（详细版见 AGENTS.md）

本文件只是高频红线的紧凑提醒，完整约束以根目录 `AGENTS.md` 为准。任何一条被任务要求违反时：停止并请求人类审查，不得作为"顺带修改"执行。

## 数据所有权

- 临床事实唯一源 = Medplum/FHIR；经营事实（药品、库存、批次、效期、收费、支付）唯一源 = ERPNext/Marley。
- 跨系统读写只经 `services/integration`；前端和其他服务不得持有平台特权凭据或直连平台库。
- 所有第一方业务数据和映射 MUST 带 `tenant_id` + `clinic_id` 作用域；查询和唯一约束在服务端强制，不靠前端过滤。
- Knowledge Engine 不得存患者数据为公共 chunk/embedding/训练数据。

## 临床安全

- AI 输出永远是草稿/建议；`DRAFT_AI_GENERATED` 只能经医生显式确认动作变为 `CLINICIAN_CONFIRMED`，普通页面保存不得静默转正。
- 护士/管理员/AI 不能签署病历、诊断、处方；SOLO 模式下医生自助发药仍须签方后二次核验并产生 `SELF_DISPENSE_VERIFIED` 审计。
- L3/L4 建议必须过确定性 Safety Engine（非 LLM prompt）；L5 正式医疗动作永久禁止自动化。
- 证据不足时返回结构化弃答（abstention），拒绝猜测是正确行为。
- Feature flag 不得关闭：医生确认、审计、患者匹配人工确认、Safety Engine 必需检查、租户隔离、服务端授权、过账记录不可变。

## 范围锁定

- 本轮 Clinic-only：系统用户仅平台管理员、诊所管理员、医生、护士。禁止新增患者账号、`/patient` 路由、患者门户、在线预约/缴费/续方入口。患者建档是员工维护的 FHIR `Patient`，不是患者账户。

## 完整性与审计

- 库存数量只能经 ERPNext 可审计事务（movement/entry/reconciliation）变化；发药默认不允许负库存；过期/隔离批次不能正常发出。
- 金额用十进制/最小货币单位，禁用二进制浮点。
- 有业务历史的记录禁止硬删除；用停用/冲正/作废 + 关联审计。
- 高风险正式动作在审计写入失败时 fail-closed 并可见报错。
- 时间戳：持久化/审计用 UTC，业务日计算与显示按 IANA 诊所时区。
- 每个请求/异步操作带 `correlation_id`；外部 Provider 响应按不可信输入校验。
