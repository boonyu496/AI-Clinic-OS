# 项目完成度与生产上线准备度汇总评估报告

- 评估日期：2026-09-19
- 当前分支 / SHA：`main` / `f234ad2a523a6ce5fb51a25a2a534af7e8ea3baa`
- 评估状态：`ASSESSMENT / GO_LIVE_WITHHELD`
- 证据范围：三份独立评估报告、当前仓库与治理账本、2026-09-19 当前命令实测
- 安全边界：未读取密钥、未连接真实患者数据、未部署、未推送、未改生产 DNS

## 先说结论

1. 当前**不可以给真实诊所使用，也不可以开始真实患者试点**。
2. 当前最接近完成的是合成环境下的 P0 软件主路径和用药安全软件切片；它们最高只能称为 `TESTED`，不能称为真实集成、端到端或生产就绪。
3. 三个最大阻塞是：发布候选质量门禁未全绿；成都生产平台、生产身份和真实 FHIR/ERP 边界未装配验证；现场、恢复、培训、观察期及第 13.1/13.2 节人类签字未完成。
4. 当前实测仍有 Doctor Web 1 项失败、Integration 1 项失败、lint 9 个错误和全仓格式检查失败；因此还没有可冻结的绿色发布候选。
5. 治理检查、类型检查和构建通过；上线决策脚本也正常工作，但它明确返回 `SYNTHETIC_TEST_ONLY`、`blockedCount=12`，并拒绝声明试点或生产就绪。
6. `clinic-preview.boonai.cn` 只能作为合成预览证据；本轮没有重新登录云主机验证，更不能把它升级为正式生产。
7. AI 不得代替医生确认病历、诊断、处方或签方，也不得代替发药核验、收费/库存对账、临床规则会签或上线签字。
8. 项目下一阶段应停止扩展产品功能，进入“质量收口 → 冻结发布候选 → 受控生产装配 → 现场门禁 → 试点观察 → 正式签字”的上线轨道。

## 1. 一页判断

| 项目             | 当前结论                                                 |
| ---------------- | -------------------------------------------------------- |
| 总体状态         | 软件切片较完整；质量与生产门禁未关闭                     |
| 是否允许真实患者 | 不允许                                                   |
| 是否允许受控试点 | 不允许；第 13.1 节未签，D-07 为 `PILOT_NOT_NOW`          |
| 是否允许正式生产 | 不允许                                                   |
| 软件证据上限     | `TESTED`，且当前全量质量门禁仍失败                       |
| 真实集成状态     | 未验证真实 Medplum/FHIR、ERPNext/Marley、生产 OIDC/TOTP  |
| 生产运行状态     | `realPlatforms=NOT_PROVISIONED`，`productionReady=false` |
| 最终决策         | `GO_LIVE_WITHHELD`                                       |

不使用“完成了多少百分比”。当前仓库没有可信、稳定的功能分母，百分比会掩盖生产门禁仍未关闭这一事实。

## 2. 三份报告的合并与取舍

三份报告对以下事实一致：真实患者和生产上线均不允许；软件切片不等于真实闭环；生产身份、真实平台、恢复、现场设备、培训和人类签字均未完成；Doctor Web 与格式检查存在失败。

报告之间的差异按“当前单独复跑结果优先于同日旧输出”的原则处理：

| 分歧                                     | 汇总结论                                                                                                                                                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Integration 是通过、3 项失败还是超时失败 | 当前单独复跑为 202 个文件通过、15 个跳过、1 个文件失败；1422 项通过、36 项跳过、1 项失败。失败为 `aci0243-synthetic-closed-loop.test.ts` 的 `candidate.selectable` 断言。以此为当前事实。                                              |
| Doctor Web 失败数量                      | 当前单独复跑为 46 个文件通过、1 个文件失败；255 项通过、1 项失败。失败为 `CrossPanelDraftLock.test.tsx` 的预期文案与实际失败关闭文案不一致。                                                                                           |
| T-09 是否全绿                            | 历史输出互相冲突；本轮未把 T-09 重新认定为通过。它不是生产故障注入证据。                                                                                                                                                               |
| 第一步是修测试还是先确认上线轨道         | 人类第一步：项目所有者确认停止新增功能并只做上线轨道。技术第一步：修复当前质量失败，取得干净、可复现、全绿的发布候选。两者不能互相替代。                                                                                               |
| ACI-0238～0246 是否已验收                | 当前工单和所有者验收文件为 `ACCEPTED`，合入授权明确写着 `production_enablement=WITHHELD`。这是软件切片验收，不是生产启用。ACI-0246 的旧 source catalog / 准入矩阵元数据仍有 `VALIDATED_CANDIDATE`、`UNSIGNED` 字样，冻结发布前应对账。 |

## 3. 当前实际完成度

| 能力                     | 当前状态        | 已有证据                                            | 仍缺少                                                            | 风险 |
| ------------------------ | --------------- | --------------------------------------------------- | ----------------------------------------------------------------- | ---- |
| 患者搜索、人工确认、建档 | 部分具备        | 服务端权限、诊所范围、人工确认和审计路径有代码/测试 | 真实 FHIR、生产身份、现场同名患者演练                             | 高   |
| Quick Visit / Encounter  | 部分具备        | 可不依赖预约，路由与合成测试存在                    | 真实 FHIR、生产数据库、现场流程                                   | 高   |
| 病历、诊断、处方草稿     | 软件切片已实现  | AI 草稿、版本和医生确认门禁存在                     | 真实 FHIR、生产资格、补正与恢复验证                               | 极高 |
| Safety Engine / 签方     | 软件切片已实现  | 确定性规则、失败关闭、医生显式签方边界存在          | 许可清单、规则会签、生产身份与临床验证                            | 极高 |
| 收费、退款               | 部分具备        | 服务/测试和经营事实源边界存在                       | 真实 ERP、并发、断网、日终对账                                    | 高   |
| 发药、FEFO、库存过账     | 部分具备        | 二次核验、批次/效期、幂等和对账切片存在             | 真实 ERP、真实批次、扫码/打印、现场对账                           | 极高 |
| AI / 知识 / ASR          | 部分具备        | 草稿、来源、降级和 Provider 接口存在                | 生产 Provider、许可、告知、留存、低置信度真实验证                 | 极高 |
| 身份、权限、审计         | 部分具备        | 服务端角色、资格、scope 和审计失败关闭有测试        | 生产 OIDC/TOTP、会话撤销、append-only 审计                        | 极高 |
| 监控、告警、备份、恢复   | 仅策略/合成证据 | 自检脚本和 DRAFT 文档存在                           | 成都生产告警、上海 COS/KMS 备份、RPO/RTO 实测与恢复对账           | 极高 |
| 打印、扫码、无障碍       | 未验证现场      | 设备无关策略与通用打印/HID 路径存在                 | 真机走查、大字、纸质连续性、医生签字                              | 高   |
| 培训、试点、正式上线     | 未开始          | 培训/监控/回退模板存在                              | 真人培训、第 13.1 签字、至少 5 个连续工作日观察、第 13.2 三方签字 | 极高 |

## 4. 当前质量与发布证据

### 已通过

- `validate:agent-governance`：PASS。
- `validate:work-items`：PASS。
- `validate:handoffs`：PASS，119 个任务。
- `scan:sensitive-logs`：PASS。
- `typecheck`：4 个工作区范围通过。
- `build`：Integration 和 Doctor Web 通过；Doctor Web 有大于 500 kB 的 chunk 警告。
- `test:go-live-decision`：脚本通过，但结论是 `TESTED / SYNTHETIC_TEST_ONLY`，12 项阻断，明确不声明 `CONTROLLED_PILOT_READY`、`INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

### 当前失败

- Doctor Web：255 passed / 1 failed；失败是 `CrossPanelDraftLock` 测试断言与界面文案不一致。实际界面仍保持失败关闭，不能因此把测试失败忽略。
- Integration：1422 passed / 1 failed / 36 skipped；失败是 ACI-0243 合成闭环在库存/价格 spy 存在时对候选可选性的断言。
- Lint：9 errors；包括未使用参数/导入和显式 `any`。
- `format:check`：失败；大量历史文件未格式化，且 `infra/docker/cloud-test/dex-web/templates/footer.html` 有 HTML 结构解析错误。
- 根 `verify`：本轮未再次运行；因为它必然在上述已复现的门禁处失败，不能记为通过。

### 未验证

- 真实 Medplum/FHIR、ERPNext/Marley。
- 生产 OIDC/TOTP、资格、会话撤销和生产密钥生命周期。
- 成都生产 PostgreSQL、对象存储、Redis、审计、告警和上海异地恢复。
- 登录后的真实浏览器 P0 全流程、真实打印机/标签机/扫码枪和现场无障碍。
- 真实患者、真实试点、生产 DNS 和正式上线。

## 5. 上线前剩余步骤与正确顺序

### G0：由项目所有者冻结方向

1. 明确接受 `GO_LIVE_WITHHELD`，停止新增产品功能，只做上线收口。
2. 明确当前工作只能准备候选与生产装配工单，不授权真实患者、生产 DNS、push 或部署。
3. 由本诊所医生确认正式处方打印继续使用 `d05-rx-print-v1`，还是批准 `d05-rx-print-v2` 成为新冻结版本。

完成证据：书面决定、适用范围和授权边界；不能由 AI 代签。

### G1：形成绿色、可复现的发布候选

1. 修复 Doctor Web 1 项失败、Integration 1 项失败、lint 9 个错误和格式/Dex 模板问题。
2. 重新运行根 `verify`，并把通过结果绑定到精确 commit SHA。
3. 对账 ACI-0246 当前 `ACCEPTED` 状态与旧准入矩阵/source catalog 的陈旧字段。
4. 冻结发布 SHA、迁移清单、镜像摘要、SBOM、回滚入口和 T-10 供应链证据。
5. 由非实施者按精确 SHA 独立复核；项目所有者再决定是否接受候选。

完成证据：干净工作树、全量门禁通过、不可变 SHA/摘要、独立 ValidationReport、所有者 acceptance。此时仍不是生产就绪。

### G2：受控装配生产环境，仍不接真实患者

1. 另开受控工单，按 T-06 在成都装配生产平台；禁止把北京预览主机升级为生产。
2. 落地 T-01 生产 OIDC/TOTP、员工资格、最小权限、会话撤销和密钥轮换。
3. 只用合成数据验证真实 Medplum/FHIR 与 ERPNext/Marley 的认证、幂等、超时后成功、重试、对账和人工处理路径。
4. 在生产拓扑装配 append-only 审计和最小 tenant/clinic onboarding。

完成证据：生产环境清单、配置与密钥责任人、真实边界验证记录、越权 E2E、失败关闭和对账记录。不得包含真实患者。

### G3：关闭运行与恢复门禁

1. 装配 T-04 告警、值守、升级和演练。
2. 装配 T-05 上海异地加密备份；实测恢复、RPO/RTO 和分系统对账。
3. 完成药品说明书许可清单 K1；若试点不用 L4 候选，则书面保持功能关闭。中药和跨药种规则未会签时继续关闭/弃答。
4. 完成临床数据处理、隐私、录音/ASR 告知和剩余风险批准。

### G4：关闭诊所现场门禁

1. 完成 T-08 打印、标签、HID 扫码、大字、断网和纸质连续性走查。
2. 完成真人培训、停写/恢复桌面演练和恢复后的人工补录/对账。
3. 至少一名目标医生和相应诊所人员签署现场证据。

### G5：受控真实试点

1. 只有第 13.1 节全部人类签字后，才能按最小范围开始真实试点。
2. 空库试点至少 5 个连续工作日并覆盖一次门诊高峰。
3. 每日对账审计、库存和财务；出现 P0 后停止并在修复复验后重新计时。

### G6：正式生产

1. 观察完成、P0 清零、恢复/对账成功、培训完成且风险书面接受后，诊所负责人、临床负责人、技术/安全负责人共同签第 13.2 节。
2. 生产 DNS 切换必须有单独授权、回滚步骤和当班观察；不能由 AI 自动执行。

## 6. 必须由人类决定的事项

- 项目所有者：是否停止新增功能并授权上线轨道；发布候选 acceptance；生产装配、push、部署、DNS 和最终风险接受。
- 本诊所医生：处方打印 v1/v2；药品说明书和中药/跨药种规则会签；临床流程、现场设备和试点签字。
- 运维/安全：生产拓扑、密钥、身份、告警、备份恢复、切流和回退。
- 诊所人员：培训、纸质连续性、现场设备、日常对账和试点观察。

AI 可以准备清单、运行非破坏性检查、生成工单草案和指出下一步，但不能代替上述签字或把缺失证据写成“已完成”。

## 7. 当前资料冲突与收口要求

1. 交付计划早期快照仍把部分现有软件路径写成未实现；当前代码和工单显示软件切片已存在。保留门禁章节为权威，冻结候选前修订或标注旧快照。
2. `NEXT-TASK-ROADMAP.md`、项目进度清单和部分 source catalog 的状态落后于当前工单 JSON；工单与审批文件优先，但必须在发布候选内对账。
3. D-05 冻结的是 `d05-rx-print-v1`，运行时代码是 `d05-rx-print-v2`；在医生确认前不得把 v2 当正式政策。
4. D-06A/D-06B 的制度方向已经冻结，但上线策略仍显示现场门禁未关闭；这是“制度已决定、实施证据未完成”，不等于可以上线。
5. 同日历史报告的测试数量不一致；本报告使用当前、单独执行的结果，不把并发超时或更早输出升级为现状。

## 8. 最终上线判断

**`GO_LIVE_WITHHELD`**。

当前第一件人类动作是：项目所有者确认停止新增功能并只做上线轨道。当前第一件技术动作是：修复已复现的测试、lint 和格式失败，获得绑定精确 SHA 的绿色发布候选。两者完成前，不应装作已经进入生产部署阶段。

## 9. 证据附录

### 当前仓库事实

- `main` 位于 `f234ad2a523a6ce5fb51a25a2a534af7e8ea3baa`，相对 `origin/main` ahead 55 / behind 0。
- 共享工作树在评估前已经有未提交修改和未跟踪报告；这些既有改动不是本报告自动归因的候选。
- `AI-ONDUTY.md` 为 `FREE`，并明确保留生产环境、K1、中药会签、Doctor Web 与格式门禁风险。

### 本轮实际运行

| 命令                                                     | 结果                                         |
| -------------------------------------------------------- | -------------------------------------------- |
| `corepack pnpm validate:agent-governance`                | PASS                                         |
| `corepack pnpm validate:work-items`                      | PASS                                         |
| `corepack pnpm validate:handoffs`                        | PASS，tasks=119                              |
| `corepack pnpm scan:sensitive-logs`                      | PASS                                         |
| `corepack pnpm test:go-live-decision`                    | PASS；`SYNTHETIC_TEST_ONLY`；blockedCount=12 |
| `corepack pnpm typecheck`                                | PASS                                         |
| `corepack pnpm build`                                    | PASS；Doctor Web chunk size warning          |
| `corepack pnpm --filter @ai-clinic/doctor-web run test`  | FAIL；255 passed / 1 failed                  |
| `corepack pnpm --filter @ai-clinic/integration run test` | FAIL；1422 passed / 1 failed / 36 skipped    |
| `corepack pnpm lint`                                     | FAIL；9 errors                               |
| `corepack pnpm format:check`                             | FAIL；格式债务 + Dex `footer.html` 结构错误  |

### 关键证据路径

- `AGENTS.md`
- `AI-ONDUTY.md`
- `AI-HANDOFF.md`
- `docs/README.md`
- `AI-CLINIC-OS-CLINIC-DELIVERY-PLAN-12-16-WEEKS.md`
- `docs/20-GO-LIVE-ROLLBACK.md`
- `docs/governance/HUMAN-DECISION-PACK-D01-D02-D04.md`
- `infra/operations/go-live-decision/go-live-decision-policy.json`
- `.agents/work-items/ACI-0246.json`
- `.agents/work-items/evidence/ACI-0246-p1-enablement-matrix.md`
- `.agents/work-items/evidence/ACI-0242-k1-publish-list.json`
