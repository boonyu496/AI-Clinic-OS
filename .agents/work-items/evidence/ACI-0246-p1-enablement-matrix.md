# ACI-0246 P1 现场与生产准入矩阵

- Work item：ACI-0246
- 编制：2026-09-19 `cursor@host`
- 对照：本候选内 `docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md` 第 10 节 P1 / Phase 6；交付计划 T-01～T-10 与第 13.1/13.2 节
- 不对照：31 计划正文第 13.1/13.2 节（提出器 / 目录对齐）
- 来源冻结：`.agents/work-items/evidence/ACI-0246-p1-source-catalog.json`；检查 `node .agents/work-items/evidence/check-aci0246-p1-sources.mjs`
- 总状态：`SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`
- `PRODUCTION-READY`：false
- `CONTROLLED_PILOT_READY`：false
- 本单状态：`AWAITING_VALIDATION`（FAIL 返修后再审，不得自签 VR-024601）
- 本单不代签；缺证据不得记 `PASS`
- 软件切片以工单 JSON 为准，不以 `NEXT-TASK-ROADMAP.md` 过期的 T-04～T-10 `AWAITING_VALIDATION` 行顶替
- 共享脏树 `HEAD 8c277d96905130ceb3c7cf582c8d1955f01dcf22` 不是候选 SHA
- 叠 X1 `d3c17c426474b25b1f626bfb492e9bfb27350066` 不是 merge
- 浏览器 / 真库 / 现场 / 生产 IAM：本单未跑，记 `NOT_TESTED` 或 `WITHHELD`

- 候选 SHA 在返修 stamp 后回填。实施者不得自签 VR-024601，不得点名审查 AI。

## 1. 交付计划 T-01～T-10

| ID   | 软件切片                                     | 软件列                                                    | 现场/生产列           | 依据                                            |
| ---- | -------------------------------------------- | --------------------------------------------------------- | --------------------- | ----------------------------------------------- |
| T-01 | ACI-0198 生产身份/密钥链                     | PASS（ACCEPTED，VR-019801）                               | WITHHELD / NOT_TESTED | 生产 Dex、IAM/MFA、真实员工 OIDC、越权 E2E 未做 |
| T-02 | ACI-0199 录音/ASR                            | PASS（ACCEPTED，VR-019901）                               | NOT_TESTED            | 真实 ASR、生产告知全文、KMS/对象存储未做        |
| T-03 | ACI-0200 Safety 规则治理                     | PASS（西药 `clinic.p0.core` v1 会签 ACCEPTED，VR-020001） | BLOCKED               | 中药/跨药种会签未完成；未会签不得生产钉扎       |
| T-04 | ACI-0201 告警运营                            | PASS（工单 ACCEPTED）                                     | WITHHELD              | 生产 webhook/短信/云监控未装配；不是 T-04 完成  |
| T-05 | ACI-0202 异地恢复                            | PASS（工单 ACCEPTED）                                     | WITHHELD              | 上海 COS/KMS 与生产 RPO 未装配；不是 T-05 完成  |
| T-06 | ACI-0203 生产平台                            | PASS（工单 ACCEPTED）                                     | WITHHELD              | 成都 CVM、生产 DNS 未装配；不是 T-06 完成       |
| T-07 | ACI-0204 历史导入                            | PASS（工单 ACCEPTED）                                     | WITHHELD              | 所有者最小真实导入集合未授权；空库起步          |
| T-08 | ACI-0205 现场走查                            | PASS（工单 ACCEPTED）                                     | WITHHELD / NOT_TESTED | 目标医生现场签字未做；浏览器 E2E 未跑           |
| T-09 | ACI-0187 合成可靠性 + ACI-0206 live 注入目录 | PASS（两工单 ACCEPTED）                                   | WITHHELD              | live PostgreSQL/Medplum/ERPNext 注入未做        |
| T-10 | ACI-0207 发布工件                            | PASS（工单 ACCEPTED）                                     | WITHHELD              | 镜像 digest/SBOM 未冻结；不是 T-10 完成         |

T-04～T-10 的软件列以 `.agents/work-items/ACI-0201.json`～`ACI-0207.json` 的 `ACCEPTED` 为准。路线图里残留的 `AWAITING_VALIDATION` 不得用来把软件列改成未复核，也不得把现场列改成通过。

## 2. 31 计划 Phase 6 前置

| 条件                                         | 状态       | 说明                                                                                 |
| -------------------------------------------- | ---------- | ------------------------------------------------------------------------------------ |
| 首批药品许可与诊所医生审核发布               | BLOCKED    | K1 实际发布清单 BLOCKED；ACI-0242 `VALIDATED_CANDIDATE` 待 AP-024201                 |
| 规则包版本/哈希/会签完整                     | BLOCKED    | 西药 v1 会签完整；`clinic.p0.tcm-core` 与 `clinic.p0.cross-check` 未会签             |
| 中药推荐已会签，或生产关闭                   | WITHHELD   | T1 ACI-0244 `VALIDATED_CANDIDATE` 待 AP-024401；未会签则生产中药推荐保持关闭         |
| 中西药混合会签包，或保持弃答                 | WITHHELD   | X1 ACI-0245 `VALIDATED_CANDIDATE` exact SHA `d3c17c4` 待 AP-024501；无会签包保持弃答 |
| 真实 FHIR 患者事实读取与范围授权             | NOT_TESTED | 本单禁止连接真实患者/生产 Medplum；E1 只证明合成闭环                                 |
| 候选运行/审计/草稿/回执持久化                | NOT_TESTED | R1 隔离 Postgres `VALIDATED_CANDIDATE` 待 AP-024101；不是生产持久化                  |
| 生产身份、医生资格、租户/诊所边界            | WITHHELD   | 见 T-01 现场列                                                                       |
| PostgreSQL/Medplum/ERPNext 故障恢复与对账    | WITHHELD   | 见 T-09 现场列                                                                       |
| 监控、告警、备份、恢复、纸质连续性、回滚演练 | WITHHELD   | 见 T-04/T-05/T-08 与 ACI-0137/0138                                                   |
| 目标医生现场操作与可访问性验收               | WITHHELD   | 见 T-08；浏览器 E2E `NOT_TESTED`                                                     |
| 交付计划第 13.1 节试点签字                   | BLOCKED    | `DEFERRED_UNTIL_REAL_CLINIC`；受控真实试点 `FORBIDDEN`                               |
| 交付计划第 13.2 节上线签字                   | BLOCKED    | `GO_LIVE_WITHHELD`；观察周期与三方签字均未发生                                       |

用药软件前置（不是生产启用；均以本候选内文件为准，见 source catalog）：

- G0 ACI-0238：`ACCEPTED`。本树 `.agents/work-items/ACI-0238.json`；VR-023802 `.agents/work-items/validation-reports/ACI-0238-independent-rereview-30c358a.json` conclusion PASS；AP-023801 `.agents/work-items/approvals/ACI-0238-owner-final-acceptance.json`。业务 SHA `30c358a55b085ab21123096fe512a3ef789461a7`。不得把本树内历史 `ACI-0238-independent-review.json`（VR-023801 FAIL）当作 G0 通过证据。
- V1 ACI-0239：`VALIDATED_CANDIDATE` exact SHA `0acaaec3abe4e0ecd33aef0f71b1776245e0103b`；VR-023901 PASS；AP-023901 UNSIGNED
- S1 ACI-0240：`VALIDATED_CANDIDATE` exact SHA `c76dab5eced8eec12a2bd190667f91830017b9c7`；VR-024001 PASS；AP-024001 UNSIGNED
- R1 ACI-0241：`VALIDATED_CANDIDATE` exact SHA `ecf5bb37c9e7066c233bc99df8dd9f9b188f70d8`；VR-024101 PASS；AP-024101 UNSIGNED
- K1 ACI-0242：`VALIDATED_CANDIDATE` exact SHA `d04324d9bf2a0460a6dbc39e372829ebb26f4bc7`；VR-024201 PASS；实际发布清单 `.agents/work-items/evidence/ACI-0242-k1-publish-list.json` 为 `BLOCKED`；AP-024201 UNSIGNED
- E1 ACI-0243：`VALIDATED_CANDIDATE` exact SHA `50633f68ac1bdf383fafeee5005e2b57b9697a6a`；VR-024301 PASS；AP-024301 UNSIGNED；合成知识不得关闭 K1
- T1 ACI-0244：`VALIDATED_CANDIDATE` exact SHA `09734bd6ad822f30d0a04888562ae956641f36ac`；VR-024401 PASS；AP-024401 UNSIGNED；未会签则生产中药关闭
- X1 ACI-0245：`VALIDATED_CANDIDATE` exact SHA `d3c17c426474b25b1f626bfb492e9bfb27350066`；VR-024501 PASS；AP-024501 UNSIGNED；无会签包保持弃答
- 第 13.4 节缺事实默认 PASS 仍冻结

## 3. 交付计划 13.1 / 13.2

- 第 13.1 节进入受控真实试点：`DEFERRED_UNTIL_REAL_CLINIC` / `BLOCKED`
- 受控真实试点：`FORBIDDEN`
- 第 13.2 节正式上线：`GO_LIVE_WITHHELD` / `BLOCKED`
- 观察周期 `GL-OBS-5DAY` / `GL-OBS-PEAK`：`BLOCKED`（见 `docs/20-GO-LIVE-ROLLBACK.md`）
- 三方签字 `GL-SIGN-CLINIC` / `GL-SIGN-CLINICAL` / `GL-SIGN-TECH`：`BLOCKED`

## 4. 三类人类签字与外部动作（全部 UNSIGNED，本单不代签）

### 4.1 软件接受

| 门禁      | 对象                 | 状态     |
| --------- | -------------------- | -------- |
| AP-023901 | V1 ACI-0239          | UNSIGNED |
| AP-024001 | S1 ACI-0240          | UNSIGNED |
| AP-024101 | R1 ACI-0241          | UNSIGNED |
| AP-024201 | K1 ACI-0242          | UNSIGNED |
| AP-024301 | E1 ACI-0243          | UNSIGNED |
| AP-024401 | T1 ACI-0244          | UNSIGNED |
| AP-024501 | X1 ACI-0245          | UNSIGNED |
| AP-024601 | 本矩阵独立复核通过后 | UNSIGNED |

缺任一项不得把对应切片写成已上线。本领取不是上述任一 AP。

### 4.2 试点（交付计划 13.1）

外部动作，均 `UNSIGNED` / `WITHHELD`：

1. 干净可复现 SHA、固定部署工件、迁移版本、第三方版本/许可证清单
2. 生产 IAM/MFA、角色/资格、患者范围、会话撤销、越权 E2E
3. Medplum 与 ERPNext 合成数据真实认证、contract、集成、幂等、失败、对账
4. 正式病历、Safety Engine、签方、发药、库存、收费、审计固定回归
5. 语音告知/同意、Provider 数据处理、数据位置、删除/保留书面批准
6. 自助发药制度与当地适用要求书面批准
7. 至少一名目标医生现场验收大号字体和关键 E2E
8. 日志脱敏、端口/TLS、备份恢复、监控告警、打印扫码、断网降级、人工连续性演练
9. 批准的最小真实数据范围、试点范围、支持责任、停止条件、回退方案

签字角色：诊所负责人、临床负责人、技术/安全负责人。本单不代签。

### 4.3 上线（交付计划 13.2）

外部动作，均 `UNSIGNED` / `BLOCKED`：

1. 至少 5 个连续工作日观察，并覆盖一次诊所负责人确认的门诊高峰
2. 周期内 P0 关闭并重新计时
3. 审计 / 库存 / 财务对账一致
4. 备份恢复成功且经授权人员接受
5. 临床与隐私风险正式接受、培训完成
6. 诊所负责人 + 临床负责人 + 技术/安全负责人共同签字

没有这些证据最高只到尚未达到的 `CONTROLLED_PILOT_READY`，不得标 `PRODUCTION-READY`。

## 5. 失败关闭结论

- 中药推荐：未会签，生产保持关闭
- 跨药种：无会签包，保持弃答
- 第 13.4 节：缺适用事实不得默认 PASS，仍冻结
- 手工开方、既有安全门禁、医生显式签方：不得被本单关闭
- 本矩阵不是 merge、push、deploy、真实患者或生产启用授权
