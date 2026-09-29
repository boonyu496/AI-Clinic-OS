# ACI-0292 / VR-029202 F00-R2 返修交付

- 实施者：`codex@host`；被审 Candidate `2e1c186d18700d02e50f82a3ba18495e9412d6c9`，Parent `a00ca40a9e6573f13f80a8bc42d50e8cc1102c3e`。
- 合同矩阵：沿用 VR-029201 / VR-029202 的 DV-00 至 DV-07。本轮只影响 DV-00 的受控引用；DV-01 至 DV-06 的业务代码、测试和合同正文均未修改，原独立模拟级结论仍由 VR-029202 给出，不能由返修者签最终通过。

| 要求 | 根因与影响 | 最小修复与实现位置 | 自检证据 | 边界 |
| --- | --- | --- | --- | --- |
| DV-00 / F00-R2 | `2e1c186d` 更改了 7 个已登记原件并新增 2 个门禁文件，但 AgentOutput/TaskRequest 沿用父提交哈希；WorkItem 还引用这两份 JSON 的原始字节。正常和异常业务行为均不适用：本轮是治理元数据修复，不改变运行链路。 | 更新 `.agents/work-items/agent-outputs/ACI-0292.json` 的 7 个变更原件哈希、2 个新原件条目、合同证据哈希与 summary；更新 `.agents/work-items/task-requests/ACI-0292.json` 的合同输入哈希；刷新两者的规范自哈希、`.agents/work-items/ACI-0292.json` 的两处字节引用及规范自哈希。 | 对 3 份 JSON 执行 Draft 2020-12 Schema、排序键紧凑 JSON 规范自哈希与递归 `repo://` 原始字节复算：`schema_errors=0`、`self_hash=PASS`、`repo_refs_verified=40`、`errors=0`。治理四检全部退出码 0；`git diff --check` 退出码 0。 | 须由其他 AI 在新 Candidate 的干净 detached 检出独立复算并决定 DV-00；本自检不是独立复核。 |

`VR-029202.md` 列出的两个新增门禁文件 SHA256 与被审 Git blob 不一致：该提交中 `DispenseVerificationWriteGate.ts` 的实际 SHA256 为 `21954ba7e2d7d555486199b8c3b3352344347837d8b878cf3ff2cc484c5d44b7`，其测试为 `27c0ded16a405f399dad47d4a995ccea5a51c2a30cda5b2c47a0c4bfc7901b4e`。分别对 `git show 2e1c186d:<path>` 与隔离工作树文件原始字节复算，两者一致；交付件采用可从 Git blob 复算的值。历史 VR 原文保留，不改写。

受控 JSON 自检原始结果：TaskRequest `self=eb6e762cd00ee1b4491ad975007084c93c15485ee80955fdc2f48628983262e3`、`raw=346a824588e701969c42e98cbcc5d4a15c6e149d1f661bb22e3e5eb7d46f5a2e`；AgentOutput `self=2703802881c5179f138b2569527d8a7f0285c15a58d9c23b676fba1e02b5b42d`、`raw=e941e69df91e9cdf7918560de272f048c41e34c2832c8673cac0627972c6233a`；WorkItem `self=cc67723cffc0c05d8ff945eec6ae400ecdde630666f949550662587c7fbbba7d`、`raw=033198080487caa8afa6e00ada7d6e53f20bb52681aa68f1685b868f1609d7c5`。

实际命令与结果：`node .agents/scripts/check-governance.mjs` 输出 `AGENT_GOVERNANCE_CONSTRUCTION=PASS`；`node .agents/scripts/check-work-items.mjs` 输出 `CONSTRUCTION_WORK_ITEMS=PASS`；`node .agents/scripts/check-handoffs.mjs` 输出 `HANDOFF_CONTINUITY=PASS`、`tasks=156`；`node .agents/scripts/check-sensitive-logs.mjs` 输出 `SENSITIVE_LOG_SCAN=PASS`。四项均退出码 0。业务测试未重跑，原因是本轮未改业务或测试原件，VR-029202 已对 `2e1c186d` 独立运行模拟测试；新 Candidate 的影响复核由非实施者执行。

数据归属、权限、审计和临床安全：无运行时变更、迁移或 API 变更；Medplum 与 ERPNext 事实归属不变；高风险审计和发药门禁不变。真实 PostgreSQL、ERPNext、Medplum/FHIR、OIDC、浏览器及扫码设备仍为 `UNVERIFIED`，`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持。不得据此 merge、push、部署或办理所有者终验。
