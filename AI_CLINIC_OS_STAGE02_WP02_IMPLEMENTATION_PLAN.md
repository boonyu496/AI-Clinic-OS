# AI Clinic OS — Stage 02 WP-02

# Clinical Workflow Completion Implementation Plan

- **Status:** `DRAFT_FOR_ARCHITECTURE_REVIEW`
- **Predecessor:** Stage 02 WP-01 IAM foundation
- **Current product baseline:** Stage 01 Demo Freeze `COMPLETE_WITH_BROWSER_BLOCKER`
- **Purpose:** Define the smallest safe vertical slice for completing the clinic's draft clinical workflow.
- **Implementation in this phase:** None; design plan only
- **Production deployment:** Prohibited

> 本计划只定义 Clinical Workflow Completion 的产品、临床安全、数据、审计和实现边界。未经架构批准，不修改代码、不迁移数据库、不接入真实患者、不进行生产部署，也不把工作层草稿升级为正式医疗记录。

## Executive assessment

当前 Demo 已证明开发环境中的合成患者搜索、人工确认、直接接诊、Encounter、Doctor Workspace 和 Diagnosis Draft 纵向能力；手工 Note Draft Save、Prescription Draft 成功路径和 Refresh Restore 仍受浏览器环境阻断，完整 Demo Freeze 证据尚未闭环。[1] 当前能力是**受范围保护的工作层草稿流程**，不是完整的真实诊所生产病历、诊断、处方或发药流程。

WP-02 的正确目标不是扩大 AI 自动化，也不是实现正式签署，而是补齐一个可审计、可恢复、可人工确认的 clinical draft workflow：患者必须先人工确认，Encounter 必须明确，诊断/病历/处方保持草稿与正式记录的边界，任何正式临床行为继续 blocked，未实现的处方安全能力继续标示 `NOT_AVAILABLE`。`AuthorizationService` 仍是最终授权边界，tenant/clinic/patient/encounter isolation 不得改变。

## 1. Current clinical workflow state after Demo Freeze

当前 Demo 的主要路径为：

```text
Synthetic patient search
  -> candidate list with evidence
  -> explicit human confirmation
  -> Direct Visit / Encounter creation
  -> Doctor Workspace
  -> clinical note / diagnosis / prescription working drafts
  -> explicit blocked or pending formal actions
```

| 工作流节点               | 当前状态                           | 可证明范围                                   | 当前限制                                     |
| ------------------------ | ---------------------------------- | -------------------------------------------- | -------------------------------------------- |
| Patient search           | 已验证                             | 返回合成候选、匹配证据和人工确认要求         | 不是自动匹配或自动合并                       |
| Patient confirmation     | 已验证                             | 需要明确“确认并接诊”动作                     | 真实患者、合并、身份更正不在本阶段           |
| Direct Visit / Encounter | 已验证                             | 可直接创建 Encounter，不强制预约/排队        | 生产 FHIR 写入与完整生命周期仍需后续验证     |
| Doctor Workspace         | 已验证                             | 显示患者安全头、当前诊所、范围保护的工作信息 | 不是正式签署工作台                           |
| Clinical Note Draft      | 部分验证                           | 工作层草稿概念已存在                         | Manual Note Draft Save 浏览器正向证据未闭环  |
| Diagnosis Draft          | 已验证                             | 合成诊断草稿可保存为 Draft version           | 正式诊断确认/签署保持 blocked                |
| Prescription Draft       | 失败输入已正确拒绝；成功路径未闭环 | 处方结构错误可返回可见 validation error      | 安全检查、签署、发药不可用；不得声称安全通过 |
| Formal clinical record   | 明确 blocked/pending               | UI 和边界表达正式行为未开放                  | 本阶段不实现签署或发布                       |
| Refresh restore          | 未执行                             | 无完整浏览器证据                             | 需要后续受控验证，不以代码存在替代           |

Demo Freeze 的“未验证”应与“功能失败”区分；WP-02 可以设计持久化、恢复和状态边界，但不能伪造此前缺失的浏览器证据。[1]

## 2. Existing Patient / Encounter / Note Draft / Diagnosis Draft / Prescription Draft capabilities

### Patient

现有 Integration API 已提供患者候选搜索、患者注册/创建和直接 Encounter 入口。患者搜索返回候选、匹配证据和需要人工确认的结果；系统不得自动选择、合并或根据姓名、手机号、证件片段建立唯一身份。Patient 是 Medplum/FHIR 临床事实，Integration 只通过受控 gateway 访问，不在前端或 IAM 中建立第二份患者主档。

### Encounter

现有流程支持不依赖预约的 Direct Visit，并将 Encounter 作为临床工作上下文。创建前必须通过 server-side principal、scope 和 `AuthorizationService`，并在患者确认与诊所范围一致后执行。WP-02 需要明确 Encounter 的 draft/open/in-progress/closed 等状态语义、谁可以触发状态变化、哪些状态仍属于工作层，以及“结束接诊”与正式病历签署不可混为一谈。

### Note Draft

现有工作区已有临床笔记草稿边界，草稿保存应属于 AI/人工 working layer，而非自动发布的正式 `DocumentReference` 或正式临床事实。WP-02 需要补充草稿版本、来源、作者、保存时间、编辑者、review 状态、冲突处理、刷新恢复和明确的 clinician confirmation 入口设计；在浏览器证据恢复前不得把未验证的保存成功路径描述为已交付。

### Diagnosis Draft

现有合成诊断草稿能够以 Draft version 保存，正式诊断确认仍保持不可用。WP-02 应定义 draft diagnosis 与正式 `Condition`/相关 FHIR 事实之间的边界、证据和医生复核步骤，但不开放自动确认、自动签名或把草稿直接写入正式临床记录。

### Prescription Draft

现有处方草稿路径已经能对不完整或不合法结构返回可见的 validation error，但成功保存路径和结构检查浏览器证据尚未闭环。WP-02 可以定义处方草稿的结构完整性和 review state，但药物相互作用、过敏、禁忌、重复用药、年龄、妊娠/哺乳、肝肾功能、剂量、途径、频次、疗程和红旗风险等安全能力若尚未实现，必须保持 `NOT_AVAILABLE`，不能以 LLM、UI 勾选或“结构校验通过”替代 Safety Engine。[2]

## 3. Gap between Demo Draft workflow and real clinic workflow

| 差距                   | Demo 当前表现            | 真实诊所需要的设计补充                          | WP-02 边界                                   |
| ---------------------- | ------------------------ | ----------------------------------------------- | -------------------------------------------- |
| Patient identity       | 候选 + 人工确认          | 冲突、重复、误选、人工更正和审计                | 设计确认边界，不自动合并                     |
| Encounter continuity   | 可创建直接接诊           | 草稿持续、状态转换、并发编辑、恢复              | 设计可恢复工作流                             |
| Note lifecycle         | draft 概念与部分路径     | 保存版本、review、确认、修订和发布边界          | 只设计工作层与确认门                         |
| Diagnosis lifecycle    | Draft version            | 证据、医生确认、正式 `Condition` 映射           | 正式确认保持 blocked                         |
| Prescription lifecycle | 输入校验和 Draft 概念    | 安全检查、医生确认、签署、发药、取消/修改       | 安全检查和正式行为保持 NOT_AVAILABLE/blocked |
| Provenance             | 基础来源/草稿边界        | 原文、编辑、模型、证据、版本和 hash             | 定义必须保留的 provenance                    |
| Audit                  | 既有部分审计基础         | 每次敏感读写、确认、修订和导出                  | 定义事件，不实现生产 audit schema            |
| Isolation              | 已有 scope authorization | 全生命周期 tenant/clinic/patient/encounter 复核 | 不改变 IAM 和资源隔离                        |
| Recovery               | Refresh Restore 未验证   | 并发、断网、重试、重复保存、版本恢复            | 设计恢复语义，另行验证                       |
| Operational safety     | Demo/local gateway       | 降级、失败提示、人工连续性                      | 不改变生产部署                               |

WP-02 的价值应集中于减少小诊所医生重复录入、避免把草稿误当正式记录、减少患者错配和在失败/刷新后丢失工作，而不是建立空泛的临床微服务或扩大 P0 范围。

## 4. Clinical record lifecycle design

### 4.1 Shared lifecycle

建议所有临床工作层对象采用明确、单向可审计的状态模型：

```text
DRAFT
  -> IN_REVIEW
      -> CLINICIAN_CONFIRMED (only when explicitly authorized)
          -> PUBLISHED_FORMAL_RECORD (separate formal capability, not WP-02 default)
      -> RETURNED_FOR_EDIT
  -> ABANDONED / EXPIRED
```

状态必须是服务端领域状态，不由前端按钮文字或普通保存动作决定。`DRAFT` 和 `IN_REVIEW` 可保存编辑版本；`CLINICIAN_CONFIRMED` 需要明确的授权 clinician action、confirmation actor、时间、版本、证据和审计；正式发布、签署、处方执行、发药和收费继续属于单独批准的后续能力。

### 4.2 Record-specific lifecycle

| 对象                | WP-02 推荐状态                                                            | 正式记录边界                                         |
| ------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------- |
| Clinical note       | `DRAFT_MANUAL` / `DRAFT_AI_GENERATED` / `IN_REVIEW` / `RETURNED_FOR_EDIT` | 不自动写入已签署病历；confirmed/published 需单独批准 |
| Diagnosis draft     | `DRAFT` / `IN_REVIEW` / `RETURNED_FOR_EDIT` / `CONFIRMED_BLOCKED`         | 不自动创建正式诊断或签名；保留未来映射边界           |
| Prescription draft  | `DRAFT` / `STRUCTURALLY_INVALID` / `IN_REVIEW` / `SAFETY_NOT_AVAILABLE`   | 未实现安全能力时不可签署、下单、发药或扣库存         |
| Encounter workspace | `OPEN` / `IN_PROGRESS` / `WORK_SAVED` / `CLOSURE_PENDING`                 | `CLOSED` 不等于正式病历签署；正式完成需独立规则      |

AI 生成的内容必须保持 `DRAFT_AI_GENERATED`，与人工草稿和 clinician-confirmed 内容视觉、语义可区分；不能通过 generic page save、autosave 或刷新恢复隐式变成 confirmed。[2]

### 4.3 Save, review and confirmation semantics

普通保存只创建或更新同一工作层对象的新版本；它不触发临床确认。Review 只表示进入待审队列，不表示医生已经接受内容。确认必须是显式的、可解释的、带版本绑定的操作，且确认者必须满足 IAM、临床资格和 action policy。若版本在 review 后发生变化，旧确认自动失效并要求重新 review。

## 5. Draft / Review / Final state boundary

| 行为                            | 允许状态                                    | 不允许的隐式效果                 |
| ------------------------------- | ------------------------------------------- | -------------------------------- |
| Autosave/manual save            | DRAFT                                       | 不确认、不发布、不签署           |
| Refresh restore                 | 恢复最近可见草稿版本                        | 不提升状态、不覆盖较新服务器版本 |
| Submit for review               | DRAFT → IN_REVIEW                           | 不等于 clinician acceptance      |
| Return for edit                 | IN_REVIEW → RETURNED_FOR_EDIT               | 保留 reviewer/reason/audit       |
| Explicit clinician confirmation | 仅经批准的 future capability                | 本 WP 不开放正式确认             |
| Formal signing/publication      | Future separately approved state            | 本 WP 明确 blocked               |
| Prescription execution/dispense | Future Safety Engine + formal authorization | 当前 `NOT_AVAILABLE` / blocked   |

WP-02 应优先实现或设计可验证的**草稿保存、恢复、版本显示和状态防误升级**；正式确认和发布边界只定义 contract 与 UI/state behavior，不实现正式医疗行为。

## 6. Amendment and correction model

临床记录不能通过覆盖原文来“修改历史”。工作层草稿允许编辑，但每次保存创建递增 version 或 immutable snapshot，并保留前一版本的 hash/reference。进入 review 后的修改必须生成新版本并使之前的 review/confirmation 失效。正式记录未来若需要更正，应采用 append-only amendment/addendum，引用原始记录、原因、作者、时间和关联 encounter，而不是删除或就地改写已发布事实。

| 场景                 | 处理方式                              | 审计要求                                          |
| -------------------- | ------------------------------------- | ------------------------------------------------- |
| 草稿普通编辑         | 新 draft version                      | editor、time、before/after hash、reason（必要时） |
| Review 后修改        | 新版本，旧 review invalidated         | reviewer、invalidated version、correlation ID     |
| 错误患者/Encounter   | 停止并人工复核，不自动迁移            | 原匹配、冲突、人工决定和资源引用                  |
| 正式记录更正（未来） | addendum/amendment，不删除原件        | 原记录 immutable reference、原因、授权者          |
| 丢失或冲突保存       | 服务器版本优先提示，提供人工选择/合并 | conflict、selected version、actor                 |
| 草稿废弃             | `ABANDONED`/过期，保留适用 audit      | actor、reason、retention policy                   |

任何 amendment 设计都不得绕过患者身份确认、资源 scope、`AuthorizationService` 或 clinical safety gate。

## 7. Clinical audit requirements

临床审计必须覆盖患者敏感读取、患者确认、Encounter 创建/状态变化、草稿创建/读取/修改/恢复/提交 review/退回/废弃、AI 运行、医生编辑、确认尝试、正式发布（未来）、处方草稿和安全阻断、导出及审计访问。审计事件应包含 actor、tenant/clinic、patient/encounter/resource reference、action、result、reason、timestamp UTC、correlation ID、source/device metadata，以及 before/after hash 或受保护 snapshot reference。[3]

审计与普通日志分离。普通日志不得包含完整病历、raw transcript、处方全文、身份号码、token、secret 或未脱敏患者对象。必要 audit write 失败时，高风险正式动作必须 fail closed；AI/ASR/knowledge failure 不能破坏或阻塞允许的人工草稿流程，但必须显示 degraded 状态并留下安全诊断证据。

## 8. Provenance requirements

每个临床草稿必须能回答“谁在何时基于什么内容创建、修改、审阅或确认了什么”。最低 provenance 包括：

| Provenance                      | 手工草稿               | AI 草稿                                    | 诊断/处方草稿                     |
| ------------------------------- | ---------------------- | ------------------------------------------ | --------------------------------- |
| patient/encounter reference     | 必须                   | 必须                                       | 必须                              |
| author/editor/actor             | 必须                   | 必须                                       | 必须                              |
| source type                     | manual/input/reference | transcript/evidence/model                  | manual/AI/evidence/reference      |
| source spans/evidence           | 适用时                 | 必须保留                                   | L3/L4 建议或必须按风险提供        |
| version/hash                    | 必须                   | 必须                                       | 必须                              |
| model/provider/prompt           | 不适用                 | 必须（若 AI）                              | 必须（若 AI）                     |
| knowledge snapshot/rule version | 不适用                 | 适用时                                     | 适用时；安全检查需 rule version   |
| uncertainty/confidence          | 适用时                 | 必须保留                                   | 不得用缺失值伪装确定              |
| clinician action                | review/edit/blocked    | accepted/modified/rejected/ignored（未来） | blocked/not available/未来 action |
| timestamps                      | 创建、编辑、提交       | 创建、运行、编辑                           | 创建、编辑、检查                  |

AI 输出仍是 working-layer assistance，不能成为签署诊断、正式处方、发药或其他正式医疗行为。证据不足、上下文缺失、来源冲突、风险过高或超出 scope 时必须结构化 abstain，而不是补全猜测。[2]

## 9. Data ownership impact

WP-02 不改变既有数据所有权：

| 数据                                                              | 权威所有者                                         | WP-02 影响                                                           |
| ----------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------- |
| Patient、Encounter、Condition、Observation、正式 clinical records | Medplum/FHIR                                       | 继续作为临床事实来源；草稿不得伪装成正式事实                         |
| AI/人工 working drafts                                            | 受控 AI working layer / Integration draft boundary | 只保存最小必要草稿、版本和 provenance；不得成为第二套 Patient record |
| Practitioner/PractitionerRole                                     | Medplum/FHIR                                       | 只提供受控 reference；不由 role 或前端生成资格                       |
| User、membership、role、qualification                             | Integration IAM boundary                           | 只通过 WP-01 IAM trusted principal 使用；不改 owner 或 scope 规则    |
| Audit evidence                                                    | 独立审计域                                         | 临床 draft/action 事件必须可追溯；不以普通日志替代                   |
| Inventory、billing、payments                                      | ERPNext/Marley                                     | 处方草稿不扣库存、不发药、不生成财务事实                             |

所有 draft、snapshot、provenance、mapping 和 audit reference 必须维持 tenant/clinic/patient/encounter 适用范围；前端 storage 不得成为长期敏感数据或授权来源。真实患者数据、跨系统 privileged credentials 和 production data residency 不在本计划执行范围。

## 10. FHIR mapping impact

WP-02 只定义映射边界，不直接将工作层草稿发布为正式 FHIR 事实：

| 工作层对象             | 未来可能的 FHIR mapping                         | 本阶段限制                                                 |
| ---------------------- | ----------------------------------------------- | ---------------------------------------------------------- |
| Patient reference      | `Patient`                                       | 只能使用经人工确认的 reference；不自动合并                 |
| Encounter workspace    | `Encounter`                                     | 需明确状态、scope、版本和正式关闭语义                      |
| Diagnosis draft        | `Condition` 或受控 draft representation         | 不创建正式 confirmed Condition                             |
| Note draft             | `DocumentReference`/相关临床文档                | 不自动发布或签署；保留 draft provenance                    |
| Observation-like draft | `Observation`                                   | 只有 clinician-confirmed 的正式事实才能进入 formal mapping |
| Prescription draft     | `MedicationRequest`                             | 安全能力未实现，保持 `NOT_AVAILABLE`；不下单、不发药       |
| AI evidence/provenance | `Provenance` 或受控审计/working-layer reference | 具体 resource/profile 需独立 contract 与 FHIR review       |

映射必须定义 source-of-truth、resource status、subject/encounter reference、version、作者、时间、撤回/更正和审计策略。不得以“保存草稿”直接写入会被下游当作已确认临床事实的 resource，也不得在 Integration、前端或 ERPNext 侧复制 Medplum 的临床主档。

## 11. Security risks

| 风险                                  | 影响                                | 必须控制                                                            |
| ------------------------------------- | ----------------------------------- | ------------------------------------------------------------------- |
| Wrong patient / encounter attachment  | 错误病历归属或临床伤害              | 人工患者确认、精确 scope、资源层复核、冲突阻断                      |
| Draft silently becomes final          | 未审内容进入正式医疗记录            | 状态机、显式 confirmation、版本绑定、后端 enforcement               |
| Unauthorized editing/reading          | 隐私泄露、越权改写                  | `AuthorizationService` 最终判定、IAM scope、审计                    |
| AI hallucination / uncertainty loss   | 错误临床建议被当事实                | provenance、evidence、uncertainty、abstention、doctor review        |
| Prescription safety overclaim         | 过敏/相互作用/禁忌未检查却执行      | `NOT_AVAILABLE`、禁止签署/发药/库存动作、未来 Safety Engine gate    |
| Version conflict / lost work          | 丢失医生编辑或错用旧草稿            | optimistic version、冲突提示、immutable snapshot、服务器版本优先    |
| Cross-tenant/clinic leakage           | 患者和草稿泄露                      | tenant/clinic/patient/encounter 每层校验；不信任 client scope       |
| Audit omission/tampering              | 无法追责或纠正                      | append-only audit、UTC、hash/reference、audit access auditing       |
| Sensitive browser/log storage         | 病历或凭据泄露                      | 最小化、短期缓存、脱敏日志、禁止 privileged browser storage         |
| Degraded dependency misrepresentation | 用户误以为保存/安全检查成功         | 显示 blocked/degraded/NOT_AVAILABLE 文案；不伪造 success            |
| Retry duplicate write                 | 重复草稿、重复 Encounter 或重复操作 | idempotency key、operation ID、timeout-after-success reconciliation |
| Amendment overwrites history          | 破坏临床事实和审计                  | append-only amendment/addendum、原记录 immutable                    |

任何会弱化患者匹配确认、临床草稿/正式记录边界、租户隔离、审计或医生判断的需求都必须停止并单独进行架构审查。

## 12. Testing strategy

后续实现必须按垂直切片测试，而非只测页面存在：

| 测试层                        | 必须覆盖                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Domain/state unit             | draft/review/blocked transitions、非法状态跳转、version、effective scope、amendment                         |
| Patient/Encounter integration | 人工确认前不可创建目标工作流；scope mismatch、wrong patient、idempotency、直接接诊                          |
| Draft persistence             | save/restore、重复保存、并发冲突、版本恢复、abandon/expiry、server-vs-client version                        |
| Authorization regression      | 每次敏感读写和状态变化先经过 `AuthorizationService`；拒绝后不触发 gateway/formal write                      |
| Clinical safety               | AI 只产生 assistance；formal diagnosis/sign/prescription/dispense blocked；未实现处方安全为 `NOT_AVAILABLE` |
| Provenance                    | manual/AI source、evidence、model/prompt/rule version、uncertainty、actor、hash 和 clinician action         |
| Audit                         | completeness、append-only、UTC、before/after reference、correlation ID、audit failure fail closed           |
| FHIR contract                 | Patient/Encounter/Condition/DocumentReference/MedicationRequest mapping 不把 draft 当 confirmed             |
| Security negative             | header/body/URL/browser flag/role claim 不能影响 scope、状态或 confirmation                                 |
| Recovery                      | refresh restore、network retry、timeout-after-success、duplicate/out-of-order、degraded UI                  |
| E2E synthetic                 | search → human confirm → encounter → draft save → review boundary → blocked formal action                   |
| Operational                   | liveness/readiness/degraded status、safe errors、no sensitive logs、manual continuity                       |

测试数据只能使用 synthetic patients、encounters、drafts、identity and scope fixtures。测试通过不能替代真实平台、合规、临床安全和生产操作审批；不能为了通过测试而取消人工确认或安全阻断。[4]

## 13. Rollback strategy

WP-02 应采用小步、可反向应用的 vertical-slice 提交。草稿状态和版本演进必须向低权限方向回滚：

1. 若新草稿能力或状态机不安全，先关闭相关入口或回到只读/deny-all 的 draft path。
2. 保留既有已保存草稿和 audit reference，不删除正式或历史临床事实。
3. 回退时不得把 draft 当作 confirmed，也不得将处方草稿回滚为可签署、可发药或可扣库存状态。
4. 版本/事件重放必须幂等；不因回滚重复创建 Encounter、草稿或正式 FHIR 事实。
5. 若映射或外部依赖不可用，停留在 working draft/degraded 状态，不能伪造已发布成功。
6. 回滚后必须重新验证 tenant/clinic/patient/encounter isolation、`AuthorizationService`、审计和 provenance。

本阶段不执行生产回滚、真实数据恢复、FHIR migration 或部署切换；这些属于后续独立批准的 operational work package。

## 14. Non-goals

本 WP-02 计划不包含：

| 非目标                                             | 处理原则                                             |
| -------------------------------------------------- | ---------------------------------------------------- |
| OIDC、JWT、Login、Password、Session、Refresh Token | 完全不实施；沿用 WP-01 的既定边界                    |
| Production IAM implementation                      | 不实现、不激活、不改变 production resolver/readiness |
| Real patient data                                  | 不读取、不导入、不生成                               |
| Production deployment                              | 不修改部署、secret、环境或流量配置                   |
| Formal clinical signing                            | 保持 blocked，需单独批准                             |
| Automatic diagnosis/prescription                   | AI 只做 decision support；不替代医生判断             |
| Prescription safety engine                         | 尚未实现的能力保持 `NOT_AVAILABLE`，不虚构安全结果   |
| Dispensing/inventory/billing                       | 不发药、不扣库存、不写 ERPNext/Marley 事实           |
| Patient auto-merge                                 | 只提供候选和人工确认，不自动合并                     |
| User/permission UI                                 | 不修改 doctor-web，不新增 IAM 管理界面               |
| Cross-tenant or multi-clinic expansion             | 不改变现有 isolation 和单诊所范围                    |
| FHIR production publication                        | 不把 draft 自动映射为 confirmed formal resource      |
| Medical automation replacing doctor judgment       | 所有高风险临床动作需明确人工判断和后续批准           |

## Approval gates before implementation

进入 WP-02 代码实施前，需取得架构负责人对以下事项的书面批准：

| Gate             | 必须确认                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| Workflow scope   | 只实施 draft save/restore/version/state boundary 的最小纵向切片                                 |
| Clinical safety  | formal signing/diagnosis/prescription/dispense 继续 blocked；处方安全未实现保持 `NOT_AVAILABLE` |
| Data ownership   | Medplum/FHIR、Integration working layer、ERPNext/Marley、IAM 和 audit owner 不变                |
| State contract   | DRAFT/IN_REVIEW/RETURNED/ABANDONED 等状态及非法跳转行为                                         |
| FHIR contract    | 草稿与正式 resource 的明确映射和禁止自动发布规则                                                |
| Audit/provenance | 事件字段、版本、hash/reference、AI evidence、retention 和失败语义                               |
| Security         | patient/encounter/scope isolation 和 `AuthorizationService` 回归门禁                            |
| Browser evidence | 既有 browser blocker 的剩余能力是否作为单独 revalidation 或 WP-02 前置条件                      |
| Test gate        | synthetic-only、negative security、recovery、audit 和 E2E 验收标准                              |

在这些 gates 获得批准前，本阶段仅提交本设计计划，不执行实现。

## References

[1]: ./AI_CLINIC_OS_STAGE01C_DEMO_FREEZE_FINAL_ASSESSMENT.md "Stage 01C Demo Freeze Final Assessment"
[2]: ./docs/07-AI-CLINICAL-SAFETY.md "AI Clinical Safety Policy"
[3]: ./docs/10-AUDIT-SPEC.md "Audit Baseline Specification"
[4]: ./docs/16-TEST-STRATEGY.md "Testing Strategy Baseline"
[5]: ./AGENTS.md "AI Clinic OS Repository Constitution"
[6]: ./AI_CLINIC_OS_STAGE02_WP01_H_VALIDATION_REPORT.md "WP-01-H IAM Validation Report"
