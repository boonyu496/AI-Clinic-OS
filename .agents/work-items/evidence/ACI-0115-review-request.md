# ACI-0115 独立复审请求

- 请求时间：2026-08-26 GMT+8
- 请求方：ox-alpha（实施代理，所有者批准范围内发出）
- 验证主体：manus.independent-review（只读复审）
- 分支：`aci-0115-clinical-note-confirmation`（工作树 `D:\chengxu\clinic-clean-base`）；候选 HEAD `cb35333`（基于 delivery @ `bce6f14`）

## 待复审固定候选

| 提交      | 内容                                                                           |
| --------- | ------------------------------------------------------------------------------ |
| `82c37c3` | 受控登记：TaskRequest / PENDING 补正规则门禁 / 工单三件套（哈希封存）          |
| `337255c` | 所有者补正规则门禁 APPROVED 落档（R1–R6 冻结为实现基线，approval=`eb48c89d…`） |
| `cb35333` | 实施提交（11 文件，+1322/-8，见下）                                            |

## 实施摘要（对照已冻结规则 R1–R6）

- **迁移 `0011_create_note_confirmation_correction.sql`**：加性变更——`encounter_note_draft` 增 `formal_state`/`current_revision_no` 列；新表 `encounter_note_revision`（revision_no≥0、predecessor 链、修订必填 reason_code 约束、幂等唯一索引）+ append-only 触发器 + `clinic_integration_app` 仅 INSERT/SELECT（R3）。
- **授权目录**：新增 `CLINICAL_NOTE_CONFIRM`/`CLINICAL_NOTE_CORRECT`，仅 DOCTOR+PHYSICIAN；目录锁定测试同步更新（R1/R4）。
- **路由**：`POST /v1/encounters/:encounterId/note-confirm`（显式确认端点，普通保存路径不可达）、`POST .../note-corrections`（reasonCode 必填、expectedRevisionNo 乐观并发）、`GET .../note-revisions`（R6 原稿+全部修订升序展示）；确认/补正均编排专用审计 ATTEMPTED→SUCCEEDED/FAILED/OUTCOME_UNKNOWN，审计写入失败 fail-closed 503 可重试，operationId=HMAC(托管密钥) 支撑重试对账；actorRole 取自服务端授权决策（R5）。
- **仓储**：confirmNote/correctNote/listRevisions 事务实现；幂等键重放安全且带内容哈希一致性校验；原稿快照 revision0 与历史修订永不 UPDATE/DELETE（数据库触发器强制）（R2/R3/R6）。

## 实施侧已执行验证（供复核，不替代独立验证）

- 全量无库套件：46 文件 / **287 passed / 13 skipped**（基线 280 + 新增 7 用例；skip 为既有 PostgreSQL 预期配置）。
- typecheck PASS；定向 ESLint PASS；prettier 通过；git diff --check 干净；validate:work-items PASS。
- 新增测试覆盖：确认链路+审计双事件同 operationId+DOCTOR 归因、审计未配置 fail-closed 503 且零触达、护士确认 403 零触达、补正修订链与 SUCCEEDED 审计、缺 reasonCode 400 前置拒绝（不触达网关/存储）、重复确认 FAILED 终态、R6 修订链语义。

## 已知剩余风险（请复审确认可接受性）

1. 未做真实 Medplum/ERP 集成验证（证据上限 TESTED；与 ACI-0114 同边界）；
2. 确认/补正仅覆盖 Integration 服务端；Doctor Web 前端 UI 接入不在本切片（后续工作项）；
3. 迁移 0011 的真实 PostgreSQL 应用与角色/触发器行为验证尚未执行（ACI-0114 先例：作为所有者验收前置在受控环境执行）；
4. 工单 allowed_paths 在实施时扩展登记了 5 个必需关联文件（授权目录/端口/app.ts 等），已在工单内重封并说明。

## 请给出

1. ACI-0115 单项结论（状态机是否满足 R1–R6 冻结基线；显式确认动作是否为唯一转正路径；append-only 与 fail-closed 审计是否成立；是否存在越权范围扩展或红线违反）；
2. 是否达到所有者验收条件；
3. 验收前是否需要受控 PostgreSQL 迁移应用验证等附加前置。

## 边界提醒

远程推送仍未授权；delivery 合入需在 Manus 复审 PASS 后由 project_owner 签字执行。复审全程只读：不得修改文件、提交、推送或创建 PR。
