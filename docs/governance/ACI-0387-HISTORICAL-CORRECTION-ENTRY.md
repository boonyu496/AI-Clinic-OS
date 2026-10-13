# ACI-0387 原0305另纸校正与实际入口接线

状态：IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION，W02/W24。codex@host实施；新接线待cursor@host独立复核。GO_LIVE_WITHHELD。

## ACI0386签收及具体owner校正

AP038601按本轮直接要求接受Cursor VR038601所核source b5131cd386eca0730c872c4f009caa9b84bc92d9 / parent-review_base69498838ce242741110779161b48ed84f40ce255 / tree8a9a07096a75022711d4067e4330cfb345c9f7fd。48原source路径、原报告及两个结论原件/hash绑定正确。范围仅V1复用/闭环观察，不签收45条旧记录或actualRelease，原FAIL保留。

Cursor另纸reconciliation已CONFIRMED原0305两层记录主体，不再需要新责任材料。按它“ACI-0386的接受不能代替这张校正”的明确要求，本轮先完成owner-correction-review.md和不可变未签草案，再单独向所有者提交精确确认。所有者答复“同意另纸校正”。随后新增AP-030501-CORRECTION-ACI0387及owner-correction-authorization.json，绑定完整校正事实hash、该答复、UTC时间和独立reconciliation原件；原草案false/null保持。项目批准凭据由记录员按真实human答复记录，不冒充实际生产部署所需的运维密钥/签名或发布批准。

确认仅为：累计24路径的记录主体维持antigravity@host；R4单文档返修主体维持codex@host；补充原AP/VR正确canonical摘要。原AP030501、VR030503 FAIL及NOT_RUN、VR030504和旧哈希保持原字节。原单一主体字段不改；以附加记录解释两层，不选某一方作原SHA唯一主体。没有临床新接受，也没有把原宿主集成升级成独立已验。

## 最小软件后继

新增historical-acceptance-correction.mjs：严格字段/已确认层次/原SHA与24/1doc frame、独立VR038601 canonical与raw、两份reconciliation、原AP/VR raw与补充canonical逐项核对。owner凭据须专用路径/项目所有者/正确决定、明确时区时间、fact-hash和raw引用一致；同一hash形状、文件存在、其他AP或recording clerk身份不足以替代批准。未知skip字段、扩scope、换角色/候选/原件、临床/发布扩权、删除原FAIL、把NOT_RUN换PASS均拒绝。

formal-release-entry.mjs实际调用该校验，消费新append receipt。原冻结entry/registry中DISPUTED是原观察事实，bytes不改；新返回项historical_correction解释后继校正，不原地改快照。原接受AP038401链、registry/tree/tag/pin/custody及原所有断言均保留。immutable-release.yml仅追加新receipt合同测试，保留原formalentry test/preflight、POSIX custody、successor及release-gate命令。

签前实际preflight保留历史主体/owner两项和selector共3阻断。签后实际contract识别OWNER_CORRECTED_TWO_RECORDED_SCOPES，preflight exit1保留：

- HISTORICAL_CORRECTION_ENTRY_SUCCESSOR_ACCEPTANCE_REQUIRED
- FORMAL_REGISTRY_NOT_IN_CONTROLLED_ACTIVE_SELECTOR

本版本仍release_authorized=false，无激活路径。新387代码自身还未经独立接受；之后受控控制链/活动selector兼容后继须使用新的接受版本与原件，不能把owner校正当代码验收/整体Release通过。旧guard仍SCOPE_UNKNOWN_BEHAVIOR_PATH，临床、45旧记录和V1真实退出不关闭。

## 验证与实际边界

17新增校正合同+28原入口+25原需求共70测试，签前与签后实际阶段均70PASS/0FAIL/0SKIP；时区检查变更后17受影响项补验，签后再完整70重跑。签前raw回执另名unsigned-*保留。真实已确认原件与实际owner签后链被检查；合成owner声明仅用于内存/隔离临时root的绑定和拒绝契约，不成为repo审批、不表示真实批准。临时root只做原件复制/Git只读diff，不放宽path-escape；有真正owner receipt才消费。

原386签收48blob/hash/self/schema、当前actualowner校正与两阶段入口probe、比例negative、严格envelope/schema/self/raw/治理/交接/敏感/窄ESLint/格式/范围检查见checks/verification。新workspace长名字首次触发Windows filename too long，工具已清理失败目录；用短名aci0387干净重建，没有覆盖共享树或旧候选。

只有治理代码/receipt/doc/CI新合同测试变化。无业务/API/数据库迁移/依赖/旧guard/活动selector/registry改动，无患者Provider/云端操作。Medplum临床、ERP经营、Knowledge知识，GLOBAL/GLOBAL治理，租户权限、审计、医师确认边界保持。未跑临床安全suite/旧业务套件/PGFHIRERP/设备/Provider/E2E/新远端CI/fullverify/build，因业务未改且本项不能满足那些实际前置；没有push/merge/deploy。共享脏树原17账本问题保持，不可用来构建。

## 下一步

Cursor绑定candidate.json原source完整核新387代码、已授权的附加校正、raw/fact/date/actor/旧FAIL拒绝条件与真实CI接线；PASS交owner接受387软件，不能将本轮0305校正当387终验。随后沿既有formal registry/控制链/selector合同做受控兼容和实际Release核验，保留所有已接受必交功能。不重做0305责任材料/整V1总表/937路径准备/旧CI；旧45记录按386清单逐项找真实AP/VR/等价后继，W04/W12真实门禁及W06原operationKey恢复仍依其原计划。
