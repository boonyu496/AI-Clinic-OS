# ACI-0378 格式后继与完整接受范围前置

状态：AWAITING_VALIDATION；格式后继已实施，范围查缺为BLOCKED，未注册或激活新scope。W02/W24；Parent/review_base `11ffb5f24daf2c90f469166429eccc6a1e23a495`。原0373与AP037301/VR037301冻结。

## 本次结果

PR14实际Governance run38227795000因五继承文档格式失败；新后继只删除这五文档的多余空行，不改文本/合同语义。0375在另一祖先分支，不能把其修复或CI直接移作本候选证据。

固定source共937业务路径（旧876，增加61），163控制路径字节保持；114路径相对旧scope改变。纳入44份已接受记录和53项必交义务，包含AP037301的20业务路径见证；64个改变路径具有exact接受pin见证，50个路径仍NEEDS_EVIDENCE。这个计数是本项严格证据模型结果，不能推定50个功能未开发或此前审核无效，更不能宣称范围已通过。

完整原件保管163份，其中162来自Git固定blob，1来自既有host原件；原hash/出处逐份在inventory中。旧35记录继承原0353基线，其原件链保持；新9记录逐项核AP/self、独立VR/raw、source/tree、freeze与pin。AP037301实际没有历史tag，不制造tag或伪造owner_acceptance_ref。0372准备和ADR049仍DRAFT，不新增接受记录。

## 精确阻断与修复步骤

1. 50路径缺当前字节与接受pin的完整见证，明细含旧/新SHA256见`inventory.json`的`unaccepted_current_paths`。涉及0357/0359/0361录音、二维码、笔记及0369正式目录继承。最小处理：先找对应非实施者累积review_base→candidate的raw范围/pin/AP；确实未覆盖的路径交非实施者按固定exact累积补审并由owner决定受控接受后继。不能借后续局测或仅树祖先认定全路径已接受，也不能回写原AP/VR扩大范围。
2. 旧AP0305是source祖先，但未在0353顶层record清单单独列出；需沿0315/0316前驱映射证明其必交功能继承或明确补映射。这是历史基线归属查缺，不判定原接受被撤销。
3. VR036202保留初夹具FAIL与修正PASS，AP036201也明确保留；旧聚合器会拒绝。需非实施者给raw绑定的失败处置/后继适用证据，不删原FAIL、不把实施者说明当独立结论。
4. 原Release guard仍拒绝SCOPE_UNKNOWN_BEHAVIOR_PATH。本项不改selector/registry/guard；完整证据清单经适用独立复核/owner决定后才生成新的注册表，注册表自身接受后再受控激活。
5. CI原件要求ACI0365_TEST_WORKBOOK_PATH与固定原hash，七套件不接受缺件/fake；PG套件须真实隔离PostgreSQL。现有GitHub托管runner没有合法受控工作簿保管与PG配置证据。本项不上传全文、开公开artifact或跳测试。由资料/运行责任人确认允许用途与隔离注入路径，再按既有loader/schema实跑；不写诊所库。

## 证据与复现

`.agents/work-items/evidence/ACI-0378/inventory.json`绑定source/tree及generator SHA256；`reconcile_inventory.py`仅离线读取Git/原件并输出盘点诊断，从不注册或激活。`custody/`用原raw SHA256命名，读回须按inventory的original_uri/hash/出处核对；host原件仅是保管证据，未提升独立性。

格式、治理、工单/交接、schema/self/raw、需求覆盖、敏感与负例的实际结果见同目录checks.json。未跑业务/PG/FHIR/browser/全verify/build：无业务变更且原件/运行前置未齐；原465项不重复冒充独立复验。真实远端CI以新候选run为准，旧FAIL保留。

Medplum/FHIR临床、ERPNext经营、Integration工作层归属不变；没有API、SQL、迁移、权限、审计、临床安全或运行配置变化。GO_LIVE_WITHHELD / STOP_NO_WRITE。0376九refs与新CI仍由Muse增量复核，不重推tags；0377治理审核待。Issue10/12撤回保持。
