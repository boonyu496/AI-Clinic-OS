# ACI-0356 W11 采纳回填、空状态与来源文案返修

状态：DRAFT / AWAITING_VALIDATION。实施者 codex@host；这是 VR-035501 2.2 的后继返修候选，不是最终独立验收或生产发布。

## 范围与根因证据

Parent/review_base：`3ad81564344d1eb3a1b4ef4ae24c087c139f09f8`。直接所有者请求和收到的 VR-035501 原字节副本见 ACI-0356-owner-repair-request.md / received-VR-035501.md、json；旧报告/AP/冻结版本不改。隔离分支 `codex/aci0356-scribe-adoption-repair`，共享工作树业务文件与 index 保全。

报告现场观察为卡片变绿、Subjective 未回填。实际代码已有 trim 判空，不能认定空格就是根因。真实 Card→DoctorWorkspacePanel→ManualNoteDraft 组件回归在修复前重现：草稿恢复中与已确认只读两项没有回填却显示采纳成功；单纯空格/空行回填通过。原实现先把卡片标为已采纳，再由异步 effect 尝试合并，没有编辑器结果反馈；合并未改变时仍提前消费去重键。现场当时的具体阻断状态没有完整诊断证据，须由非实施者在对齐运行版本后复验，不能把本地证明的路径写成现场唯一原因。

## 逐项返修

| 缺陷                   | 实施与行为                                                                                                                                                                                                                                                                  | 回归依据                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| DEFECT-01 核心采纳回填 | 现有编辑器显式返回 APPLIED / ALREADY_PRESENT / BLOCKED；实际回填后卡片才确认。恢复未完成、已确认记录、保存/确认期间均给出可见阻断；医生非空文本不覆盖，清空后可重试。回填保持未确认草稿；保存失败保留输入并显示未保存，旧保存响应不把新编辑标成已保存，不污染切换后的接诊。 | DoctorWorkspacePanel.scribe-adoption.test.tsx 的真实组件链；working-note-facts.test.ts；red-component 原失败与 green-component/完整包日志保留。 |
| DEFECT-02 空状态       | 提炼完成但无可采纳内容或只有空白时显示“未提取到可采纳的病历内容，请手动输入或补充录音。”，采纳禁用；加载、未录音原提示保留。                                                                                                                                                | RemoteClinicalScribeCard 空数组与空白字段测试；merge 空白不计回填。                                                                             |
| DEFECT-03 来源文案     | 无 sourceSpanIds 时省略来源片段标签，不显示“未提供”，也不虚构“基于整段录音”；真实片段和不确定性提示保留。                                                                                                                                                                   | 卡片来源与阻断/实际反馈测试。                                                                                                                   |

卡片晚到草稿响应增加取消判断与当前 Encounter/session 匹配；切患者时清理采纳状态。幂等 key 使用接诊及本次保存 payload，避免同一事实但不同医生编辑被复用旧请求。

## 数据归属与安全影响

仅三个医生端实现文件与对应测试。继续调用既有未确认 note-draft API、权限/审计与幂等合同；没有自动 confirm、诊断/处方/调拨/正式记录写入，也没有更改 Medplum/FHIR、ERPNext 数据归属或租户授权。没有后端/API schema、迁移、依赖、规则引擎、Provider、录音生命周期、来源知识许可变化。无临床数据外发；测试使用合成 fixture，不在普通日志打印真实病历或转写。

## 验证与限制

全部实际命令及退出码见 ACI-0356-tests/*.json / txt；汇总见 ACI-0356-implementation-tests.json 与 checks.json。真实组件回归红→绿，医生端完整单测、全仓 typecheck、医生端构建、源码 lint、治理/工单/交接、需求总账与精确差异覆盖、格式及敏感日志按相称矩阵执行。定向开发期间 fixture 缺 consent、错误按钮文案断言、空态 capture fixture 与过期 heartbeat 等测试设置失败保留，修正测试输入后重跑；这些不作为额外产品缺陷。未删除/跳过原测试或修改门禁。

这是 mock API 的组件/单元回归，不是实体手机、真实 ASR/LLM 或浏览器 E2E。未跑发布全 verify、真实 FHIR/ERP/PG 或固定临床安全 suite：本轮未更改这些边界/规则、后端和迁移。构建有既有大 chunk 提示，未作无关打包重构。共享既有脏业务/index和旧 AP/VR/标签保全另有 hash 证据。没有 push/merge/deploy。

## 下一步独立复验

由 antigravity@host 或其他未实施 AI 在本隔离 worktree 的 exact 最终候选上独立复核三项；检查完整 Parent/tree/路径/raw hash 和单测证据。需要现场复测时须通过既有受控运行对齐与授权流程，不能直接部署本混合共享工作树。重新验证非空 CHIEF_COMPLAINT 真正出现在 Subjective，并回读未确认保存、失败降级/已有文本/只读/切接诊，以及空态与来源文案。旧 VR-035501 的 BLOCKED/PENDING_FRONTEND_ADOPT_DEFECT_FIX 保留；没有新独立 PASS 或所有者后继 AP。本次不声称 W11 全矩阵、V1 全30卡/8批次完成，GO_LIVE_WITHHELD。

历史W01 receipt引用卡片两文件旧字节导致本次首次总账raw hash检查失败。按现有历史custody模式，从review_base取原blob并核原hash，保存ACI-0356-W01-custody两份原件；新建REQ-W01-historical-custody-receipt，仅把原引用指向该保全副本，原receipt/VR/AP/exact724535接受范围及命令原历史含义保留，新代码仍待独立复核，不继承旧接受。未修改validator或放宽门禁。
