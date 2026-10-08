# codex@host | ACI-0318 / W05 否认过敏误判

状态：IMPLEMENTED / 待 exact 候选独立复核；非临床/生产验收。

## 固定范围与红绿证据

前置为已签收 W01/AP-031501，独立基线为 `75c4ecd327599a341beedc6abc680de73d3423ad`。W03 sibling `94db7a0986b83654c1fba0fb53736980ad18a292` 尚待复核，既不被本候选包含，也不是 W05 的前置。两项不合成实施者自验收候选。

旧 `safety-fact-snapshot.ts` 只要看到“过敏/allergy/allergic”就令医生确认NKA与文本冲突，因而“否认药物过敏史”也被阻断；英文复数allergies又被漏检。新增参数化领域与实际evaluate route测试，在原基线出现12项真实行为失败（initial测试曾有2项表格参数错误，修正后重新取得baseline-red.txt；该初始输出仍保留）。

## 最小后继行为

仅修改一个领域模块、其测试与现有处方路由测试。先按标点/换行切分子句，对含过敏词的每个完整子句匹配有限的明确否认语法；不能用否认子串覆盖整句。支持“否认/无/没有（食物及药物）过敏史”“过敏史：否认/无”和完整英文generic denial；新增allergies复数检测。其他表达、限定词、历史肯定、双重否定、疑似或混合矛盾一律保持无法消歧的冲突。它不是医疗NLP，未列入语法的表达继续保守拒绝，不猜药物/症状或建立临床事实。

- 医生已确认结构化NKA + 全部过敏子句明确否认：不额外制造CONFLICT，原NKA事实与sourceRefs保留。
- 空史/未确认NKA + 否认文本：仍NOT_ESTABLISHED；自由文本不能成为无过敏事实。
- 肯定/疑似/不详/不能否认/并非没有/历史肯定/混合肯定：保留CONFLICT与NOT_ESTABLISHED安全上下文。
- 原结构化活动过敏、NKA与活动过敏并存、完整安全覆盖/弃答、note hash过期签方防护保持。否认不删除活动过敏，评估不签方或创建MedicationRequest。

没有FHIR/ERP写接口、API或迁移变化，不修改已会签规则包/version/hash，不增加LLM或依赖，不改变医生确认、租户/患者范围、审计或正式处方守卫。安全事实仍来自服务端授权FHIR回读；文本用于保守冲突检测，不是第二临床事实源。

## 验证与交接

实际domain/evaluate路线、固定 `clinical-safety-regression.suite.test.ts` 与接受项包含套件在132项中通过；prescription-safety固定包50项通过。全量Integration、typecheck、切片lint/format及治理回执见 `.agents/work-items/evidence/ACI-0318-implementation-tests.json`。运行边界均为本地测试/模拟FHIR，不是实际患者、真实Medplum E2E或生产验收。

新HIGH行为需其他AI按本工单和原W05卡独立复核，再由所有者签收。W01/W02接受原件及freeze tag保持；W02发布门禁仍拒绝未获批的接受业务变化，不为本候选加豁免。W04可信目录、W06原操作恢复等保留各自前置，不在本批扩入。


## 历史W01源码证据保管修正

初始W05提交e971e29d后，总账复验正确发现旧W01 receipt引用当前prescriptions.test.ts产生hash不匹配；原失败保留。未改W00 checker/schema、W01原WorkItem/TaskRequest/AgentOutput/VR/AP或原receipt。只把重叠的1份源码从实际接受候选724535d4原字节归档，新增W01历史receipt保管包装并绑定原receipt hash和accepted SHA；其余artifact逐一核Git原件并保持原引用。当前总账使用新保管记录，W01仍指原AP/VR/Candidate，W05独立状态仍TESTED待验。包装的PASS只陈述历史自测事实，不是当前W05通过或后继授权。W03未混入；W02字节门禁仍拒绝未接受W05。
