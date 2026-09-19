# ACI-0230 / WP-2.3 第三轮 exact SHA 独立复核

- 独立复核者：`antigravity@host`；被审实施者：`cursor@host`。
- 被审候选：`a272c01a2c302615cd61d8e8d9dc886fccd813fd`（分支 `candidate/knowledge-phase2-wp23`）；父提交为第二轮被审提交 `cd11fc190c7e28ed39207e4fb61f67bdd588736a`；时间：2026-09-17 Asia/Shanghai。
- 隔离复核环境：从共享 Git 对象克隆至全新临时目录 `C:\Temp\clinic-aci0230-r3-a272c01`，detached checkout exact SHA `a272c01a2c302615cd61d8e8d9dc886fccd813fd`，工作树 100% clean（`git status --porcelain` 零输出）；未切换共享 dirty main，未读实施者未提交内容，未修改候选业务代码；复核测试探针在临时隔离目录运行后已彻底清理。
- **第三轮复核结论：PASS / AWAITING_HUMAN_GATE。**

## 检查项目精确记录

### 1. 环境与提交精确性

| 检查                                | 结果                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------- |
| Clone + detached checkout exact SHA | PASS，HEAD=`a272c01a2c302615cd61d8e8d9dc886fccd813fd`                  |
| 父提交                              | PASS，`cd11fc190c7e28ed39207e4fb61f67bdd588736a`                       |
| 工作树状态                          | PASS，100% clean（无未提交文件）                                       |
| `git diff --check cd11fc1..a272c01` | PASS，零告警                                                           |
| 改动路径清单                        | PASS，11/11 精确匹配 AgentOutput `changed_paths`，包含 `AI-HANDOFF.md` |
| 离线依赖安装                        | PASS，267 packages 全部 cached，0 download，lockfile 零改动            |

### 2. 分层测试

| 测试层                      | 命令                                                                                            | 结果                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| Doctor Web 知识审核面板测试 | `corepack pnpm --filter @ai-clinic/doctor-web test src/workspace/KnowledgeReviewPanel.test.tsx` | **10 / 10 PASS**                       |
| Doctor Web 全套单测         | `corepack pnpm --filter @ai-clinic/doctor-web test`（33 files）                                 | **185 / 185 PASS**                     |
| Doctor Web TypeScript 检查  | `corepack pnpm --filter @ai-clinic/doctor-web typecheck`                                        | **PASS（exit 0）**                     |
| Doctor Web ESLint 检查      | `npx eslint apps/doctor-web/src/workspace/KnowledgeReviewPanel.tsx ...`                         | **PASS（零错误）**                     |
| Doctor Web Prettier 检查    | `npx prettier --check apps/doctor-web/src/workspace/KnowledgeReviewPanel.tsx ...`               | **PASS（全部符合格式）**               |
| Integration 定向测试        | 6 个关键领域与路由测试文件（含知识审核、不可变审计、事务核对、权限）                            | **59 / 59 PASS**                       |
| Integration TypeScript 检查 | `corepack pnpm --filter @ai-clinic/integration typecheck`                                       | **PASS（exit 0）**                     |
| WorkItem 自哈希与治理       | `corepack pnpm validate:work-items`                                                             | **CONSTRUCTION_WORK_ITEMS=PASS**       |
| Agent 治理架构检查          | `corepack pnpm validate:agent-governance`                                                       | **AGENT_GOVERNANCE_CONSTRUCTION=PASS** |

### 3. 上轮返修项（R2-F1 与治理）逐项独立复验

| 返修项                     | 验收要求                                                                                      | 独立复核结果                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **R2-F1 原操作 ID 保留**   | 审核与发布在 `OUTCOME_UNKNOWN` 或网络丢响应后，保留并展示原 `auditId`，禁止换新操作 ID 盲重试 | **PASS**。面板在 role="alert" 明确展示 `操作 ID ${auditId}`，多次触发不会生成新 UUID，`crypto.randomUUID()` 仅调用 1 次。 |
| **R2-F1 写入按钮锁定**     | 发生不明结果后，三个写操作按钮必须全部处于锁定状态                                            | **PASS**。`writesLocked = Boolean(pendingWrite)`，【审核通过】、【审核拒绝】、【发布为本诊所参考】全部 `disabled`。       |
| **R2-F1 只读对账入口**     | 提供同范围医师鉴权的【核对批次状态】按钮                                                      | **PASS**。提供专用核对按钮，调用只读 `getKnowledgeRelease` 与 `listKnowledgeReleases`。                                   |
| **R2-F1 对账落地恢复**     | 若批次已在服务端提交落地，核对后解除锁定并更新展示                                            | **PASS**。`knowledgeWriteLanded` 判断成功后清除 `pendingWrite`，状态更新为已审核/已发布。                                 |
| **R2-F1 未见提交人工门禁** | 若核对仍未见提交，必须经人工确认后才允许新操作                                                | **PASS**。核对未见时呈现【确认未见提交后再操作】，未点击前保持锁闭；人工确认后才解除并允许新 UUID。                       |
| **R2-F1 明确审计失败分流** | 明确的 `*_AUDIT_FAILED` 仍视为未改变，不锁闭写操作，允许换新操作 ID                           | **PASS**。`isKnowledgeWriteOutcomeUnknown` 正确排除 `*_AUDIT_FAILED`，测试证实可使用新 UUID 重试。                        |
| **治理元数据补齐**         | AgentOutput `changed_paths` 补入 `AI-HANDOFF.md`                                              | **PASS**。11 条路径 100% 对应 `git diff --name-only cd11fc1..HEAD`。                                                      |

### 4. 第三轮独立对抗性探针

在临时隔离目录添加独立测试探针（`KnowledgeReviewPanel.independent-probe.test.tsx`），验证以下边界：

1. **REJECT 决定的 UNKNOWN 与对账落地**：验证当医生执行【审核拒绝】发生 `KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN` 时，原操作 ID 完整保留，写按钮全锁；对账后正确识别 `reviewStatus: "REJECTED"` 落地状态，并正确展示已拒绝状态（**PASS**）。
2. **核对网络异常韧性**：验证在对账查询本身发生网络故障（如 `Failed to fetch`）时，系统降级展示“来源暂不可用”，**但原 pendingWrite 与写按钮锁定绝不丢失**，核对按钮仍保持可用（**PASS**）。
3. **403 权限拒绝正交性**：验证非医师角色触发 403 `KNOWLEDGE_ACTOR_NOT_AUTHORIZED` 时，不伪装成 UNKNOWN，不锁闭写操作，允许用户更换合规身份后使用新 UUID 操作（**PASS**）。

（所有独立复核探针在验证后已自隔离目录彻底删除，工作树恢复 clean）。

### 5. 真实性边界声明

- 本地无真实物理 `psql` 或 Docker 容器环境，未对真 PostgreSQL 执行 0048/0049/0050 物理迁移演练、物理网络断联与真实并发冲突；当前验证属于模拟集成级别，**不代表 `INTEGRATION-VERIFIED` 或 `PRODUCTION-READY`**。
- 未执行真实浏览器环境下的多角色端到端自动化测试（E2E）。
- 本切片属于诊所内部知识参考层，**不是患者病历，不是平台公共知识，未授权 L4 处方推荐**；ADR-035 仍保持 Proposed。
- 候选分支保持 `candidate/knowledge-phase2-wp23`，未 merge、未 push、未 deploy。

## 结论

ACI-0230 第二轮返修项（R2-F1 与治理元数据）经独立对抗性复核已**全部合格并通过**。
工单软件切片符合交付标准，移交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁审查（Human Gate）。
**不得自行 merge、push 或 deploy。**
