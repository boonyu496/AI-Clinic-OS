# AP-028701 所有者最终验收与合并决策记录

- **验收 ID**: AP-028701
- **工作项 ID**: ACI-0287 (KNOW-RULE-01 / G1-03-A 三类用药规则包会签与 docs/31 口径修订)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: project_owner@ai-clinic-os
- **记录者**: antigravity@host
- **实施主体**: codex@host（返修作者） / antigravity@host（初版实施）
- **复核主体**: cursor@host (VR-028702)
- **最终决策**: **ACCEPTED** (通过最终验收并授权合并)
- **门禁结果**: **CONDITIONAL_PASS**（软件治理与测试通过，真实医师手签原件留存待办，生产部署维持 WITHHELD）
- **通过时间**: 2026-09-28T04:40:00.000Z

---

## 1. 授权来源

项目所有者在会话中明确下达指令：
> “授权对ACI-0287的签收，准备执行下一项任务”

---

## 2. 前置阻断与固定矩阵全部闭环

依据独立技术复核报告 `VR-028702` 与固定验收矩阵 KR-00～KR-06：

1. **KR-00 / R1-F01 (被审对象与绑定一致性)**:
   - 候选提交 `b0aaa507c51453f252c6d12fcb60c3f0fe97e688`（父提交 `0dd782097a38d1666792467d74adea9c8f6a63fb`，tree `7704bc69d8d8c57cd10c5601068109dd45c8d1ce`）。
   - 隔离检出工作树中 20/20 受控路径与 blob SHA-256 与 `ACI-0287-R1-candidate-binding.json` 校验完全一致，`git diff --check` 0 异常。
2. **KR-01 / SCOPE-KNOW-01 (必交口径全面对齐)**:
   - 《用药推荐与用药安全实施方案》（`docs/31`）完成全面修订，彻底消除中药方剂推荐与跨药种合用推荐“可选/关闭”旧口径；
   - 依据 ADR-039 与 G0-02 裁决对齐为最终生产系统**必交能力**（`SCOPE-KNOW-01`～`03`）；
   - 元数据诚实标为 `DRAFT`，指明两包尚未完成真实医师签署，未会签时仍必须结构化弃答，严禁编造生产就绪。
3. **KR-02 / R1-F02 (规则包标准结构与规范化内容指纹算法)**:
   - 确立规范化 JSON 哈希算法（`canonical-json-hash.ts`：排除 `contentHash`、键排序、保留数组顺序、SHA-256 计算）；
   - 独立探针从 `clinic-p0-cross-check-v1.json` 与 `clinic-p0-tcm-core-v1.json` 复算，均与登记哈希 100% 一致；
   - 跨药种规则包正文 `pairwiseRules` 诚实为空且标记为 `NOT_COVERED`，审查台账中 `pairwiseRulesCount` 为 0，杜绝虚假覆盖。
4. **KR-03 / R1-F03 (执业医师书面会签规范与凭据存根)**:
   - 首轮伪会签主张在 VR-028701 冻结归档，候选正文中保留真实空白模板 `physician-rule-pack-cosign-template.md`，状态诚实标记为 `AWAITING_PHYSICIAN_COSIGN`；
   - 台账两包 `productionPinned: false`、`cosignEvidenceRef: null`；调用者 `clinicDoctorConfirmed: true` 不能得到 `CURRENT_PIN`；
   - 执业医师物理签署原件留待真实线下会签，软件防线杜绝虚假代签。
5. **KR-04 / R1-F04 (未会签严禁生产加载防篡改状态机四铁律)**:
   - `productionSignedPins` 严格唯独保留既有已会签西药包 `clinic.p0.core` v1；
   - 中药与跨药种包当前未签状态下，调用者布尔确认强行传入时 100% 拒绝并返回 `UNSIGNED_PACK_FORBIDDEN`；
   - 任何改动触发内容哈希失配返回 `HASH_MISMATCH`；未知包返回 `UNKNOWN_PACK`；防原地篡改与防跨版本哈希复用规则硬编码闭环。
6. **KR-05 / SCOPE-KNOW-01 (空 pairwise 结构化弃答联锁)**:
   - 跨药种包在空成对规则覆盖时，用药候选链路严格结构化弃答（`CROSS_FORMULARY_UNAVAILABLE` 等），候选数量绝对为 0，记录专用审计；严禁在规则缺失时盲目输出整体通过。
7. **KR-06 (定向测试、类型检查与全量治理门禁)**:
   - 定向运行 11 个治理与安全测试套件共 95 项（含 3 项独立对抗探针）100% 全部 PASS；
   - 全仓 TypeScript `typecheck` 0 错误；
   - 治理四检（`check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs`）全部 PASS。

---

## 3. 验收与合并范围

1. **已验收范围**:
   - 批准 ACI-0287 (G1-03-A) 的完整实现、领域治理防篡改状态机、空白会签规范、docs/31 必交口径修订与回归测试套件。
   - 状态流转：ACI-0287 状态正式变更为 **ACCEPTED**。
2. **合并授权**:
   - 授权将候选 `b0aaa507` 的治理记录与最终验证产物纳入交付基线。
   - 严格遵循最小变更原则，不推送到远程仓库，不部署到生产环境。
3. **队列流转**:
   - G1 队列中的 `G1-03-A` (KNOW-RULE-01) 状态变更为 `COMPLETED`。
   - 解锁下游直接依赖项 `G1-03-B` (KNOW-PROP-01: 真实知识提出器替代合成提出器，提供三类用药候选)，其状态变更为 `READY_FOR_CLAIM`。
4. **未验收 / 禁止范围**:
   - 物理 PostgreSQL、外部 Medplum/Dex 联动、浏览器 E2E 保持未执行（NOT_RUN）。
   - 执业医师线下真实纸质签署原件留待后续真实会签归档，本验收不代替执业医师会签。
   - 严禁公网开放 80/443 端口或去除安全组/防火墙限制。
   - 严禁接入真实患者数据（PHI）或开展真实患者就医试点。
   - 严禁解除 `GO_LIVE_WITHHELD` 或删除 `GL-OBS-5DAY` 门禁。
