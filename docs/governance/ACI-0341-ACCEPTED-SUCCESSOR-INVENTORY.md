# ACI-0341 已批准CI后继完整接受盘点

状态：DRAFT / INVENTORY_CANDIDATE / AWAITING_VALIDATION。2026-10-09；实施者 codex@host。映射“AI Clinic OS 后续完善最终实施方案 V1”W02/W24、REL-01/REL-03、B0。此批禁止业务生产部署。

## 已签收前驱

直接所有者指令授权AP-034001，接受原ACI-0340 `c37fdf8a78093b121a34709ef151243783037fa7`，独立VR-034001/antigravity@host PASS。核对累积review_base d64da298a7d430b266d2baa716e99b7ca610639b、直接Parent a097f0c38a7a12526dee672370b52998f9e9e11b、tree 1c173006ca19e37eb1b2555df77be3e9065e21cd和86路径/raw/self；新freeze标签保留原指向。签收范围为集中本地CI返修、原断言和知识provenance守卫、历史原件保管。2328工作区测试通过、77真实DB测试未执行、161合同与clean本地build属于原0340证据。本轮没有重复应用代码测试、typecheck或构建，没有业务/控制变化需要重新构建。

## 本轮可复核交付

`.agents/work-items/evidence/ACI-0341-inclusion-result.json`绑定原source SHA/tree，盘点23个真实接受版本，保留旧registry的20项及控制激活后的23项必交义务，扩展至30项；0314/0315基线义务沿原分母保留，未签收0331与无AP的0320/0322/0323不伪造接受。全部原873业务路径仍在，新增2条至875；控制160至163。相对旧registry的7条业务变化、相对已接受0333控制源的5条控制变化逐一绑定已批准339/340 pin、原授权WorkItem及字节，不按“当前文件看起来一致”推断接受。

每个接受版本保留原AP/独立VR/freeze/tag/pin，23份被复核候选中的原WorkItem逐字节保管；接受后的工作流状态修改不冒充原审核范围。原件图可达154条引用，引用中的raw-byte SHA256不改。另保留一份早期W00 ledger原Git字节的base64补充保管胶囊，明确不替换现ledger，也不构成新授权。历史来源原件通过当前已提交保管路径或接受Git blob证明。原件图仅覆盖scope合同所要求的接受/验证/冻结/pin、WorkItem原字节和授权；没有宣称所有历史Output/Task的任意递归引用都已修复。早期独立分支按已接受业务字节包含关系验证，祖先关系分别记录，不假称Git合并祖先。

重放命令：`python .agents/work-items/evidence/ACI-0341-tests/check-inventory.py --negative`。真实Git源/树/875/163、AP/VR主体分离与selfhash、冻结tag、原WorkItem、变化pin/授权和旧义务保留均实测；缺路径/改字节/漏义务/漏接受/错候选/越权激活必须拒绝。原件和证据变更不直接授予执行权。

## 门禁结果与未激活原因

当前原selector/registry及所有业务/控制/schema字节保持原样。真实`node .agents/scripts/check-release-gate.mjs`继续exit1：`RELEASE_GATE=FAIL SCOPE_UNKNOWN_BEHAVIOR_PATH`；新业务路径尚未进入active scope。Linux/root/Node24.20.0本地161合同通过、0失败/0跳过，AP/VR/签名/工件fixtures仍为显式合成合同。最初误在Windows调用含POSIX/root专用的整套合同，该调用取消；改用该套测试要求的Linux环境，未跳过或改弱断言。

既有accepted-scope-successor.mjs在`SCOPE_INVENTORY_NOT_ACCEPTED`处要求inventory来自其source AP所接受的exact候选。原0340的准备plan没有accepted_successors字段，且未纳入新接受凭单；不能改旧已接受inventory、回填hash或用AP-034001批准本次新盘点。下一步是在本inventory获得独立复核与所有者接受后，按原合同创建新的完整registry及原件保管根，保留30项加新受控工单义务，验证875/163和拒绝路径；再依其精确接受凭单受控激活。不得直接把旧selector2的registry_ref改成未经接受的新清单。

本轮级别为IMPLEMENTED / LOCAL_INVENTORY_TESTED，待非实施者精确复核；不是scope激活、正式构建源接受、remote CI绿灯、真实临床E2E或生产验收。正式新source CI/保护、真实许可/原件/临床纳入、配置知识规则/签名/批次/生产DB恢复/值守及API/浏览器/FHIR/ERP/审计运行门禁仍开放；W04/W12 PARTIAL、W06/W13/W16不越依赖、GO_LIVE_WITHHELD。

## 影响、回滚与下一步

仅治理盘点、签收状态与证据交接；业务/控制/schema/API/迁移/依赖、Medplum临床事实/ERP运营事实/知识所有权、医师确认/tenant/权限/审计均不变。没有Patient/provider/生产DB/SSH/远端修改/CI触发/push/merge/部署或Clinic服务操作。共享工作树的HEAD/index/业务/控制和旧tag保全结果见final-check；共享既有ledger历史引用缺口单列，不能把它改称真实发布证据。

盘点不改变运行状态，回滚只暂停后继scope领取，保留新旧记录和原冻结版本，不回退DB、不移动tag、不删除原件。下一不同AI按exact candidate pin及review_base `c37fdf8a78093b121a34709ef151243783037fa7`复核AP-034001、23接受图/30义务/875/163和7+5变化来源/授权、原件可达性、拒绝重放、原selector不变与相称回归；PASS交所有者。实施者不对本ACI-0341做最终验收。
