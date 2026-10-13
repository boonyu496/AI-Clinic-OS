## codex@host | 2026-10-13T21:35:12.092131+08:00 ACI0392签收 / ACI0393包装来源与动态拆零设计

AP039201按owner接受Cursor VR039201原eeebff23567ab331fcd5723a4544459715438506 / parent964eaafbf1a3a87c3b2f40400715fd8f9dcc0198 / review_base2ad89c6088b9f2cd27a71f4c6da75fa6e9f2a0ee / tree5d309d55cbb85f4802a7a8964d4c346632be69bb，完整36逐Git/raw/private核对。仅单位与既有合同观察，原FAIL/旧AP/VR/hash/tag/accepted业务/selector不改。

owner明确拆零按每张处方，不是固定药品名单，包装数据在进货单；原问法与注册draft保留后已校正，无需医生列哪些药拆。原31spec/采购单位提10明确17上下文4缺外层；owner只就4项确认每盒1瓶/支后，最终31包装候选均有依据但未正式确认。16create15mapping原技术草稿/原4字段问题1非药品/原身份source均保留；不要求医生编码，不填临床unit/version或人工唯一确认。新增通用离线提取工具18test与实际31回比、剂量/内容计数/容器容量/采购支与外盒数区分，旧材料390/391/392hash不变。真实已有库存中3个候选比例循环小数，精确分数不四舍五入、0ERP写入。

393设计分离Medplum医生确认用量、各signedline实际发药数量、ERP包装与库存单位；分次小包只是逐药打包/标签安排不替原处方、不自动决定配方；mL用量与支领用/余液/报损不可自动等同。最小后继优先评估精确基础库存单位，旧15Item不得改stock_uom/余额，需治理迁移/对账/回滚或经批准精确过账合同；新16仍正式产品/权限/审计门禁。本项是来源提取与DRAFT设计，不是实际动态拆零系统已实现。

私人最终材料见C:/Temp/ACI-0393-private-review.md，原页复用31行新增候选列；原初27/4缺口私人版和注册draft不删。内置browser file URL被安全策略拒绝，不绕过；static来源/行核查不当视觉/交互验收。0apps/services/API/迁移/依赖/CI/selector变更，无临床suite/PG/FHIR/ERP写侧/E2E/Provider/fullverify/remoteCI/build/push/merge/deploy。Medplum临床ERP经营Knowledge知识、tenant权限审计/医师确认边界不变。新393独立复核/owner、说明书/用途/纳入/W04/45旧记录/真实发布保持，GO_LIVE_WITHHELD；karpathy-guidelines。
