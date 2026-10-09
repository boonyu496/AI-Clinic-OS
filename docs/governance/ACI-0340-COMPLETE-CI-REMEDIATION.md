# ACI-0340 集中剩余CI返修与完整本地验证

状态：DRAFT / IMPLEMENTED_AND_LOCALLY_TESTED / AWAITING_VALIDATION。codex@host，2026-10-09；W02/W24 REL-01/REL-03。用户要求“已复核，请签收，请继续执行修复，你能不能一次多干一点，免得一会要复核的。很麻烦”。已核0339/d64da298/VR-033901的48累积路径/Parent/tree/raw/self并签收AP-033901/freeze。将剩余版式、实际发现的lint/test因果返修、完整本地验证和后继纳入准备集中一个工单，最后一次独立复核；不在中间要求重复审批。

## 完成的修复

1. Prettier3.9.6一次修复20遗留文件。JSON深比较、MD AST（包括内嵌JSON结构）、TSX编译后语义AST/comment一致，幂等；全库format从20警告到0。目标原件和每个前后raw hash见format-result.json。README/路线/需求总账在此后追加本批次治理记录，分别计为已授权metadata变更，不能把其最终字节仍称为仅版式。
2. 全库ESLint原样扫描发现129错误，全部在38份不可变历史复核evidence；活动源码无错。新source-lint保留eslint .、原rules/ignore和全部扫描，核38份原字节与AP-033901接受source Git blob相同、完整诊断指纹相同；历史错误继续报告。活动源码/新证据的任何error/warning、原字节或指纹漂移、漏扫/重复报告/伪造活动源码基线都失败关闭。不是修改原件或掩盖原始ESLint exit1；本地SOURCE_LINT=PASS同时明确historical_diagnostics=129。11正反例通过并接入verify；脚本/package.json是新控制后继，需本批次复核/所有者决定。
3. 全量测试发现16失败（两份旧fixture），非法在ACTIVE/APPROVED批次导入说明书，及仅按OFFICIAL标签取说明书与已接受knowledge-provenance合同冲突。测试fixture改为STAGED/DRAFT导入、真实repository review/audit、独立审核与发布，明确仅UNIT TEST ONLY，不冒充实际说明书/许可。来源元数据使用受控虚构.example.test，不是有效真实licensePack。
4. 西药loader复用现有canUseDrugInstructionSource、有效来源/独立release-review、instruction独立review、明确产品映射及tenant/clinic/release约束；合法INTERNAL/licensed结构说明书按既有合同读取，旧OFFICIAL标签/identity-only资料、缺证明、自审、产品错配、跨作用域数据拒绝。不是新临床政策，也不修改医师确认/Safety门禁。新增12正反例；原两测试246个expect表达式/44个用例标签AST全部保留，未删/跳/改期望，见assertions-preserved.json。只有testing fixture及对应测试引用该helper，生产入口不引用。

## 本地验证

全库format、SOURCE_LINT、typecheck通过；工作区2328测试通过（integration1907、doctor-web367、prescription-safety50、design-tokens4）。77项既有DB/外部边界测试因环境未配置跳过，不能称真实PostgreSQL/FHIR/ERP/Provider/E2E验收。原150治理合同加11 source-lint合同=161 PASS/0skip；专项3文件57通过，包含新增12 loader来源拒绝用例。固定安全规则包测试50通过，相关集成安全回归随工作区suite执行。

prod dependency audit high/critical=0、moderate=4，未升级依赖，moderate不是已修复或完整依赖安全证明。Node22.14/pnpm11.16/Vitest4.1.10/Prettier3.9.6。干净exact源码checkpoint3411befa446758d5f7b95c08d266c71c3e569d43本地pnpm build通过；先精确保管1061份原隔离dist文件，备份路径/哈希见prior-local-dist-preserved.json。本地新dist不是发布包，没有覆盖线上工件。最终完整verify回执另封存，实际source SHA/tree及全部退出码见final-full-verify.json；build仍只是本地验证，不是正式发布授权。

## 后继接受与保留的门禁

successor-inclusion-plan.json准备了旧scope全部873路径到当前875路径的raw映射、现有mandatory集合/控制接受凭单、已签收0339后继与当前待接受变更，不遗漏旧功能；新source-lint与package、测试fixture/loader变更尚须本批次独立复核/所有者接受。旧selector/registry保持不动，未制造AP-034001、未自签。

现有release-gate实际FAIL SCOPE_UNKNOWN_BEHAVIOR_PATH，因新增业务路径/字节未纳入原接受scope；这是应保持的发布阻断，不通过改旧hash/忽略路径/假AP放行。后续按批准的整个最终候选做受控scope后继纳入及来源门禁验证，可使用本批次完整映射与签收原件。真实newSHA remote CI/immutable job/保护效果仍未核验，本轮不触发或修改GitHub。

## 数据、安全、范围与复核

无数据库迁移/对外API或依赖版本变化；正式临床事实Medplum、运营ERP、知识域归属不变；确认、Safety、tenant/权限/审计、历史原件/AP/VR/tag保留。不使用实际Provider/Patient/生产DB/SSH，不push/PR/merge/保护变更/部署，不动Clinic服务。共享HEAD/index/原业务与目标文件保全，代码仅隔离候选。W04/W12 PARTIAL、W06/W13/W16不越过、B1七项及GO_LIVE_WITHHELD保持。

其他AI fresh exact以d64da298a7d430b266d2baa716e99b7ca610639b为review_base，对最终累计版式/来源loader/fixture/冻结lint边界与所有控制代码、原断言、2328/77跳过/161合同、完整verify/干净build、scope未激活逐项一次复核。源码checkpoint与最终候选之间若仅治理记录不同，仍必须核生产/控制输入字节一致；不要只看最终直接Parent的小差异。PASS交所有者，后继接受/纳入不等于部署。

## 完整入口发现的历史凭单引用修复

首次完整verify在W00/W01/W12发现历史raw引用漂移；递归核查合计三个receipt中的五个原文件。新增独立custody capsule，只将引用URI转到Parent d64da298中哈希完全相同的旧字节；原receipt/AP/VR/tag/hash/commands/evidence_grade全部不改，追加original_implementation_receipt_ref和迁移清单，禁止将历史PASS称为本轮改动接受。共享原文件不改、原ledger引用保持。新软件仍待本批次接受，发布scope门禁未放行。

- 最后强化fixture构造：13处调用在saveStagedRelease时就创建STAGED/DRAFT，helper对任何已发布状态直接拒绝，绝不倒退ACTIVE；新增不可重置发布批次测试。原246 expect/44标签仍全部保持，专项57通过。

## 最终完整本地入口实证

最终完整 `corepack pnpm verify` 在干净exact source `a097f0c38a7a12526dee672370b52998f9e9e11b` / tree `7c3a0cb37f393ecc0b3a7528b8439b2f33c986ae` 上实际exit0，覆盖治理/需求台账/恢复模拟/依赖审计/format/source-lint负例/全源码lint/typecheck/2328工作区测试/本地build。77真实DB测试未执行，历史ESLint129仍按原字节/指纹报告，原始ESLint不宣称exit0。回执见final-full-verify.json；本地输出sha索引标明非release。最终封存commit若仅追加这些证据/metadata，生产与控制输入须逐字节等同此验证source。本批次仅一次最终非实施者复核，scope接纳/真正remote与临床生产门禁继续保持。
