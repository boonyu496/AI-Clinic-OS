# ACI-0382 独立增量复核请求（供所有者转交，未自动发送）

请以非 codex@host 的身份复核 ACI-0382。唯一入口：本项 `candidate.json` 中完整 candidate/parent/review_base/tree 与 raw 路径清单；干净目录 `C:/Users/陈雨/.codex/worktrees/aci0382-scope-evidence/Clinic Management System`。不要用共享混合脏树代替候选。

范围仅 W02/W24 的50路径接受证据、AP030501校正材料、完整注册表准备与新增离线检查器。0373软件、0376九refs、0377/78治理、0379软件、0381CI返修原签收保持，不重做原业务测试或把本复核解释为Release/临床接受。

1. 核50 supplemental witnesses：34对应ad377a6c/VR036202/AP036201，16对应3879847c/VR037001/AP037001。逐项核currentblob、原候选tree、AP/VR/raw/freeze/pin；当前字节在已PASS树内不自动授权扩范围。独立报告须明确是否接受本追加见证及其边界。
2. 核937业务路径、44原记录/5追加接受或行动记录、60必交项，不能漏既有接受功能；App.test.tsx绑定AP037901，0381平行分支只记证据不能伪造当前源码合并。184原件HASH保管及HOST等级不抬级。
3. 原VR036202的初FAIL和修正PASS都保留，核VR037801与两个raw probe证据的适用处置；不要删除失败制造全绿报告。
4. 专项核ACI0305：原AP及VR都有占位自hash，AP/VR实施主体记载不一致；原候选工单真实主体及独立报告需核证。AP引用的VR原raw在host保管，Git副本仅换行不同。请产追加独立reconciliation，给出CONFIRMED/DISPUTED/NEEDS_EVIDENCE，不重签或改写旧AP/VR。校正owner签名尚未作出，不能由Codex准备草案视为签收。
5. 重跑 `python .agents/scripts/scope-evidence-package.py` 和 `python .agents/scripts/scope-evidence-package.test.py`；加 `--require-authorized`应拒绝。复核新增checker逐文件，核实际Git/原件及负例，不把同实现模型自证当独立验收。原 `node .agents/scripts/accepted-scope-successor-check.mjs`仍应FAIL SCOPE_UNKNOWN_BEHAVIOR_PATH。
6. 确认旧业务/API/迁移/依赖/guard/selector/registry及旧AP/VR/tag无变化；本表不是可激活v2registry。缺原接受源、新合同后继、自身独立AP、owner校正时fail closed。通过后交所有者适用范围接受；正式registry生成/自身复核/签收/激活与actualRelease另行按链推进。

输出正式ValidationReport及原始证据、完整候选绑定、明确覆盖范围/未验证项。若ACI0305只欠独立证据，可对本准备切片给有界结论并把历史激活阻断明确保持，不能借本PASS解除它。GO_LIVE_WITHHELD；禁止合并/部署/clinical activation。不自动发送给其他AI。
