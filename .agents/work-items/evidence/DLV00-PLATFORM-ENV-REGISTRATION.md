# DLV-00 第 10 项：平台联调环境初备登记

状态：REGISTERED / NOT_PROVISIONED（本项只登记搭建方式、负责人与就绪标准；环境实体在 CLIN-01 联调前搭建）

## 1. 登记内容

| 项                              | 登记                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medplum 合成数据联调环境        | 方式：docker compose（infra/docker/）本地起 Medplum + Postgres；种子数据用 AI 生成的合成 FHIR 资源（无真实 PHI）。负责人：项目所有者（AI 执行搭建与验证）。就绪标准：fresh 环境可创建 Patient/Encounter/Observation/AllergyIntolerance/MedicationRequest 并经 services/integration 适配器读写成功；contract 测试全绿。 |
| ERPNext/Marley 合成数据联调环境 | 方式：docker compose 本地起 ERPNext/Marley + MariaDB；合成 Item/Batch/价格/仓库种子数据。负责人：同上。就绪标准：可创建 stock entry/movement、批次与效期可见、金额 Decimal 语义正确；integration contract 测试全绿。                                                                                                   |
| 就绪时限                        | CLIN-01 ACI-0116（真实 Medplum 合成数据集成测试）开始前必须就绪；DISP-01 ACI-0128 前必须就绪。                                                                                                                                                                                                                         |

## 2. 门禁关联

- CLIN-01/RX-01/DISP-01 的 INTEGRATION-VERIFIED 门禁依赖本环境；不得等到对应工作包开始时才首次搭建或才发现无法访问真实平台。
- 环境搭建属实现类工作，须在 DLV-00 关闭后按子项流程领取执行（建议挂在 ACI-0116/ACI-0128 的前置准备中，或单列一个 2 日准备子项）。

## 3. 诚实标注

本登记不等于环境已搭建；NOT_PROVISIONED 状态保持到首次 fresh 搭建验证通过并留证。
