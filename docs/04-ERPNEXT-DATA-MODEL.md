# P0 ERPNext / Marley 数据模型

状态：`DRAFT v0.1`。DocType 名称和自定义字段必须在选定 ERPNext/Marley 版本上验证后创建 migration/fixture。

## 主数据与单据

| 业务      | ERPNext/Marley 候选对象          | 规则                                       |
| --------- | -------------------------------- | ------------------------------------------ |
| 药品/耗材 | Item + Healthcare 扩展           | 有业务历史后只能停用                       |
| 库位      | 叶级 Warehouse                   | 余额唯一事实来源；UI 显示友好柜/层/位编码  |
| 批号/效期 | Batch                            | FEFO 推荐；过期批次禁止正常发药            |
| 库存变化  | Stock Entry / Stock Ledger Entry | 禁止直接修改余额                           |
| 供应商    | Supplier                         | 资质与附件按机构政策保存                   |
| 采购      | Purchase Order/Receipt/Invoice   | 到货逐批记录批号、效期、数量、价格和供货方 |
| 收费      | Item + Sales Invoice             | Doctor Web 提供简洁视图，不暴露会计后台    |
| 收款/退款 | Payment Entry / Credit 流程      | 支持部分支付、待收和冲销                   |
| 支出      | 独立业务视图映射财务单据         | 草稿可改；过账后只能冲销/更正              |

## 库存不变量

- 基础库存单位统一保存，数量使用 Decimal，禁止浮点换算；
- `Available = On Hand` 是 SOLO 默认；Reservation 后续按并发需要启用；
- 同药不同批次、不同库位分别记账；
- 正式发药时才扣库存，医生确认处方只产生待调剂需求；
- 负库存默认拦截；
- 每次变更保存单据、原因、操作人、变更前后数量与 correlation ID。

## Patient 镜像

ERP 侧仅保存完成结算所需的最小 Customer/Patient 镜像和 Medplum Patient ID。临床病史、过敏、主诉和诊断正文不复制到 ERP。
