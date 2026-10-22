# ACI-0490 C2：浏览器 → 实际 Integration HTTP → 本地 PG 验收接线范围

状态：`DRAFT` / **设计 only**。Source `8d75c13febf851040df1f5a4c470cea1440b0ff6`（parent `f28b71f228a6cc30077d464ab76ad9d566d0715b`）。  
本文件**不授权**实现、启动、SQL、OIDC、医师/来源许可或 release；未来实现须经新 exact 独立核本 proposal。  
ACI0488 普通 3 + typeof-extra1、ACI0489 layout-extra1 **已耗尽**；本设计不得改业务/生产确认/鉴权/旧测试来续修。

## 0. 已证与未证（义务对齐）

| 链 | 状态 | 实际证据 |
| --- | --- | --- |
| C2 domain/store/HTTP/`clinicalGateProof` | 软件层已有 | VR048805 等；`routes/clinic-platform-source-adoptions*.ts`、`database/*clinical-scope-store.pg.test.ts`、`medication-candidates.test.ts` |
| 实际面板 390/desktop + 原键恢复 | 合成组件 PASS | VR048905；`e2e/fixtures/clinic-instruction-scope.tsx` **terminal mock `window.fetch`**，不落真实 HTTP/PG |
| **Browser UI → 真实 `buildApp` 路由 → 耐久 PG** | **NOT_VERIFIED_AS_ONE_CHAIN** | `C2-OBLIGATIONS.json`；`live.spec.ts` 只到工作台壳，未点映射/适用范围 |
| 真实源许可 / 医师医学签收 / V1·生产 | HUMAN_GATES / NOT_ACCEPTED | 不得用合成前提冒充 |

结论：0489 证明 **UI 控件与 pending 同键**；0488 证明 **路由信封与 PG CAS/审计**；二者**尚未同一次运行串起来**。

## 1. 最小可复用路径（选定）

**选定：test-only loopback lab = `buildApp` 真路由 + 真 PG store + 服务端合成医师 principal + 浏览器挂载未改生产面板（无 terminal mock）。**

对标已存在的药品导入浏览器 lab，**不要**另起 fake Fastify 或复制状态机：

| 复用件 | 路径 / 符号 | 用途 |
| --- | --- | --- |
| 真应用装配 | `services/integration/src/app.ts` `buildApp`；`registerClinicPlatformSourceAdoptionRoutes`（约 L816–828） | 注册真实 GET/POST mapping/scope |
| 真路由 | `routes/clinic-platform-source-adoptions.ts` L227–360+：`/instruction-origin-mappings`、`/instruction-clinical-scopes` | 信封、`clinicalSuggestionsEnabled: false`、医师门闸 |
| 真 PG 组合 store | `database/clinic-platform-source-adoption-store.ts` `PostgresClinicPlatformSourceAdoptionStore`（含 `clinicalScopes`） | 与 runtime 同实现族 |
| PG 迁移+种子模板 | `database/clinic-product-instruction-clinical-scope-store.pg.test.ts` L50–72 迁移列表 + INSERT 模式 | 新鲜 schema，禁复用旧 volume |
| 合成身份（显式非 OIDC） | `testing/synthetic-identity-fixtures.ts` `SyntheticVerifiedIdentityResolver` / `syntheticQualificationProjection`（PHYSICIAN） | **仅 test principal**；忽略请求伪造 |
| 监听样板 | `testing/live/serve-drug-import-lab.ts`：`buildApp` + `listen(127.0.0.1, port)` + 专用库约束 | 复制约束模式，换 C2 store/角色 |
| 面板（不改逻辑） | `InstructionOriginMappingPanel.tsx`；`DoctorTodayHome.tsx` L584–587 `aside.home-aside` | 控件/文案/pending 已由 0489 验证 |
| 前端 API | `clinic-api.ts` `get/decideClinicInstructionOriginMapping`、`get/decideClinicProductInstructionClinicalScope`；`fetch('/api'+path)` L722+ | 经 Vite 代理打到 lab |
| 浏览器驱动 | `docs/governance/ACI-0489-C2-RENDERED-BROWSER-RUNBOOK.md` 的 playwright-cli 流程；**禁止**为本链新加 `@playwright/test` 框架依赖 | 操作真实 select/button |
| 授权动作 | `authorization-actions.ts` L400–408：`PLATFORM_SOURCE_ADOPTION_READ/DECIDE` → DOCTOR+PHYSICIAN | nurse/admin 拒绝应用真服务断言 |

**明确不选：**

- 继续 0489 terminal mock 冒充实链。  
- `app.inject` 单独再跑一遍当“浏览器证据”。  
- 改生产 `server.ts`/`StaffAuthShell` 开后门。  
- 云端 `E2E_TARGET_URL` / `cloud-full-workflow.spec.ts`（外部目标，非本义务）。

**次选（更重，非最小）：** `e2e/live.spec.ts` + ACI0154/ACI0144 loopback OIDC lab 登录完整 `DoctorTodayHome`。可补“认证壳+aside 挂载”，但 **真实 OIDC 未跑则不得写进 PASS**；与 Path A 正交，不替代 PG 决策链。

## 2. 身份边界（必须写进证据标题）

| 层 | Path A（最小） | Path B（可选） |
| --- | --- | --- |
| 浏览器登录 UI / 外部 IdP | **不跑** | `live.spec.ts` + `OIDC_*` / `ACI0154_*` |
| Integration `principalResolver` | `SyntheticVerifiedIdentityResolver` 固定 DOCTOR+PHYSICIAN（或 nurse 负例进程） | 生产 verified OIDC resolver（仅 lab CA） |
| 宣称 | `SYNTHETIC_SERVER_PRINCIPAL` | `LOOPBACK_OIDC_LAB`（仍非生产医师签收） |

`SyntheticVerifiedIdentityResolver` 注释（fixtures L33–36）已声明忽略请求字段；**禁止**写成“已通过真实授权/OIDC”。

## 3. 未来 test-only 实现白名单（本设计不创建）

仅当后续 job 明确授权实现时，**最多**允许新增/改这些 **测试接线** 路径（生产业务/旧 VR 证据/行政仍保护）：

1. `services/integration/src/testing/live/serve-c2-instruction-scope-lab.ts` — 仿 `serve-drug-import-lab.ts`：校验专用 DB URL/库名/tenant/clinic、装配 `PostgresClinicPlatformSourceAdoptionStore` + 知识只读端口、医师合成 principal、`listen 127.0.0.1:3410`。  
2. `services/integration/src/testing/live/c2-instruction-scope-lab.seed.ts`（或同文件内）— 从 pg.test 抽出的 **显式合成** release/instruction/platform version/adoption eligible 种子；标题/URI 含 `假设`/`example.invalid`。  
3. `apps/doctor-web/e2e/fixtures/clinic-instruction-scope-live.html` + `clinic-instruction-scope-live.tsx` — **新**入口：挂载同一生产面板；**不**安装 terminal mock；依赖 Vite `/api` → lab。  
4. `apps/doctor-web/e2e/fixtures/vite.c2-instruction-scope-lab.config.ts` — **test-only** Vite：`host 127.0.0.1` `port 5190` `strictPort`，`proxy./api → http://127.0.0.1:3410`（rewrite 去 `/api`）；**不改**生产 `vite.config.ts` 默认 5173→3001。  
5. `docs/governance/ACI-0490-C2-API-BROWSER-VERIFICATION-RUNBOOK.md` — 命令/断言/关闭。  
6. 非密钥配置样例：`infra` 或 `testing/live/` 下 `c2-instruction-scope-lab.config.example.json`（仅 localhost URL、tenant/clinic、端口；**无**口令/token）。

**禁止白名单：** 改 `InstructionOriginMappingPanel.tsx` 确认逻辑、`clinic-api` 鉴权语义、`0089/0090` 迁移正文、`routes/*` 业务、`AI-ONDUTY`/`AI-HANDOFF`、0489 mock harness 回退为“假 PASS”。

## 4. 端口 / Run / 资源 / 关闭

| 项 | 值 |
| --- | --- |
| 源 | exact `8d75c13febf851040df1f5a4c470cea1440b0ff6`（实现前再冻新 successor） |
| Integration lab | `127.0.0.1:3410`（勿占 3401 药品 lab、勿占生产 `INTEGRATION_PORT`） |
| Vite UI | `127.0.0.1:5190`（勿占 5189 0489 mock、5173 默认） |
| PG | 仅 `127.0.0.1`/`localhost`；新库或每 run 新 `search_path` schema（同 pg.test L21–47）；env 名建议 `C2_INSTRUCTION_SCOPE_LAB_DATABASE_URL`（与 `CLINIC_PLATFORM_SOURCE_ADOPTION_TEST_DATABASE_URL` 可同机不同库） |
| `reuseExistingServer` | **false** |
| 提案窗口 | ≤30min；超时只停本 run 新建 PID |
| 资源 | RAM≥2GiB / C≥3 / D≥10；**新 clone E≥20**；当前作者机 E≈19.41 → **本设计阶段禁止建 clone**，只读现 checkout |
| 关闭 | 仅停本 run Vite+lab+专用 PG 连接；保留 `D:/Temp/ai-clinic-os-tests/aci0490-*`；不清理旧失败 fixture |

### 迁移前置（与 pg.test 对齐，一次施用到新 schema）

`0037`→`0048`→`0058`→`0059`→`0078`→`0081`–`0085`→`0087`–`0090`（见 `clinic-product-instruction-clinical-scope-store.pg.test.ts` L50–64）。  
缺迁移则 **停场景**，不改生产迁移。

### 合成租户 / 角色（显式）

- `tenantId` / `clinicId`：lab 固定如 `ten-c2-lab` / `cli-c2-lab`（须与种子行一致；前端 `VITE_CLINIC_TENANT_ID`/`VITE_CLINIC_ID` 同值，**仅 lab env**）。  
- 医师：`role=DOCTOR` + `qualification.type=PHYSICIAN` + `practitionerReference`。  
- 负例进程：同 lab 换 `NURSE`/`CLINIC_ADMIN` 或跨 clinic（对齐 `clinic-platform-source-adoptions.test.ts` L147–401）。  
- 来源/说明书：合成 APPROVED + adoption `effectiveForClinic`；**标注非真实源权**。

## 5. 有序命令草案（实现后由 Codex 执行；此处不跑）

```text
# preflight（无密钥）：源 SHA、空闲 3410/5190、PG 可达、E/RAM/C/D 门槛、无复用 volume
# 1) 建 schema + 迁移 + 种子（lab 脚本内或一次性 node）
# 2) NODE_ENV=test 启动 serve-c2-instruction-scope-lab.ts → 3410
# 3) vite --config e2e/fixtures/vite.c2-instruction-scope-lab.config.ts --host 127.0.0.1 --port 5190 --strictPort
# 4) playwright-cli open http://127.0.0.1:5190/e2e/fixtures/clinic-instruction-scope-live.html
# 5) 断言后 SIGTERM 仅本 lab/vite；写 rawhash manifest
```

## 6. 场景与断言（可执行；浏览器 vs 复用）

### 6.1 必须走浏览器 → 真 HTTP → PG（Path A）

1. **元数据加载**：选批次/说明书/平台版本；Network 见真实 `/v1/knowledge/releases`、`.../drug-instructions`、`.../product-instruction-versions`（若知识端口未接好 → **阻塞报告**，不改生产去 mock 冒充）。  
2. **Mapping CONFIRM/REVOKE**：UI 点击；POST 带 `Idempotency-Key`；PG `clinic_instruction_origin_mapping` revision/status + audit + `operation_receipt` 与响应 `decisionReceipt` 一致。  
3. **Scope CONFIRM/REVOKE**：权威快照字段与 POST body `expectedMappingRevision` / `expectedInstructionStructuredContentSha256` / reviewed* 一致；PG `clinic_product_instruction_clinical_scope*` 行与 audit/receipt。  
4. **跨目标原键**：UI A503（或断连模拟 OUTCOME_UNKNOWN）→ B409 → 回 A；浏览器记录的 A 两次 key+body 相同；**服务端**同 key 不双写成功决策（对齐 store CAS/收据）。  
5. **不可用/手工**：权威不完整或元数据 503 时 UI 阻断文案；无静默 POST。  
6. **权限**：nurse/admin lab 进程下 UI/HTTP 拒绝 DECIDE（403/业务码）；与 route 测试同门闸。

### 6.2 保持 inject/PG 复用（不仅为凑数重跑浏览器）

- **提交后丢响应 / 同键重放**：已有 `clinic-product-instruction-clinical-scope-store.pg.test.ts` 等；实链 run 可抽 1 条在同库复验，或引用 exact hash 适用性，**不**要求浏览器制造 TCP 半开。  
- **generation `clinicalGateProof` 持久化 + revoke/rebind/reconfirm 后 stale apply 拒绝**：`medication-candidates.test.ts`（约 L1048+、缺 proof apply、闸门）在 **同一 lab PG 决策之后** 用 `app.inject` 或同 `buildApp` 客户端跑；浏览器不强制点开方（避免 Encounter/患者写）。  
- **审计失败 fail-closed**：复用既有 generation audit 失败用例；标 `SOFTWARE_REUSE`。

### 6.3 每条边界标注 mock / 真

| 依赖 | Path A |
| --- | --- |
| Integration HTTP 路由 / PG mapping·scope | **真** |
| 服务端 principal | **合成**（非 OIDC） |
| 知识 release/instruction/platform 目录 | **真路由 + 合成种子**（非外部知识供应商） |
| Medplum/ERP/患者/签署/发药/财务 | **不调用** |
| ASR/LLM/embedding | **不调用** |
| 0489 terminal fetch | **禁止**出现在实链入口 |

## 7. 证据 / rawhash / 日志红线

绑定：Git exact、lab/vite 配置 SHA、迁移文件名列表、种子摘要（无密钥）、截图/trace、`correlationId`、Idempotency-Key、POST body（无 Authorization）、PG 查询结果摘要、startup/stopped PID 回执。  
普通日志与 trace：**禁止** bearer、cookie 全值、患者对象。  
失败：保留证据；不重试重启扩权。

## 8. 阻塞与缺陷报告规则

已知/可预期阻塞（发现则写路径，**本任务不修**）：

1. 知识 list 路由所需 repository 未在 lab `buildApp` 选项接齐 → 面板无法选批次（查 `registerKnowledgeReleaseRoutes` / `registerKnowledgeDrugInstructionRoutes` 选项）。  
2. 产品版本 list 依赖 platform/adoption 只读装配不完整。  
3. 真实 OIDC / `DoctorTodayHome` 全页未跑 → 不得声称认证 E2E。  
4. E&lt;20GiB → 不得新独立 clone 实现跑。  
5. 任何需改生产确认/鉴权才能“跑通”的缺口 → **停**，列 `file:line`，不借 0490 扩业务返修额度。

## 9. 宣称边界（强制）

- 本 md：**设计**，NOT_RUN 实现/浏览器/SQL/OIDC。  
- 未来 Path A PASS：最多 `CONNECTED_TRANSPORT_SYNTHETIC_PRINCIPAL_LOCAL_PG`。  
- **不是** full clinical E2E、真实源许可、医师医学行为、C2 临床激活、W12/W13/V1、生产验收。
