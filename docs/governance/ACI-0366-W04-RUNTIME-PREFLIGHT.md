# ACI-0366 W04签收后的运行接线准备

执行者codex@host；DRAFT / AWAITING_VALIDATION；V1 W04 / CLIN-01 / G1-02-D / B1。基线ee2b502905e63653e98b36e42c1f765b3d198922。AP-036501只接受来源预览软件，完整W04 PARTIAL，GO_LIVE_WITHHELD。

## 已核实资料

完整2022原件35867行、46候选路径、VR-036501的14份raw引用与自哈希已核验。原件和全量预览保持Git外；2021/2022 DRAFT pin、正式6码目录和原Condition回读/切人合同不改。确认人由所有者提名，身份采用本地受控引用；提名不写成资格验证或exact目录医师会签。

既有NMPA36种OTC范本和GitHub101份身份/参考资料确实已经取得，详见source-evidence-inventory.json及0355回执，不要求重下。GitHub固定commit许可证是CC-BY-SA-4.0，sources.json中的预期MIT是已识别旧值。药典既有决策记录是采集意向/第一方规则范围；本次未见针对这份2022目录的使用/再分发审核或医师exact签名。资料复用需保持各自适用范围。

## 已有代码与最小后继

历史8a5333bc有版本仓储、事务审计、平台导入/激活/撤销和文字检索。七项实际差异与九文件blob固定见runtime-contract-delta.json：租户/诊所scope、来源使用和医师审核、当前同名领域合同冲突、来源行/版本保真、加法迁移、审计/未知提交、检索与正式确认接线。不能整枝恢复或覆盖0045/0046历史迁移、当前领域文件/临床路由。

下一实施切片先建立scoped STAGED版本管理与审核回执，复用事务/ranking/维护职责，使用已接受pin解析；无审核不可激活，不把旧global ACTIVE抬级。正式后继须同时让诊断检索和医师显式Condition确认绑定同一approved scoped release。AI候选/推荐/W06不得夹带进入本切片。资料依据待核时仍可准备失败关闭的软件合同，但正式目录导入/启用必须等待适用资料。

## 固定复验标准

跨tenant/clinic拒绝；行政维护权限不代医师资格；缺失/过期/错hash/自填使用依据拒绝；原件大小写/空格/组合码/行号保真；审计失败事务回滚；重试用原operation key；并发激活/撤销及unknown提交回读；原2021和6码/Condition精确回读/切患者回归。真实私有PG验证持久化/事务；真实FHIR、浏览器刷新/重登/切人/恢复另需证据，mock不替代。

本工单只完成来源证据复用和合同差异准备，未实现上述运行代码；未导数据库、激活、运行Provider/临床动作、merge/push/deploy。所有临床事实归Medplum，Integration只维护知识来源/工作层，ERP经营事实不受影响。无API/schema/migration/dependency变更。
