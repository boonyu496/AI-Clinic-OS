# ACI-0322：W12 可信来源前置核查结果

状态：DRAFT / 核查已执行，4项来源边界问题未修复；待非实施者复核。执行主体：codex@host，2026-10-08。

## 签收与范围

所有者“复核通过，请签收，并且执行下一项任务。”已登记 AP-032601，绑定 VR-032601 与 `6379e5078a6d58f53d90e4a5c0a8f9e4e52dc935`。仅签收 W04 来源前置核查，标签 `freeze/aci-0326-w04-source-preflight-20261008` 保留原候选；正式2022原件、使用依据、医师纳入与真实FHIR仍缺，完整W04 PARTIAL。

依 ACI-0323 的既定安排，W04明确等待外部资料期间执行已READY的 ACI-0322/W12。本项只读核查已接受源码并在新内存测试仓储中复现负例，不修改业务、许可包或旧审批，不实施真实导入/撤回/ACTIVE发布，不连接生产DB、Provider、FHIR或ERP，不push/merge/deploy/SSH。

原准备输入保留：ACI-0322-preflight-inputs、原NEXT-TASK-PREPARATION及执行前WorkItem/TaskRequest快照。源基线 `b2a90a3e64a1cab1a5c313eb83538f67843163c5`；本轮代码检出/review_base `6379e5078a6d58f53d90e4a5c0a8f9e4e52dc935`。20文件完整SHA清单见 `ACI-0322-source-manifest.json`；其中知识业务源码未漂移，README和审计文档包含先前W04增量。W01/0315及W03/0317的AP、freeze/tag和祖先包含关系保留并核对。共享脏业务与index不汇入。

## 来源、原件与许可盘点

| 类型                 | 实际本地证据                                                                   | 结论与缺口                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 许可西药说明书       | `wp21-licensed-import-allowlist.json` 的 `licensePack=null`、`productLinks=[]` | 缺原件/原件SHA、许可用途、版本、产品清单和显式规格映射；实际门禁返回 `KNOWLEDGE_LICENSE_PACK_REQUIRED`，不填假许可 |
| 官方NEDL/NMPA身份    | ADR-038及官方身份测试入口                                                      | 仅身份DRAFT软件通道；测试摘录不是完整真实药物内容，也不是适应证/用法用量许可；不能据此认定已有官方说明书           |
| GitHub来源注册       | sources.json中3项为 `VERIFY_ON_CLONE`、1项登记预期MIT                          | 这只是注册信息，没有本轮上游clone/commit绑定的许可原件；不认定上游当前许可证或正文再分发权限已核验                 |
| 合成夹具             | 既有版本/hash与 `SYNTHETIC_TEST_ONLY` 标记                                     | 只证明合成软件合同，不能标官方临床内容或替代原件                                                                   |
| 当前运行实例的来源行 | 本轮未访问生产或读取运行数据库                                                 | 历史“唯一synth release官方标签/空hash”仅作触发线索，不宣称它现在仍存在；实际原件与运行态核查仍待授权环境           |

知识层不保存Patient/Encounter；正式临床事实归Medplum/FHIR，药品运营事实归ERP。未新增数据库、迁移、依赖或API。

## 实际反馈回路与发现

重放：

```powershell
corepack pnpm --filter @ai-clinic/integration exec tsx ../../.agents/work-items/evidence/ACI-0322-tests/source-probe.mjs "C:/Users/陈雨/.codex/worktrees/aci0323-w11-verification/Clinic Management System"
```

当前退出码1表示4个未修复反例，必须保留为红；未来受控返修必须使这些反例拒绝/弃答后才可转绿。两次运行结果完全一致；输入全为明确TEST_ONLY标记，HTTP使用Fastify `inject`，状态变化仅在新建内存仓储。不是实际PostgreSQL、当前站点或真实医师验收。

| 发现                         | 实际触发与结果                                                                                                                    | 定位及影响                                                                                                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F01 来源清单缺原件仍ready    | OFFICIAL + SYNTHETIC_TEST_ONLY、checksum/reviewer为空、PUBLISHED，实际返回ready                                                   | `knowledge-source-catalog.ts:91` / `:149`仅检查部分元数据，未挡来源与许可冲突和原件缺失；0037中checksum/reviewer可空。属于来源清单状态问题，不自行推定L4已执行                                       |
| F02 审核发布未验证来源合同   | OFFICIAL + SYNTHETIC_TEST_ONLY进入APPROVE→ACTIVE；空hash与合法64位合并payload hash两种均通过                                      | `knowledge-review.ts:157` / `:260`验证scope/自审/状态，未验来源许可组合或原件锚点。空hash只证明领域函数负例，未声称生产数据库允许空hash；64位合并内容hash也不是原件字节凭据                          |
| F03 旧身份投影只信sourceKind | OFFICIAL身份、空原件锚点映射为KB-DRUG-OFFICIAL                                                                                    | `knowledge-retrieval-entry.ts:22`丢失许可/原件审核信息；`knowledge-retrieval.ts:151`按sourceKind投影。源标签不应代替证据可信性，须防历史不合法行进入官方证据域                                       |
| F04 官方身份可变成生效说明书 | OFFICIAL_PUBLIC_NOTICE身份批次，无说明书原件/许可包/产品映射；实际HTTP导入201、说明书审核200、批次审核200、发布200、说明书回读200 | `knowledge-drug-instructions.ts:126` / `:148`、`knowledge-reference-catalog-repository.ts:203` / `:1721`只要求生命周期/角色和结构，未绑定内容许可、原件及具体产品；与ADR-038身份不是说明书的边界冲突 |

控制负例通过：未许可来源返回stale，空许可包稳定返回 `KNOWLEDGE_LICENSE_PACK_REQUIRED`。首次夹具误用未允许频次qd导致400，该400不是来源门禁；初始脚本/日志保留，修正为已有合法枚举once后完整HTTP链复现。未改业务代码或弱化原测试。

既有10文件/83项来源、许可、官方身份、审核、检索、路由及仓储测试通过，0 skip。命令中额外指定了不存在的 `knowledge-review-entry.test.ts`，实际文件数如实记为10。原套件绿不消除上述新增反例。

## 最小软件后继范围与复验标准

本工单允许路径只有核查/治理，没有业务返修。以下是下一受控WorkItem的范围建议，尚未领取、实施、审批或改变接受版本：

1. F01：在既有来源领域函数补来源/许可一致性、原件hash、显式审核及版本时效校验；来源不明返回已有 `KNOWLEDGE_SOURCE_INSUFFICIENT` 或冲突弃答，禁止用标签凑ready。路径限 knowledge-source-catalog及其测试，来源API契约若受影响须独立登记。
2. F02：复用一份可测试的来源合同，在现有审核/发布入口检查许可用途、原件引用/hash、版本和审核主体。保持合成夹具的明确隔离及官方身份L0用途；不以禁止所有OFFICIAL身份发布替代正确区分。先定义兼容合同；若新增持久化字段，登记新加法迁移和历史行处理，不能重写0048/0058/0059。
3. F03：从发布身份到证据投影保留许可与原件审核状态，拒绝或明确隔离历史来源冲突行。路径限 knowledge-retrieval、knowledge-retrieval-entry、knowledge-profile及必要port/DTO；未验证来源不得进入官方可信证据域。保持tenant/clinic与子行审核条件。
4. F04：分别约束说明书导入、审核、生效查询的许可与原件/产品关系。以现有产品映射模式绑定文号、厂家、剂型和规格，拒绝仅官方身份或按药名猜匹配。路径限 knowledge-drug-instruction、knowledge-drug-instructions、reference catalog port/repository和对应测试。新增字段/错误码/迁移先登记合同；建议失败码仅是设计提案，不冒作现有实现。

复验必须覆盖4个红反例、正确许可与官方身份的分别正例、同名异文号/规格、错hash/过期/撤回、缺审核/自审、跨scope、审计失败回滚、未知提交按原auditId对账及新实库边界。任何实际撤回或更正都须追加审计、保留原release，由有权主体另行批准。本轮未改历史ACTIVE行，不自签内容审核，不以实施者测试代替独立复核。

来源补齐输入：所有者选定药品清单与获准用途；原件/版本/合法使用依据及固定SHA；文号/厂家/剂型/规格映射；适用医师审核与发布记录。不能靠软件修复制造真实许可或药品内容。完整W12仍PARTIAL，W13/W16等依赖不解除，GO_LIVE_WITHHELD。
