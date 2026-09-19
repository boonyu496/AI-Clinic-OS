# ADR-032：临床目录药品与 ERP 商品显式映射

- **状态：** `Accepted — ACI-0215 development/test implementation only; independent review deferred to unified review`
- **日期：** 2026-09-14
- **关联工作包：** 医生试用修复计划 R5（`docs/28-DOCTOR-PILOT-REMEDIATION-PLAN.md` DR-09）；运行时 ACI-0215
- **决策人：** 项目所有者、经营数据/权限治理责任人
- **决策依据：** 项目所有者 2026-09-14 指令继续 R5，独立复核放到最后统一复核。本 ADR 不构成 merge、push、部署或 `PRODUCTION-READY`。

## 背景与问题

医生试用中，临床目录编码（如安全规则包内的 `clinicalCode`）与 ERPNext 商品编码（如合成 `ACI0146-SYNTH-DRUG`）由医生在发药页手填对应。这会把跨系统身份对应做成临时文本，无法区分同名不同规格、跨诊所串用或已停用映射，也容易把临床编码误当成库存商品。

通用 `id_mapping` 表缺少规格、基础单位、发药单位、换算版本、ACTIVE/INACTIVE 状态和人工确认。诊所站点到 ERP 公司/仓库的 `clinic-erp-mapping` 也不是药品映射。二者都不得被本决策复用为药品-商品绑定。

## 决策

1. **独立映射表。** Integration 持有 tenant/clinic 范围内的 `clinical_drug_erp_item_mapping`。一行表示：本诊所某一临床目录药品 UUID ↔ 某一 ERP Item 编码，并快照规格、基础库存单位、发药单位、换算版本、状态和 mapping version。
2. **所有权。** ERPNext 仍是商品、单位、库存和价格事实源。临床目录 / FHIR Medication 只引用 ERP Item，不复制库存账。映射不是第二套药典，也不是库存余额。
3. **解析结果。** 按当前 tenant/clinic + `catalog_item_id` 解析：
   - `UNIQUE`：恰好一条 ACTIVE；
   - `NOT_MAPPED`：无行；
   - `INACTIVE`：仅有停用行；
   - `AMBIGUOUS`：多于一条 ACTIVE（唯一约束损坏时失败关闭）。
     其他诊所的行视为不存在，不得串用。
4. **禁止自动绑定。** 不得按中文名、拼音、商品名或字符串相似度猜测 ERP Item。启用 ACTIVE 必须 `humanConfirmedUniqueMapping: true`，并显式提交目录 UUID 与 ERP 编码。
5. **一对一。** 同一诊所同一时间：一个目录药品最多一条 ACTIVE；一个 ERP Item 最多一条 ACTIVE。确认新映射时停用同目录旧 ACTIVE 并递增 version。历史 INACTIVE 行不得硬删。
6. **权限。** `CLINICAL_DRUG_ERP_MAPPING_READ`：本诊所 `DOCTOR` / `NURSE` / `CLINIC_ADMIN`。`CLINICAL_DRUG_ERP_MAPPING_WRITE`：仅本诊所 `CLINIC_ADMIN`。平台管理员映射页后置，本切片不授平台写入口。写映射不授予签方或发药医师资格。
7. **发药绑定。** 库存发药核验必须使用当时 UNIQUE 映射的 ERP Item，并把 `mappingId` / `mappingVersion` 盖章到核验记录。客户端手填的不同编码 → `409`。无映射 / 歧义 / 停用不得查询 ERP 库存，也不得返回发药成功。病历、签方和不依赖库存的处置仍可用。
8. **审计失败关闭。** 确认与停用写 append-only 审计（目录 ID、ERP 编码、version、actor，无药名长文本、无 PHI、无密钥）。审计失败则事务回滚并 503。
9. **非范围。** 不实现 FEFO 批次自动填充（R6）。不按药名回填 ERP。不改已会签 `clinic.p0.core` v1 JSON。

## 备选方案与取舍

| 方案                     | 结论 | 原因                        |
| ------------------------ | ---- | --------------------------- |
| 继续让医生手填两套编码   | 拒绝 | DR-09；会把映射做成临时文本 |
| 复用通用 `id_mapping`    | 拒绝 | 缺规格/单位/状态/人工确认   |
| 按药名/拼音自动匹配      | 拒绝 | 同名不同规格会绑错库存商品  |
| 把 ERP 商品复制进 FHIR   | 拒绝 | 破坏 ERP 作为经营事实源     |
| 用 feature flag 跳过映射 | 拒绝 | 不得削弱库存发药失败关闭    |

## 数据归属、权限、审计与临床安全

- 临床事实仍在 Medplum。经营事实仍在 ERPNext。Knowledge Engine 仍不得成为第二患者库。
- 本决策不改变签方、患者匹配或 Safety Engine 规则包。
- 无映射时不得假装库存发药成功。
- 普通日志不得包含药名长文本、处方或患者对象。

## 运维成本、迁移与回退

- **迁移：** ACI-0215 新增 `0036_clinical_drug_erp_item_mapping.sql`。表从空开始，不回填、不按名称猜测。
- **回退：** 若必须撤回本候选，停用写入口并保持已盖章的历史核验只读；不得把手工编码重新当成默认成功路径而不经人类确认。
- **运营成本：** 诊所管理员需为目录内药品人工确认 ERP 编码。云合成路径在无 ACTIVE 映射时发药核验失败关闭是正确行为。

## 验证与未关闭项

- 运行时（ACI-0215 候选）：唯一映射只读展示；无映射/歧义/停用/跨诊所/编码不一致失败关闭；诊所管理员确认/停用；医生护士不能写；审计失败 503。
- 未关闭：平台管理员代配置页、真实 ERP 商品主数据导入、`PRODUCTION-READY`、统一独立复核。R6 FEFO 运行时候选见 ACI-0216，不在本 ADR 验收范围内。
