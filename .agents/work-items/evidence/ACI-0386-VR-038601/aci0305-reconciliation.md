# ACI-0305 原件责任分层

- 复核主体：cursor@host
- 记录状态：责任层解释 CONFIRMED；SHA `5241d38d` 的单一 implementation 字段仍 DISPUTED
- 校正：NOT_GRANTED。本文件不改旧 AP、旧 VR、旧哈希或旧 FAIL，也不构成 AP-038601

## 已用原件

| 原件 | 绑定 |
| --- | --- |
| 累计树差 | `97a734c615b9440aafc01fecb75cb0ebd204b450` → `192b209dfd6917a3b2e0471c3a758bd34539666a`，24 条 path |
| R4 树差 | `192b209d` → `5241d38daf69911cfe85b287cb1ff542851daf74`，只有 `docs/governance/LIVE-DOCTOR-WALKTHROUGH-TOOTHACHE-REPORT-2026-10-05.md` |
| 其余 23 条 | 两边 Git blob 相同；已删除路径在两边都保持删除 |
| WorkItem / AgentOutput | `192b209d` 与 `5241d38d` 字节相同。WorkItem raw `e1edbf2f0ca86c8349f06d5c8d21278b21f7de10e2cea54352e88f6c46ce88db`。AgentOutput raw `f11a093dc971434e1b1be473d3ea6ccc8a064af7c3b487496ffc144f877b95f1` |
| VR-030503 | Git 提交 `5fb061926e83a00d5331b414983cb6e13dce1f25` blob raw `d53c81b458e62333fd402c11accc001ac2088a946f8723078578ec5de26d0bc1`。共享 custody raw `1b68d84ea5b751a3d32186a9163f704da970682f7038406d3634ab24534f4c19`。换行归一后文本相同 |
| VR-030504 | 同提交 Git raw `00ee23de64650709691fed8f95f091ec4c717a4a404623b339e6d3e89f9708be`。custody raw `d087c8fa72299712f1a50363dd06dcb1c034ad6b8a52d78758a2c13de832b215`。换行归一后文本相同 |
| AP-030501 | custody 与该提交 blob 相同，raw `e8202e7d42965e002b05941c76544e95b676444da9b3ee23c486edaffa90bbb1` |
| 候选 handoff | `5241d38d` raw `41eaeaa5987bc798417548b89ceea29649574106f1743770c2426f8c6282c237` |
| 共享 handoff | raw `7900c415342c47eb3c91b0823f0d57032fc3079398fcf48373b1bf839a9d9780`，等于 `5fb06192` 的 handoff blob，不等于 `5241d38d` 候选 handoff |

## 确认的分层

累计业务层：WorkItem、AgentOutput 与 VR-030503 都记录 `antigravity@host`，复核主体都是 `copilot@host`。VR-030503 的 `commit_or_tree_ref` 是 `192b209d`，结论 FAIL，失败点是走查报告的宿主集成证据等级。`192b209d` 的 Git author 是 `boonyu496`，只说明提交作者字符串，不改写上述记录字段，也不再要求另找身份材料。

文档返修层：`5241d38d` 的 Git author 是 `codex@host`。VR-030504 的 implementation 是 `codex@host`，validation 是 `copilot@host`，`commit_or_tree_ref` 是 `5241d38d`，结论 PASS。该报告明确未重跑代码测试。

AP 与 VR 的关系：AP-030501 接受的候选是 `5241d38d`，parent 是 `192b209d`，验证链只挂 VR-030504，引用的是 custody 哈希 `d087c8fa…`。正文和 WP-01 至 WP-07 同时把累计业务发现写成 CLOSED，implementation 字段仍是 `antigravity@host`。因此这是“累计接受正文 + 只链接增量文档报告”，不是两份记录互相覆盖。

AP 自哈希字段仍是占位 `0305e00100000000000000000000000000000000000000000000000000000001`，canonical 为 `c30d2bc355d4a261d98d79d08dac4dcc64bae2b3a8673711e3ee289d808abd10`。该差异只保留，不改原件。

## 仍 DISPUTED 的唯一点

没有所有者句子把 `5241d38d` 的单一 implementation 字段正式拆成两层。在该签名出现前，不能把 antigravity 或 codex 写成这一 SHA 的唯一主体，也不能改旧报告。

## 最小处理

不再收集新的责任材料。所有者只需另纸签这一句：累计 24 路径的记录主体维持 `antigravity@host`；R4 单文档的记录主体维持 `codex@host`；AP-030501、VR-030503 的 FAIL、VR-030504 与全部旧哈希保持不动。所有者若不签这句，单一字段继续 DISPUTED。ACI-0386 的接受不能代替这张校正。
