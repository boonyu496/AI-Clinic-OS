# ACI-0295 / VR-029509 技术复核续报

- 时间：2026-09-30 18:08 +08:00；复核执行：`codex@host`。
- **技术结论：FAIL / REQUEST_CHANGES**，仅针对可检出的 R9 对象 `65ec0dc26caabc12d2d1980db744ddeed8e75997`（Parent `99f14bedb4f4b7ea5b891c7541a26f1e925f02bd`）。原派单对象 `65ec0dc25e2197170a4a8aa5e1c070a7b483ba56` 仍不可取得；原 `ACI-0295-VR-029509.md/json` 的 `BLOCKED` 记录原样保留。
- 用户明确要求接续 Cursor 的复核。`codex@host` 参与过 R9 所含部分返修；本续报只记录可复算的对抗性失败，不是非实施者独立 PASS 或项目所有者验收。ACI-0295 保持 `AWAITING_VALIDATION`，`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 不变。
- 隔离目录：`C:\Users\陈雨\.codex\worktrees\aci-0295-vr-029509-codex\Clinic Management System`，检出时和复核结束时为干净 detached HEAD。候选业务代码未改。

## 固定合同矩阵 OPS-295-00 至 OPS-295-06

| ID | 结论 | 证据等级与结果 |
| --- | --- | --- |
| OPS-295-00 | PASS（针对续作 SHA）；原派单 SHA 仍 BLOCKED | exact HEAD/Parent、detached clean、`git diff --check`；AgentOutput `changed_paths` 与 61 条 Git 路径相同；WorkItem、TaskRequest、AgentOutput 按去根 `integrity_sha256` 后保留键序的紧凑 JSON 自哈希 3/3；受控变更 JSON 的 `repo://` 引用原始字节 SHA-256 30/30。 |
| OPS-295-01 | 模拟级 PASS；真实 PostgreSQL UNVERIFIED | Integration 全量回归覆盖范围锁与周期；未运行物理迁移、双连接竞争或重启恢复。 |
| OPS-295-02 | 模拟级 PASS；真实审计原子性 UNVERIFIED | Integration 回归通过；未对真实 PostgreSQL 注入审计失败或 COMMIT 回执丢失。 |
| OPS-295-03 | **FAIL** | 正式源读取键与本地定位键不一致，三类纸单正常正路径不可达；正式 Sales Invoice 未建立患者绑定。见 F1、F2。 |
| OPS-295-04 | **FAIL** | 生产正式读口不提供 `readResolutionFact`，更正、作废、拒绝覆盖的差异处置均无法取得已提交证明。见 F3。 |
| OPS-295-05 | 组件模拟 PASS；真实浏览器/打印 UNVERIFIED | Doctor Web 54 文件、287 测试通过；未做真实浏览器打印、键盘、缩放和纸张控制演练。 |
| OPS-295-06 | 静态/本地门禁 PASS；真实外部集成 UNVERIFIED | frozen install、Integration 214 文件通过/14 跳过（1614 测试通过/36 跳过）、工作区 typecheck、定向 ESLint/Prettier、治理四检通过。无真实 FHIR/ERP/OIDC/PostgreSQL 证据。 |

## F1 · P0：本地定位键与正式源资源键不一致，正常正路径不可达

**定位和触发。** `default-authoritative-reconciliation-verifier.ts:383-386` 用 `electronicReferenceId` 作为处方草稿的 `encounterId`；`mapped-formal-paper-evidence-reader.ts:121-124` 将同一字符串作为正式 `MedicationRequest` ID 读取。收费在前者 `:489-492` 用该字符串查询本地 `BillingCharge` ID，后者 `:164-166` 将其作为 ERP Sales Invoice `name`；而 `durable-erp-billing-provider.ts:237-243` 将真实 ERP ID 另存于 `providerReference`。发药在前者 `:608-631` 将该字符串作为 `encounterId`，后者 `:270-286` 将其解释为 Stock Entry 或 MedicationDispense ID。生产装配在 `server.ts:290,416-417` 将这两个组件直接组合，没有 ID 转换或受控映射。

**独立证据。** 仓库现有“成功”测试在 `default-authoritative-reconciliation-verifier.test.ts:393-400,564-571,662-669` 使用 `enc-rx-valid`、`chg-formal-1`、`enc-disp-1` 查询本地源，同时通过自定义 `formalEvidenceReader` 直接返回另外的正式回执；它没有执行生产 `MappedFormalPaperEvidenceReader`。以只读内存源提供 `ACC-SINV-1` 发票的独立 `tsx` 探针中，同一 reader 对本地键 `chg-1` 返回 `NO_FACT`，对正式键 `ACC-SINV-1` 返回 `erp:SalesInvoice/ACC-SINV-1`。正常业务键进入正式源读取时将查无资源，保持差异，五类纸单至少三类无法形成完整可用的正路径。

**最小修复及复验。** 定义每种纸单的本地定位键与正式资源 ID 的显式、租户诊所患者范围内的映射，读取时核对映射版本及同一操作/患者/资源；不要把一条字符串同时充当两类 ID。使用生产组合根和真实形态的 `enc-*`、`chg-*`、`ACC-SINV-*`、MedicationRequest、Stock Entry ID 做处方/收费/发药三条正例及错映射、缺映射、跨范围负例；所有正例必须取得正式只读凭证，负例保持差异。

## F2 · P0：正式收费凭证未验证患者归属

**定位和触发。** `mapped-formal-paper-evidence-reader.ts:164-212` 对 Sales Invoice 只查 `docstatus`、币种、租户/诊所、映射版本、金额和明细；没有读取或校验 `customer` 与 `patientIdentifier` 的映射。`fact()` 在 `:291-312` 直接把调用者提供的 `patientIdentifier` 放入“正式事实”。对应正式 reader 单测 `mapped-formal-paper-evidence-reader.test.ts:166-211` 的发票夹具甚至没有 `customer` 字段仍获得正式 fact。生产写入的 `customerCode` 来自诊所映射（`durable-erp-billing-provider.ts:227`），不能直接等同 FHIR Patient ID。

**独立复现与后果。** 同一个没有 `customer` 字段的已提交发票，在只读内存源 `tsx` 探针中分别用 `pat-1` 与 `pat-2` 调用，均返回同一 `erp:SalesInvoice/ACC-SINV-1`，而 fact 的 `patientIdentifier` 分别被填成调用者提供的值。若只修 F1 的 ID 转换，同诊所另一患者或无明确患者绑定、金额项目相同的 Sales Invoice 可能被包装为当前纸单患者的正式 fact。本地收费投影患者检查不能替代正式凭证与该患者的受控操作映射。使用不可由调用者自报的本地过账操作记录，把 Patient、Charge、ERP customer/发票及操作键绑定并回读；缺映射或患者不同 fail-closed。补同诊所双患者同金额、无 customer、错 customer、错发票操作键和正确绑定的正负例。

## F3 · P0：差异处置没有正式证明正路径

`default-authoritative-reconciliation-verifier.ts:766-772` 要求 `formalEvidenceReader.readResolutionFact`，否则返回 `FORMAL_RESOLUTION_READBACK_UNCONFIGURED`。生产 `createMedplumErpFormalPaperEvidenceReader` 返回的 `MappedFormalPaperEvidenceReader` 只实现 `readPaperFact`；其单测 `mapped-formal-paper-evidence-reader.test.ts:250-261` 明确断言 `readResolutionFact` 为 `undefined`。因此即使本地更正资源、作废理由或裁决理由均存在，正式服务也不能验证已提交的更正因果链、适格独立裁决和纸张控制事件，差异无法合法进入 `RESOLVED`，会签与 release 无正路径。

最小修复是在经所有者批准的每类处置合同下实现可回读的正式更正操作、版本链与已提交审计/纸张控制证明，按原操作键、患者、范围和适格决策人核对；未决或缺证明继续 fail-closed。补真实装配的三类处置正例，以及自填理由、无外部事件、同人自批、审计失败、前后版本不变等负例。

## 边界和交接

本轮没有访问真实患者、Medplum、ERPNext、OIDC 或生产环境，也没有迁移/写入正式业务数据。数据归属未修改；上述 F1–F3 影响纸单核对与停写解除的可用性和身份安全。请实施方一次修复三项，冻结新 Candidate 完整 SHA、Parent、`changed_paths` 与引用哈希；由未参与实施的其他 AI 在独立干净 detached 树重跑 OPS-295-00 至 OPS-295-06。原派单 SHA 仍须由所有者纠正或发布，不能以近似 SHA 追认。
