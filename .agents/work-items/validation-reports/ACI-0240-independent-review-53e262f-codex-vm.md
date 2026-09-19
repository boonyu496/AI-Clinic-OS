# ACI-0240 exact SHA 技术复核（codex@vm）

- 复核身份：`codex@vm`（非实施者，但不是工单指定的 `antigravity@host`；本报告不冒充 `VR-024001`）
- 复核时间：2026-09-19 11:39 GMT+8
- exact SHA：`53e262fcc3aae1cf4a5e3fc36001c106c4f333ae`
- 实施提交：`a4064900e76fbe1642a6bec5fcddf03d381d40d5`
- 业务父提交：`0acaaec3abe4e0ecd33aef0f71b1776245e0103b`
- 结论：**REQUEST_CHANGES / FAIL**
- 证据上限：`TESTED`；真实 Medplum、浏览器 E2E、R1 持久回执均未验证。

## 阻断发现

### P1-1 在用药被当作本次处方行，任何缺少剂量字段的在用药都会误阻断 apply

`assembleWholePrescriptionSafetyLines` 将活动 `MedicationRequest` 转成只有 `drugCode` 的 `PrescriptionSafetyLine`；apply 又把 `patientContext.currentMedicationCodes` 清空，然后对这些行执行本次处方的剂量、途径、频次和疗程必填校验。独立负向探针使用与候选无相互作用的 `SYN.WARF` 在用药和完整的 `SYN.AMOX` 候选，仍在 `current:mr-warfarin` 上得到 `MISSING_DOSE`、`MISSING_ROUTE`、`MISSING_FREQUENCY`、`MISSING_DURATION` 四个 `BLOCK`。

影响：存在任意常见在用药的患者可能无法把合法候选加入草稿，破坏手工开方可用性。候选原测试只断言整体 `BLOCKED`，未断言实际命中 `INTERACTION` 或 `DUPLICATE_THERAPY`，因此会被上述无关必填错误假阳性覆盖。

最小修复：在用药代码应进入 `patientContext.currentMedicationCodes`，只让当前草稿行和本次候选接受处方行必填校验；或显式区分 `CURRENT_MEDICATION` 与 `PRESCRIPTION_LINE` 并限制校验适用范围。补充“无关在用药 + 完整候选允许写”“真实相互作用命中特定规则码”“草稿重复治疗命中特定规则码”测试。

### P1-2 “精确 ICD 匹配”没有校验编码体系

路由把所有已确认 Condition 的所有 coding 仅按 `coding.code` 扁平化，再传给 `matchInstructionIndications`。独立负向探针提供 `system=http://snomed.info/sct, code=J03.9`，生产快照到匹配函数的真实组合却返回 `MATCH`，而不是 `INDICATION_NOT_MATCHED`。

影响：其他编码体系中恰好同字符串的代码可伪装成 ICD-10 适应证，违反“确诊 ICD 必须精确匹配”的验收边界。

最小修复：保留 `{system, code}`，仅接受仓库明确批准的 ICD-10 URI/版本映射，按体系与规范化代码同时匹配；补非 ICD 同码碰撞负例。

### P1-3 Observation 安全概念映射接受任意非空编码体系

`hasMappedCode` 的条件是 `coding.system === SNOMED || coding.system.length > 0`，等价于接受任意非空体系。独立负向探针使用 `system=http://loinc.org, code=235856003`，快照错误得到 `hepaticFunction=IMPAIRED`，而不是 `NOT_ESTABLISHED`。

影响：跨编码体系同码碰撞可制造错误临床事实；即使当前路径倾向保守阻断，也不能作为可追溯的已确认肝肾/妊娠事实。

最小修复：现有代码表是 SNOMED 表时必须精确要求 `coding.system === http://snomed.info/sct`；其他体系须通过显式、版本化映射进入。补 LOINC/本地码同码负例。

### P1-4 显式验收项 `EXPIRED` 未实现

快照声明了 `EXPIRED` 并携带 `effectiveDateTime`，但组装逻辑从未读取该时间，也没有任何事实族能产生 `EXPIRED`。因此“过期时 ABSTAIN/BLOCK，不得默认 PASS”没有实现或测试。

最小修复：先引用已批准的事实新鲜度策略；缺失、非法或超期时间按族进入 `NOT_ESTABLISHED/EXPIRED` 并 fail closed。不得现场发明临床时效阈值。

### P1-5 Observation 单页截断没有 fail closed

`listSafetyObservations` 固定 `_count: 100`，但达到上限时既不分页也不报错；同文件的 `listMedicationRequests` 已在 `length >= 100` 时抛出 `CLINICAL_RECORD_PAGE_OVERFLOW`。Observation 截断后仍可被当作完整快照。

最小修复：实现受控分页，或至少在达到单页上限时按现有模式 fail closed；补 100 条边界测试，证明不会遗漏冲突/禁忌事实。

## 治理与证据问题

- `git diff --name-only 0acaaec..53e262f` 为 24 路径，AgentOutput 仅列 23 路径，遗漏 `AI-HANDOFF.md`。
- 对全部 24 个改动的 TS/TSX/Markdown/JSON 执行 `prettier --check`，`.agents/work-items/handoffs/HANDOFF-INDEX.md` 失败；与证据中的“prettier --write on S1 changed files PASS”不一致。
- AgentOutput 文件字节 SHA-256 `41de8b60...7e06` 与 WorkItem 引用一致；其内部 `integrity_sha256=aaaa...` 仅为格式占位，不应当作内容完整性证据。

## 可复现检查

- exact SHA/父链：PASS；`53e262f` 的唯一父提交为 `a406490`，后者父提交为 `0acaaec`。
- `git diff --check 0acaaec..53e262f`：PASS。
- 候选定向 Integration：3 文件 / 49 测试 PASS。
- Doctor Web：2 文件 / 16 测试 PASS。
- Integration 与 Doctor Web `tsc --noEmit`：PASS。
- 改动 TS/TSX ESLint：14 文件 PASS。
- 治理四检：`check-work-items`、`check-handoffs`（113 tasks）、`check-governance`、`check-sensitive-logs` 均 PASS。
- 独立临时负向探针：3 条 / 3 条失败，分别复现 P1-1、P1-2、P1-3；探针已删除，exact-SHA 复核树恢复干净。
- 全部 24 个改动文件 Prettier：FAIL（`HANDOFF-INDEX.md`）。

## 裁决与下一步

当前 exact SHA **不得签发 PASS / VALIDATED_CANDIDATE**，保持 `ACI-0240 = AWAITING_VALIDATION`。由实施者在原隔离分支做最小修复并冻结新 SHA；随后由指定验证主体 `antigravity@host` 在干净隔离树重跑上述负例、候选套件、changed_paths 对齐和格式/治理检查，再决定是否出具 `VR-024001`。未经另授不得 merge、push、deploy，也不得顺带实施 R1。
