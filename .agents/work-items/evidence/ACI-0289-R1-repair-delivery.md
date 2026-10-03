# ACI-0289 R1 返修逐项交付（实施者自检）

- 实施者：`codex@host`。本文件是 `VR-028901 FAIL / REQUEST_CHANGES` 之后的返修交付，不是独立 Validation PASS。
- 完整候选：`6d3c7716813fb41bab55fbd646cf7a0e1a346644`；Parent `ecbf7b1f2013f078a1a741e23967be497740a397`；起始基线 `0dd782097a38d1666792467d74adea9c8f6a63fb`。托管隔离工作树 `C:\Users\陈雨\.codex\worktrees\aci-0289-safety-repair\Clinic Management System`，状态 clean。
- 候选绑定：`ACI-0289-R1-candidate-binding.json`，raw SHA-256 `036f4dfa74efdbbda1f4172b08a6e2a780acf3e493eb5948d440512f135c016e`。当前提交相对 Parent 16 路径；相对基线累计 29 路径；绑定逐项给出 Git blob 与提交原始字节 SHA-256，不将提交自身 SHA 写回候选。
- 递归绑定：WorkItem、TaskRequest、R1 AgentOutput、VR-028901 JSON 均通过对应 JSON Schema；其自哈希（TaskRequest 新增后）、30 个 `repo://` 引用均在 `HEAD` 的 Git blob 原始字节复算 PASS。原始 Agent Output 的错误结论和引用不被改写；R1 使用单独的 `ACI-0289-R1.json`。

| 要求 | 根因与链路 | 最小修复/实现 | 正常、原反例及变体 | 实际检查/证据等级 | 未验证与自检结论 |
| --- | --- | --- | --- | --- | --- |
| SAFE-00 | 原始交付无 Candidate/Parent/changed_paths，文档原件 SHA 漂移。 | 隔离提交新增符合 Schema 的 ACI-0289 WorkItem/TaskRequest/R1 AgentOutput、VR-028901、日志和 handoff；外部绑定列完整路径与 blob/raw SHA。 | 原始错误保留在 VR-028901；R1 的 30 个必要引用在提交树内精确存在。 | `node C:\Temp\aci0289-verify-binding.mjs` -> `ACI0289_COMMITTED_BINDING=PASS files=4 repo_refs=30`；`git diff --check HEAD^..HEAD` -> 0；静态/原件级。 | **返修自检 PASS**；外部 binding 待非作者核对，不自签独立通过。 |
| SAFE-01 | 25 景测试原来只有脏树自测，部分边界未有变体。 | 保留 N01–N25 目标 finding 断言，新增器官上限等值、缺规则、异单位和 N25 生产领域变体。 | N01–N25 均运行；附加等价输入到达目标阶段。 | 包 50/50、集成 5 文件 120/120，日志在候选 `evidence/ACI-0289-VR-028901/`；模拟级。 | **返修自检 PASS**；真实临床事实链与独立重跑未验证。 |
| SAFE-02 | 包扫描仅 truthy 且超 10 层漏检；原 N25 未命中生产入口。 | `zero-bypass-safety.ts` 按键存在性、大小写归一和深度/规模上限失败关闭；`prescription-safety.ts` 对根/患者/处方行严格解析；HTTP 测试验证 400 且规则包/审计未调用。 | true、false、大小写、连字符、深层嵌套；正常请求继续执行。 | 包 50/50、集成 120/120、HTTP 回归 6/6；模拟级。 | **返修自检 PASS**；尚无真实外部入口 E2E。 |
| SAFE-03 | 器官极量裸数值无单位约束。 | 在 `evaluateOrgan` 比较前要求同药同单位基础剂量规则及剂量值，否则 `*_IMPAIRMENT_DOSE_UNIT_UNVERIFIED` 弃答。 | 正好上限 PASS；超过上限 BLOCK；缺规则/异单位 ABSTAIN；缺频次/按需仍 ABSTAIN。 | 固定安全套件 33/33；模拟级。 | **返修自检 PASS**；真实会签剂量规则和患者检验事实未验证。 |
| SAFE-04 | 复合门面忽略子引擎 overall 且把含混混合结果判 PASS。 | 子引擎 BLOCKED/空明细安全聚合；混合处方收到 `SINGLE_FORMULARY` 结果改为 ABSTAIN。 | 西药/中药明确 BLOCK 不得 PASS；空明细和含混混合弃答。 | 包 50/50；静态及模拟级。 | **返修自检 PASS**；共享包复合门面目前未接入生产路由，生产接线须另行独立取证。 |
| SAFE-05 | 原实施者自测不能代替复核。 | 冻结依赖安装，在隔离候选保留日志、检查 Schema/引用。 | 相关测试、静态、治理四检均通过。 | `pnpm install --frozen-lockfile` 0；包 50/50、集成 120/120、全仓 typecheck 0；切片 ESLint/Prettier 0；治理四检 PASS（`ACI-0289-R1-governance.log`）。 | **返修自检 PASS**；非作者在干净 detached 目录独立重跑待办。 |
| SAFE-06 | 无真实运行环境证据。 | 保持失败关闭及上线门禁；不模拟真库/真身份/浏览器为已验证。 | 不进行真实患者/生产操作。 | PostgreSQL、Medplum/Dex、浏览器 E2E、生产加载 `NOT_RUN`。 | `GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 有效。 |

## 交给下一位复核者

按 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` §0.1 沿用 `VR-028901` 的 SAFE-00～SAFE-06 与 R1-F01～F04。先核对绑定 JSON 与 exact Candidate/Parent/29 个累计路径，随后在新的干净 detached 检出重跑受影响测试、全仓 typecheck、切片静态与治理四检；对共享包未接生产路由的边界照实标 `UNVERIFIED`，不要把模拟级 PASS 提升成真实集成或生产就绪。非返修者才能作最终技术裁决；随后才可能进入项目所有者人类门禁。无 merge/push/deploy 授权。
