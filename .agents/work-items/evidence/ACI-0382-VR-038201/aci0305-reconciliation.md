# ACI-0305 追加独立 reconciliation

复核主体 cursor@host。本文件不重签、不改写 AP-030501 或 VR-030504。Codex 准备的校正草案不是签收。

原候选工单 `5241d38daf69911cfe85b287cb1ff542851daf74`，parent `192b209dfd6917a3b2e0471c3a758bd34539666a`。AP 与 VR 均从 source `93b8c67f3ddea246a551cba88d3aaf7faf2d196d` 读取；host 原件取自 ACI-0382 custody。

## CONFIRMED

- AP-030501 原件 raw SHA256 `e8202e7d42965e002b05941c76544e95b676444da9b3ee23c486edaffa90bbb1`。登记自哈希是占位值 `0305e00100000000000000000000000000000000000000000000000000000001`。按规范键序重算的 canonical 为 `c30d2bc355d4a261d98d79d08dac4dcc64bae2b3a8673711e3ee289d808abd10`。占位自哈希无效。
- VR-030504 登记自哈希是占位值 `0305b00400000000000000000000000000000000000000000000000000000001`。Git 副本 raw `00ee23de64650709691fed8f95f091ec4c717a4a404623b339e6d3e89f9708be`。AP 引用的 host 原件 raw `d087c8fa72299712f1a50363dd06dcb1c034ad6b8a52d78758a2c13de832b215`。两份字节不同，统一为 LF 后文本相同，JSON 语义相同。两份 canonical 都是 `8433e0dc85e502f35a538ad7e3fac66d40bbe19484cdd545dad40a4d83e20036`。占位自哈希无效。VR 结论字段仍为 PASS。
- 原候选工单与 AP 的 `implementation_principal` 都是 `antigravity@host`。VR 的 `implementation_principal` 是 `codex@host`。三份的 `validation_principal` 都是 `copilot@host`。
- 校正草案 `AP-030501-correction-draft.json` canonical 自哈希有效。`acceptance_granted=false`，`owner_signed_at=null`，`owner_signature_ref=null`。review_base 到 source 的 approvals 与 validation-reports 差异为空，旧 AP/VR 未被改写。

## DISPUTED

实施主体记载不一致，本复核不选边、不替换。工单与 AP 记 `antigravity@host`，VR 记 `codex@host`。VR 表面的验证主体仍是 `copilot@host`，与其记载的实施主体不同；这不能消除实施主体字段冲突，也不能据此改写旧报告。

## NEEDS_EVIDENCE

校正 owner 签名尚未作出。草案记录员是 `codex@host`，不能视为 `project_owner@ai-clinic-os` 已签收。历史激活阻断与 `SCOPE_UNKNOWN_BEHAVIOR_PATH` 保持。本 reconciliation 只证伪占位自哈希并记录主体冲突，不解除该阻断。
