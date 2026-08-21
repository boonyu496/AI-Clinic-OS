# AI Clinic OS — Stage 02 WP-02

# Clinical Note Draft Workflow Execution Report

- **Status:** `COMPLETED_WITH_SCOPE_LIMITS`
- **Approved scope:** Clinical Note Draft Workflow vertical slice
- **Baseline HEAD (C0):** `f6a13f94563429436270f17234be5122dae77071`
- **Final implementation commit:** `962f5ce914b3a2e7c7aa0ebc280ced76ac0316f5`
- **Validation data:** synthetic fixtures and controlled test doubles only
- **Production deployment:** Not performed

> WP-02 已完成批准范围内的 Clinical Note Draft vertical slice，并在此停止。未进入下一 WP，未实施 IAM、OIDC、JWT、登录、生产身份、真实患者数据、FHIR formal publication、正式诊断、处方安全引擎、发药、库存、收费或 ERPNext/Marley 变更。

## 1. Validation summary

本次实现保留了既有的 Resolver → `AuthorizationService` → resource scope validation → Repository 顺序。Note Draft 仍然是工作层对象，不是正式临床记录；服务器输出现在显式携带 `reviewState: not_submitted`、`formalState: blocked` 和手工 provenance。客户端无法通过 body 注入 `final`、`review` 或其他未知状态字段。

| 目标                               | 结果                                                                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Note Draft save                    | PASS；复用已有幂等保存和 version 1 创建路径                                                                                             |
| Note Draft restore                 | PASS；继续按 tenant/clinic/encounter/patient scope 查询并记录 view audit                                                                |
| Optimistic version conflict        | PASS；缺 expected version 或旧版本返回 409，不覆盖服务器内容                                                                            |
| Duplicate/idempotency              | PASS；同 key 同内容重放原结果，不重复写 audit；同 key 不同内容返回 409                                                                  |
| Draft / Review boundary            | PASS（安全边界）；保存结果明确为 `draft` + `not_submitted`，正式状态为 `blocked`；本切片不开放 review transition 或 formal confirmation |
| Provenance metadata                | PASS；服务端从 author、content hash、updatedAt 生成最小 manual provenance                                                               |
| Audit evidence                     | PASS（现有边界增强）；save/view audit 保留，provenance content hash 可关联，临床正文不进入 audit values                                 |
| Authorization boundary             | PASS；拒绝请求在 encounter/repository 操作前终止                                                                                        |
| Prescription safety                | PASS；本切片未改变 `NOT_AVAILABLE`/blocked 状态                                                                                         |
| Patient confirmation and isolation | PASS；未修改患者匹配、人工确认或 tenant/clinic/patient/encounter isolation                                                              |

## 2. Changed files

本次仅修改以下四个目标文件，未修改 doctor-web、migration、schema、production configuration 或外部平台集成：

| 文件                                                                  | 变更                                                                                                                     |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `services/integration/src/domain/clinical-note.ts`                    | 增加 `NoteDraftStatus`、`NoteReviewState`、`NoteDraftProvenance`，并使输入 schema 使用 strict object，拒绝客户端状态注入 |
| `services/integration/src/database/encounter-note-repository.ts`      | 将 repository result 映射为显式 draft/review/formal 状态和最小 manual provenance                                         |
| `services/integration/src/database/encounter-note-repository.test.ts` | 增加 provenance、review/formal boundary 断言                                                                             |
| `services/integration/src/routes/clinical-notes.test.ts`              | 更新 synthetic fixtures，增加 draft metadata、客户端 final/review 注入拒绝测试                                           |

`services/integration/src/routes/clinical-notes.ts` 未修改，因为现有 Resolver → AuthorizationService → Encounter resource → Repository 顺序已经满足批准安全要求，且新增的 strict input/provenance response 不需要扩大路由实现。

## 3. Commit strategy and commits

| 阶段  | Commit                                     | 内容                                                                     |
| ----- | ------------------------------------------ | ------------------------------------------------------------------------ |
| C0    | `f6a13f94563429436270f17234be5122dae77071` | baseline HEAD；工作区既有 untracked 修改已记录并保留                     |
| C1    | `8e1fe1a1c612004c145e2a110b4c8604c0f27289` | Note Draft domain contract、显式 review/formal boundary、provenance type |
| C2    | `784569028af9b06e47639e96729e07b420edca8c` | Repository provenance mapping 与测试断言                                 |
| C3/C4 | `962f5ce914b3a2e7c7aa0ebc280ced76ac0316f5` | strict API input boundary、synthetic API regression tests                |

所有提交只暂存批准范围内的目标文件；无关工作区修改未被 reset、clean、删除或覆盖。

## 4. Test results

| 命令                                                                                                             | 结果                          |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `corepack pnpm exec vitest run src/routes/clinical-notes.test.ts src/database/encounter-note-repository.test.ts` | PASS：2 files，14 tests       |
| `corepack pnpm exec tsc --noEmit`                                                                                | PASS                          |
| `corepack pnpm test`                                                                                             | PASS：16 test files，89 tests |

全量回归覆盖既有 authorization、identity foundation、runtime app/readiness、clinical gateway、doctor workspace 和 note draft repository/API tests。未执行 production deployment、真实数据库迁移或真实患者 E2E。

## 5. Security boundary verification

### Resolver and authorization order

Note Draft GET/PUT 继续先解析 server-side principal，再由 `AuthorizationService` 对 action 和 resource scope 作最终决定，之后才读取 Encounter 或执行 repository 操作。已有 negative tests 证明 non-doctor、缺 physician qualification、trusted scope 与 request scope 不一致时会返回拒绝，并且 gateway/repository 不会被调用。

### Draft cannot become final

`EncounterNoteDraft.status` 仍只有 `draft`；响应额外表达 `reviewState: not_submitted` 和 `formalState: blocked`。输入 schema 使用 strict object，客户端提交 `status: final` 或 `reviewState: submitted` 会得到 `VALIDATION_ERROR`，不会被保存，也不会触发 repository write。正式签署、正式诊断、正式处方和发药仍不可达。

### Provenance and audit minimization

Provenance 只包含 `sourceType: manual`、server-attributed author、content hash 和 updatedAt。Audit 继续写入 event type、actor、scope、note/version、correlation、idempotency hash 和 content hash；测试确认临床正文不进入 audit values。原始患者对象、凭据、token、secret 和完整临床日志不在本切片新增。

### Isolation and idempotency

Repository 查询和更新继续使用 tenant、clinic、encounter、patient scope；idempotency key 绑定 scope 和 encounter。相同 key/相同内容安全重放；相同 key/不同内容返回冲突。错误版本不会覆盖服务器版本。

## 6. Scope compliance

| 约束                                      | 结果                             |
| ----------------------------------------- | -------------------------------- |
| AI 仅 decision support                    | 保持；没有 AI 自动确认或正式发布 |
| Draft != Final                            | 保持；正式状态明确 blocked       |
| Formal clinical signing blocked           | 保持                             |
| Prescription Safety `NOT_AVAILABLE`       | 保持；没有安全引擎或执行路径     |
| AuthorizationService final ALLOW/DENY     | 保持                             |
| Patient confirmation human controlled     | 未修改                           |
| Tenant/clinic/patient/encounter isolation | 保持并通过回归                   |
| No IAM/OIDC/JWT/Login changes             | 满足                             |
| No migration/schema/production config     | 满足                             |
| No real data/deployment/FHIR publication  | 满足                             |
| No large refactor/new microservice        | 满足                             |

## 7. Known limitations

第一，本切片只实现了安全的 Draft/Review **边界表达**，即草稿明确保持 `not_submitted`，并没有实现实际的 `IN_REVIEW` 持久化状态或 review transition endpoint。原因是现有 migration 将 status 限定为 `draft`，而批准范围禁止新增或执行 migration；擅自引入持久化 review 状态会违反数据迁移门禁。

第二，provenance 当前是最小 manual provenance，由现有 author/content hash/time 推导；AI model、prompt、knowledge snapshot、evidence span 和 clinician action 需要后续 AI working-layer contract 单独批准，不能在本切片伪造。

第三，浏览器端 Manual Note Draft Save 和 Refresh Restore 的 Stage 01 Demo Freeze 正向证据此前仍受 browser blocker 影响。本次提供了后端 contract 和自动化 synthetic regression，不将其描述为完整 Browser E2E 闭环。

第四，未执行真实 Medplum/FHIR、生产审计存储、真实部署、故障演练、合规评估或真实临床安全评估。

## 8. Remaining risks

| 风险                          | 严重度 | 后续要求                                                              |
| ----------------------------- | ------ | --------------------------------------------------------------------- |
| Review state 尚未持久化       | High   | 另行批准 migration/schema 或采用已批准的 working-layer store 后再实现 |
| 正式发布/签署边界尚未生产验证 | High   | 单独 clinical safety、authorization、audit 和 FHIR contract gate      |
| 处方安全能力仍不可用          | High   | Safety Engine 完成并独立验证前保持 `NOT_AVAILABLE`                    |
| Browser E2E 未闭环            | Medium | 恢复浏览器环境后重新执行 save/restore 证据                            |
| 生产审计、恢复和运维未演练    | High   | 独立 production readiness work package                                |
| 真实平台集成未验证            | High   | 仅在取得外部平台和生产数据治理批准后执行                              |

## 9. Stop condition

WP-02 Clinical Note Draft Workflow vertical slice 已完成批准范围内的代码与回归验证。当前停止，不进入下一 WP，不进入 Production Identity Implementation，不执行迁移或生产部署，等待架构复审。

## References

[1]: ./AI_CLINIC_OS_STAGE02_WP02_EXECUTION_PLAN.md "WP-02 Execution Plan"
[2]: ./AI_CLINIC_OS_STAGE02_WP02_IMPLEMENTATION_PLAN.md "WP-02 Architecture Plan"
[3]: ./AI_CLINIC_OS_STAGE01C_DEMO_FREEZE_FINAL_ASSESSMENT.md "Stage 01C Demo Freeze Final Assessment"
[4]: ./docs/07-AI-CLINICAL-SAFETY.md "AI Clinical Safety Policy"
[5]: ./docs/10-AUDIT-SPEC.md "Audit Baseline Specification"
[6]: ./AGENTS.md "AI Clinic OS Repository Constitution"
