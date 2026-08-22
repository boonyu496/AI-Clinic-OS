# ADR-006：WP-MVP-01A 临时本地药品目录读模型

- **状态：** `Accepted — WP-MVP-01A implementation scope only`
- **日期：** 2026-08-21
- **关联工作包：** WP-MVP-01A Drug Catalog & Search Read Slice
- **决策依据：** 项目所有者对 WP-MVP-01A 的明确实施指令，以及 `WP-MVP-01-Drug-Management-Architecture-Decision.md`。

## 背景与问题

已冻结的数据所有权基线指定 ERPNext/Marley 为长期药品目录和运营库存事实源，但 WP-MVP-01A 明确延后 ERP。若为了医生查药而直接接入 ERP，会越过 MVP Product First 边界；若把本地表实现为自由编辑的库存或经营主账，则会产生未经治理的第二事实源。

## 决策

WP-MVP-01A 使用 `DrugCatalogReader` 端口和 `LocalDrugCatalogProvider` 实现一个受限、本地、只读的药品目录读模型。`drug_catalog_item` 仅保存诊所范围的药品识别与查询字段，所有记录的 `source_system` 固定为 `LOCAL_MVP`。Doctor Web 只通过 Integration 的只读 API 查询它，不能修改目录、数量或任何经营数据。

| 项目         | 本 ADR 的决定                                                     | 明确不做                                                             |
| ------------ | ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| 本地模型职责 | 供医生识别、搜索与查看药品目录状态/来源/更新时间。                | 不承担库存余额、库存流水、采购、价格、批次、效期、医保、处方或发药。 |
| 长期所有权   | ERPNext/Marley 的长期药品目录和运营事实源地位不变。               | 不把 `LOCAL_MVP` 标记为 ERP 同步数据，或用名称进行 ERP 映射。        |
| 技术替换     | Domain/API/UI 依赖 `DrugCatalogReader`，未来可增加 ERP Provider。 | 不在 WP-MVP-01A 配置 ERP 凭据、适配器、同步任务或后台作业。          |
| 可见性       | API 与 UI 返回来源和更新时间，空目录/失败显式展示。               | 不把目录信息解释为临床建议、处方或可发药确认。                       |

## 备选方案与取舍

直接将路由和 UI 耦合本地 SQL 表会减少一层抽象，但会使未来 Provider 切换扩大为跨层重写。直接 ERP Adapter 虽贴近长期事实源，却违反本工作包的 ERP Deferred 边界，并提前引入生产连接、凭据、同步和故障治理。因此采用端口加本地实现的最小方案。

## 数据、权限、临床安全与运营影响

本地表以 `tenant_id` 和 `clinic_id` 隔离；所有查询均由服务端可信 principal、集中 `DRUG_CATALOG_READ` 动作和目标范围授权后执行。`x-tenant-id` 与 `x-clinic-id` 只定义请求目标范围，不能建立身份或授权结论。读取响应和错误信封均携带 `correlationId`。

药品目录不读取或写入任何 Patient、Encounter、病历、MedicationRequest 或临床 AI 数据。它不返回库存可用量，也不参与处方、发药或临床安全判断。运营上的主要限制是本地目录可能陈旧；因此 UI 显示 `LOCAL_MVP` 来源与更新时间，且后续维护职责必须在独立管理员写侧工作包中治理。

## 迁移、回滚与验证证据

迁移 `services/integration/migrations/0004_create_drug_catalog_item.sql` 创建空的、诊所范围 read model；不迁移历史库存、采购、处方、批次、效期或 ERP 数据。迁移的回滚原则是在未被共享环境应用前删除该空表；一旦迁移进入共享环境，按仓库规则以新增修正迁移处理，不改写既有迁移。

本 ADR 不启动服务、不执行迁移、不连接 ERP 或生产身份系统。验证证据包括 `DrugCatalogReader` 单元测试、路由 API 测试、医生端前端测试、全仓库测试与类型检查、定向 ESLint、构建和定向 Prettier 检查；全仓库 ESLint 的既有工作区解析失败另见实施报告。
