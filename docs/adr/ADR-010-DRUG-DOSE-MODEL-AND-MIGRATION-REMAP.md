# ADR-010：药品剂量模型与 0004/0005 迁移重排

- **状态：** `Accepted — ACI-0121 development/test scope only`
- **日期：** 2026-09-07
- **关联工作包：** RX-01 ACI-0121
- **决策依据：** 项目所有者书面指令「请继续执行 ACI-0121」，以及交付队列对「吸收 d2a2251 候选前先重排 0004/0005 冲突」的人类门禁。候选仍须非实施者独立复核。

## 背景与问题

交付基线 `delivery/dlv00-clean-baseline` 已包含不可改写的共享迁移：

| 编号 | 交付基线已冻结文件                          | d2a2251 同号文件（不是交付祖先）     |
| ---- | ------------------------------------------- | ------------------------------------ |
| 0004 | `0004_create_drug_catalog_item.sql`         | `0004_create_diagnosis_draft.sql`    |
| 0005 | `0005_create_inventory_status_snapshot.sql` | `0005_create_prescription_draft.sql` |

交付计划要求在吸收 d2a2251 前先重排编号冲突，且内容比对后默认不 cherry-pick。`AGENTS.md` 禁止改写已进入共享分支的迁移。若把 d2a2251 的 0004/0005 原号并入，会覆盖药品目录与库存快照，破坏 WP-MVP-01A。

同时 RX-01 需要一份诊所可读的临床剂量规格，供后续处方草稿与 Safety Engine 引用，但不能把目录做成第二套药品事实源，也不能提前实现签方或单位换算。

## 决策

1. **编号冻结：** 共享 `0004`、`0005` 保持药品目录与库存状态快照。禁止改名、改号、改写或删除。
2. **不吸收诊断草稿表：** `diagnosis_draft` 与 CLIN-01 工作层病历草稿职责重叠；ACI-0121 不创建该表。若未来单独授权吸收，必须使用当时空闲编号，不得回填 0004。
3. **不吸收处方草稿表/API：** 处方草稿状态机与医生显式签方属于 ACI-0123。ACI-0121 不创建 `prescription_draft`，不预占 0005。
4. **下一空闲编号：** 交付基线已有 `0013_create_clinical_scribe_transcript.sql`。ACI-0121 使用 `0014_create_drug_dose_profile.sql` 新增空的、tenant/clinic 范围的临床剂量规格表，外键指向 `drug_catalog_item`。
5. **剂量模型：** 规格使用十进制数字字符串（`NUMERIC` 存储，禁止二进制浮点）。目录规格只允许已知临床单位，禁止 `UNKNOWN_UNIT`。缺失规格时省略 `doseProfile`，不得猜测。采购/库存/发药单位换算表属于 ACI-0125。
6. **读模型扩展：** `GET /v1/drugs` 与 `GET /v1/drugs/:drugId` 可附带只读 `doseProfile`。不新增写 API。ERPNext/Marley 仍是经营药品事实源；`LOCAL_MVP` 仍只是诊所目录读模型（ADR-006）。

## 备选方案与取舍

改写 0004/0005 以迁就 d2a2251 会违反共享迁移不可变规则，并破坏已合入的目录/库存切片。把诊断或处方草稿表直接编为 0014/0015 会把 ACI-0123/病历工作层范围并进本工单。因此采用「冻结旧号 + 新表承载剂量规格 + 文档预留未来吸收编号」的最小方案。

## 数据、权限、临床安全与运营影响

`drug_dose_profile` 以 `tenant_id`、`clinic_id` 隔离，并通过 `(tenant_id, clinic_id, drug_catalog_item_id)` 唯一约束从属于既有目录项。读取仍走 `DRUG_CATALOG_READ`；本切片不新增处方、签方、Safety Engine 或库存数量权限。剂量规格不是正式处方、不是可发药确认，也不参与临床安全规则执行。表初始为空，不迁移历史处方或 ERP 数据。

## 迁移、回滚与验证证据

- 前滚：`services/integration/migrations/0014_create_drug_dose_profile.sql` 创建空表。
- 回滚：在未被共享环境应用前 `DROP TABLE drug_dose_profile;`；一旦进入共享分支，只能追加修正迁移。
- 验证：剂量领域测试、Provider LEFT JOIN/缺失规格/不完整规格失败关闭、目录路由回归、0004/0005 文件名冻结回归；全量 typecheck/lint/test/build 与治理三检。本 ADR 不启动服务、不连接 ERP、不部署生产。
