# ACI-0185 治理账本对账证据

- 执行者：codex@host
- 核对时间：2026-09-12
- 权威基线：delivery/dlv00-clean-baseline@ce434949daa65ee401920a304ba800df75813ff8
- 候选分支：codex/aci-0185-governance-closeout
- 数据分类：NO_PATIENT_DATA
- 证据等级：IMPLEMENTER_STATIC_GOVERNANCE

## 核对方法

1. 从基线内 .agents/work-items/ACI-XXXX.json 解析 work_item_id、status 和 title。
2. 枚举 approvals/ 下的 owner-final-acceptance 文件，并与 ACCEPTED WorkItem 做交叉核对。
3. 从 HANDOFF-INDEX.md 提取 ACI ID，与基线 WorkItem 集合求差集。
4. 对照 ValidationReport、AI-HANDOFF.md、NEXT-TASK-ROADMAP.md 和交付计划第 9/13/15 节。
5. 不读取或迁移真实患者、临床、库存或财务数据。

## 基线 WorkItem 状态

基线共有 57 个当前 WorkItem：

| 状态                | 数量 | ID                                                             |
| ------------------- | ---: | -------------------------------------------------------------- |
| ACCEPTED            |   39 | ACI-0102、0109～0111、0133、0143～0158、0164～0179、0183、0184 |
| DONE                |    2 | ACI-0105、0107                                                 |
| VALIDATED_CANDIDATE |    3 | ACI-0180～0182                                                 |
| AWAITING_VALIDATION |   10 | ACI-0103、0120～0124、0135～0138                               |
| DRAFT               |    2 | ACI-0101、0104                                                 |
| BLOCKED             |    1 | ACI-0106                                                       |

ACI-0185 是本候选新增的第 58 个 WorkItem，不计入 ce43494 基线统计。

## 最终验收交叉核对

- 39 个 ACCEPTED WorkItem 均存在交付基线内 owner-final-acceptance 文件；本次不修改其状态。
- ACI-0180～0182 有独立 ValidationReport，但没有交付基线内 owner-final-acceptance 文件，因此保持 VALIDATED_CANDIDATE。
- 10 个 AWAITING_VALIDATION 没有交付基线内 owner-final-acceptance 文件。旧 HANDOFF-INDEX 或共享脏树可能写有“已验收”叙述/文件，但它们不能替代当前交付基线证据，因此不提升状态。
- ACI-0101、0103、0104 属历史/已被后续路径覆盖；schema 没有 ARCHIVED/SUPERSEDED 状态。本次通过索引明确“不可领取/待所有者归档裁决”，不把它们伪装成 ACCEPTED。
- ACI-0106 保持 BLOCKED；本任务不授权 remote write。

## 交接引用但基线缺 WorkItem

以下 20 个 ID 出现在 HANDOFF-INDEX.md，但 ce43494 不含对应 .agents/work-items/ACI-XXXX.json：

ACI-0112～0119、ACI-0125～0132、ACI-0134、ACI-0139、ACI-0140、ACI-0142。

处置：

- 其代码/提交与历史交接仍保留，不因缺 WorkItem 否定已有实现。
- 索引不得替代正式 TaskRequest、WorkItem、ValidationReport 和 owner-final-acceptance。
- 不从共享脏树批量搬运。
- 后续只有在恢复完整原始证据链和 exact SHA 后才能补录；否则保留为历史索引。

## 已知引用完整性债

- ACI-0143 的独立复核明确记录 a0143e01 占位 integrity_sha256 与文件字节不一致。
- ACI-0151 的独立复核明确记录起始 pnpm-lock.yaml 使用占位哈希，未做历史 strict-ref 校验。
- 当前 check-work-items.mjs 不提供 strict-ref 模式，普通治理校验不能证明这些历史引用真实匹配。
- 本候选不重写历史文件或伪造新哈希；将其保留为发布治理债，待单独恢复原始字节证据。

## 索引修复

- 重写 HANDOFF-INDEX.md 为当前导航，删除重复 ACI-0105 行和过期状态展示。
- 原索引完整快照保存在 evidence/ACI-0185-pre-reconciliation-handoff-index.md，Git 历史不删除。
- 队列将补入 ACI-0182/0185，并把 ACI-0181、0183、0184 更新为当前基线状态。

## 结论

G-02 的可安全完成方式是“形成一致、可复验的当前账本并明确缺证据状态”，不是把所有历史 ID 批量改成 ACCEPTED。需要所有者另行决定的状态保持未关闭。
