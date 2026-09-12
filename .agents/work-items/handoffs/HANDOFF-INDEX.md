# WorkItem Handoff Index

状态：CURRENT GOVERNANCE INDEX
核对基线：delivery/dlv00-clean-baseline@93f1db322a44efe14718eaccccf3266430e91ddb
核对时间：2026-09-12
当前治理候选：ACI-0197 D-07 试点规则 AWAITING_VALIDATION

本文件只提供当前导航，不替代 WorkItem、ValidationReport、owner-final-acceptance 或 AI-HANDOFF.md。状态冲突时按 AGENTS.md 的真相链重新核对。重写前的重复/陈旧索引已完整保存在 ../evidence/ACI-0185-pre-reconciliation-handoff-index.md，Git 历史未删除。

## 当前未关闭 WorkItem

| Task ID  | WorkItem 状态       | 当前治理结论                                                                                                                  |
| -------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| ACI-0197 | AWAITING_VALIDATION | D-07 现在不定日期，先冻结规则；不是试点已启动；不是上线；待非 cursor@host 复核                                                |
| ACI-0196 | AWAITING_VALIDATION | D-06B 设备无关，不绑定型号；不是打印机 E2E；不是上线；待非 cursor@host 复核                                                   |
| ACI-0195 | AWAITING_VALIDATION | D-06A 空库起步，暂不迁历史；不是已完成迁移；不是上线；待非 cursor@host 复核                                                   |
| ACI-0194 | AWAITING_VALIDATION | D-05 按现有小诊所规则冻结自助发药、收费退款与正式处方打印；不是真实发药/收费；不是上线；待非 cursor@host 复核                 |
| ACI-0193 | AWAITING_VALIDATION | D-03 准备启用录音/转写；运行时仍关；密钥后置管理员后台；不是上线；待非 cursor@host 复核                                       |
| ACI-0192 | AWAITING_VALIDATION | D-01/D-02/D-04 已收束进同一份人类决策包；三个分文件已删除；决策内容不变；待非 cursor@host 复核                                |
| ACI-0191 | AWAITING_VALIDATION | D-04 当前 `clinic.p0.core` v1 hash 已由本诊所医生会签；目录外弃答；禁止重开药事会；不是上线；待非 cursor@host 复核            |
| ACI-0190 | AWAITING_VALIDATION | D-02 P0 运维模型已冻结（兼任、腾讯云标准条款、成都+上海加密备份、Dex）；禁止重开医院运维；不是部署授权；待非 cursor@host 复核 |
| ACI-0189 | AWAITING_VALIDATION | D-01 P0 人员模型已冻结（1 医+可选护士，可兼任）；禁止后续 AI 重开医院编制；待非 cursor@host 复核                              |
| ACI-0188 | AWAITING_VALIDATION | D-01 夜间升级链与任职授权事实仍有效；编制口径以 ACI-0189 为准                                                                 |
| ACI-0186 | ACCEPTED            | VR-018601 PASS（cursor@host）；所有者最终验收并授权本地 ff-only 合入；D-01/D-02/D-04 均未关闭；未 push/deploy                 |
| ACI-0185 | ACCEPTED            | VR-018501 PASS（antigravity@host 独立复核）；所有者最终人工验收并授权本地合入交付基线；未 push/deploy                         |
| ACI-0180 | VALIDATED_CANDIDATE | VR PASS 且本地已合入，但交付基线内缺 owner-final-acceptance；保持现状                                                         |
| ACI-0181 | VALIDATED_CANDIDATE | VR PASS 且本地已合入，但交付基线内缺 owner-final-acceptance；保持现状                                                         |
| ACI-0182 | VALIDATED_CANDIDATE | VR PASS 且本地已合入，但交付基线内缺 owner-final-acceptance；保持现状                                                         |
| ACI-0103 | AWAITING_VALIDATION | 已被后续正式病历链覆盖；无最终验收文件，不提升状态，待所有者决定归档处置                                                      |
| ACI-0120 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0121 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0122 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0123 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0124 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0135 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0136 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0137 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0138 | AWAITING_VALIDATION | 历史交接写为已验收，但交付基线缺最终验收文件；保持现状                                                                        |
| ACI-0101 | DRAFT               | 历史差异冻结，不是可直接实施的新功能                                                                                          |
| ACI-0104 | DRAFT               | 已被现行正式病历确认/补正链替代；保持阻断                                                                                     |
| ACI-0106 | BLOCKED             | 远程治理需所有者单独授权；本候选不执行 push                                                                                   |
| ACI-0105 | DONE                | 旧生命周期状态；不重开                                                                                                        |
| ACI-0107 | DONE                | 旧生命周期状态；后续身份基线由 ACI-0143 持有                                                                                  |

## 已有最终验收记录的当前 WorkItem

交付基线共有 39 个 ACCEPTED WorkItem，且每个都存在基线内 owner-final-acceptance 文件：

| Task ID  | WorkItem 状态 | 当前治理结论                                                       |
| -------- | ------------- | ------------------------------------------------------------------ |
| ACI-0102 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0109 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0110 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0111 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0133 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0143 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0144 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0145 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0146 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0147 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0148 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0149 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0150 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0151 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0152 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0153 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0154 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0155 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0156 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0157 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0158 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0164 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0165 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0166 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0167 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0168 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0169 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0170 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0171 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0172 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0173 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0174 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0175 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0176 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0177 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0178 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0179 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0183 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |
| ACI-0184 | ACCEPTED      | 基线内 WorkItem 与 owner-final-acceptance 一致；详细证据见单项工件 |

这些状态不因本次索引重写而改变；详细证据见各 WorkItem、approvals/、validation-reports/ 和单项 handoff。

## 交接提到但交付基线缺 WorkItem 的历史 ID

ACI-0112～0119、ACI-0125～0132、ACI-0134、ACI-0139、ACI-0140、ACI-0142。

这些 ID 在长期交接中有 ACCEPTED/合入叙述，但当前交付基线没有对应 ACI-XXXX.json，不能由索引替代正式 WorkItem，也不能从共享脏树批量导入。后续仅可在恢复原始 TaskRequest、ValidationReport、owner-final-acceptance 和 exact SHA 后补录；否则保留为历史索引。

## 当前安全下一步

1. 由非 `cursor@host` 主体独立复核 ACI-0197；确认 D-07 写入同一决策包、现在不定日期、未发明日历、未宣称第 13.1 节已签或上线。
2. ACI-0189～0196 冻结仍有效，可后置并行复核。后续 AI 只读决策包。
3. T-01/T-02/T-05 须另开受控工单。现场打印/扫码走查走 T-08。以后迁历史走新的 T-07。真正开诊走第 13.1 节。
4. 未经另行书面授权禁止 push origin、deploy、改 DNS 或启动试点。
