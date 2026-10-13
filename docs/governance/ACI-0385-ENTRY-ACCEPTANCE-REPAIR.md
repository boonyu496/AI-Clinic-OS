# ACI-0385 发布入口自身限定签收识别返修

状态：IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION。W02/W24；codex@host实施，cursor@host待独立复核。GO_LIVE_WITHHELD。

## ACI-0384签收

所有者本轮直接授权“# ACI-0384 复核通过，请签收，并执行下一项”。AP-038401签收Cursor VR-038401所核源8653d0e3bb028aa212f83115f0bdc0c6eb81b737，parent/review_base fbfac69a6958341d5eedc40960bec70bc3b54a73，tree bd7e7b8625f35e9cbb3eb28b53423e135216ec9e；36路径Git blob与pin逐raw相等。04ef81f19889a4ff9553e8cfaa0653478860d7b2仅为证据后置，不是被签收源。原报告/结论按字节复制；原FAIL保留；freeze tag只指向原源，不移动旧版本。

AP范围为FORMAL_RELEASE_ENTRY_PRECONDITION_ONLY，不裁决ACI0305、不授权Release/selector/合并/部署/临床启用。384原候选源码不改；新返修只在385后继工作树。

## 问题与最小返修

真实AP038401加入后，旧入口因report.results.every(PASS)误拒绝独立PASS报告中保留的一项历史Release FAIL。原错误回执见before-real-acceptance-rejection.txt。该历史FAIL本身真实且范围外，不能删、改成PASS或作为发布授权。

后继绑定固定8653/source parent/tree、原VR038401完整canonical hash及owner受限scope和全false权限；仅识别原历史FAIL并与AP.scoped_out_results逐项一致。任意新增FAIL、改变原FAIL、不同报告/候选、扩权、主体不独立均拒绝。原AP/VR/tag/FAIL不重写，旧guard与workflow命令不改。

真实签收还绑定freeze/原tag/候选pin/raw AP、原entry Git blob、独立报告和每项原evidence字节。入口contract识别本项签收后移除自身签收缺项；preflight仍exit1，release_authorized=false，保留历史主体争议、所有者校正缺失及活动selector未接线三项阻断。385自身待独立接受，384的AP不能替代385验收。

## 相称验证

原15断言保留；其中4个未来合成声明负例改为真实AP/VR的内存变异，另补13例，包括真实受限签收、额外安全FAIL/原FAIL改写、扩权、候选篡改、缺少AP和raw hash错误。缺少AP等隔离测试使用原件复制到临时目录；真实路径保护不放宽，Git仅只读show/rev-parse。早期3个隔离fixture因链接PATH_ESCAPE/材料不齐失败已定位返修，完整重跑结果以checks/raw日志为准，没有删skip测试。

没有业务/API/迁移/依赖/临床数据或跨系统写入变更；治理采用GLOBAL/GLOBAL与三主体分离；没有PHI、provider或患者操作。没有新的remote CI、全库verify、PG/FHIR/ERP/E2E、发布或部署：本项仅入口签收识别，原医疗/临床安全/医师确认/审计边界不变。线上用药状态沿用384只读证据，本项没有改变网站。

## 后续明确动作

非实施者按candidate.json复核385完整增量与28例/原需求合同、原签收raw/source/tag和剩余阻断；PASS后owner签收385。ACI0305仍需原责任方copilot@host或另一非实施者依据原WorkItem/执行记录/候选补新的责任核证，再由所有者具体校正。384/385签收都不能代替该签名。若没有新责任证据，不再重复准备/重跑旧CI或开同类文档任务；控制链/活动selector的软件兼容后继只能在其实际前置满足时推进，actual Release独立核验。
