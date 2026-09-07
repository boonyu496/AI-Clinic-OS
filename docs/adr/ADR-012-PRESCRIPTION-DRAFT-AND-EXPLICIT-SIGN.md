# ADR-012：处方草稿状态机与医生显式签方

- **状态：** `Accepted — ACI-0123 development/test scope only`
- **日期：** 2026-09-07
- **关联工作包：** RX-01 ACI-0123
- **决策依据：** 项目所有者书面指令「请继续领取执行 ACI-0123」，以及交付队列人类门禁「签方 UI 文案与拒绝理由清单确认」。候选仍须非实施者独立复核。

## 背景与问题

RX-01 需要处方草稿与医生显式签方。ACI-0122 只提供确定性 Safety Engine 评估，固定 `draftOnly: true`，不创建处方。d2a2251 处方草稿候选不是交付祖先，且其结构检查不等于 Safety Engine；交付计划要求内容比对、默认不 cherry-pick。

签方是 L5 正式医疗动作。`AGENTS.md` 禁止 AI 自动签方，禁止用普通保存把草稿变成正式处方，禁止护士/管理员签署。空规则包当前只能 `ABSTAINED`，不得伪装成安全通过。

## 决策

1. **工作层草稿：** Integration 以 `prescription_draft` 保存 tenant/clinic/encounter 范围的处方草稿。这不是第二套正式处方事实。正式临床事实在签方成功后写入 Medplum `MedicationRequest`。
2. **一个高风险状态机：** `DRAFT` / `DRAFT_AI_GENERATED` → `SIGNED` 或 `DECLINED`。`PUT` 保存永不签方。只有 `POST .../prescription-sign` 可签方。
3. **权限：** 护士可读写草稿；评估与签方、拒绝签署仅 `DOCTOR + PHYSICIAN`。AI 没有角色，也不存在自动签方路径。管理员单独角色不能签方。
4. **安全门禁：** 签方必须绑定与当前 `contentHash` 一致的 Safety Engine 结果。`BLOCKED` 不得签署，P0 不允许覆盖。`ABSTAINED`（含空规则包）签署必须携带关闭清单理由 `SAFETY_INCOMPLETE_ACKNOWLEDGED` 及说明；签署不代表安全通过。`PASS` 仍须显式签方动作。
5. **UI 文案：** 服务端返回固定中文文案。草稿、AI 候选与已签署必须语义可区分；主按钮是「签署正式处方」，不是「保存」。
6. **拒绝理由：** 医生拒绝签署只能使用关闭清单；`OTHER_REQUIRES_TEXT` 必须附说明。系统拒签使用稳定错误码，不接受自由文本覆盖。
7. **审计：** 签方与拒绝签署走 append-only 临床审计；审计失败 fail-closed（503），不返回已签方结果。幂等键重放不得产生第二份 MedicationRequest。
8. **不做：** 正式打印（ACI-0124/D-05）、发药、ERP 库存、商业药典、feature flag 关闭签方或安全门禁、cherry-pick d2a2251。

## 备选方案与取舍

把评估通过视为自动签方会违反 L5。允许覆盖 `BLOCKED` 会削弱 Safety Engine。禁止 `ABSTAINED` 签署会在空规则包下锁死 P0 手工处方；因此改为强制知情确认，并在 UI 与 DTO 标明「未完成检查」。

## 数据、权限、临床安全与运营影响

草稿表以 `tenant_id`、`clinic_id` 隔离，每 Encounter 一行当前草稿。剂量使用十进制字符串。库存可用性不得影响签方。Medplum 为正式 MedicationRequest 源；ERPNext 不在本切片写入。

## 迁移、回滚与验证证据

- 前滚：`0016_create_prescription_draft.sql`。
- 回滚：共享环境应用前可 `DROP TABLE prescription_draft;`；进入共享分支后只能追加修正迁移。
- 验证：领域签方门禁、护士/AI/无医师资格负向、阻断不可签、弃答须确认、审计失败 503、幂等签方。不声明生产就绪。
