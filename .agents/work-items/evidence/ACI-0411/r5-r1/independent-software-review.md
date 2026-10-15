# ACI-0411 R5-R1 独立软件复核

结论：**PASS / SOFTWARE SUCCESSOR ONLY / AWAITING NEW EXECUTION AUTHORIZATION**。本次未发现阻断该软件后继交付的新增缺陷。它修复了旧候选两个已证软件问题，可以准备新的单次执行许可；不证明真实 native 作业已经通过，不批准执行，也不签收整体 ACI-0411。

审核主体：独立子代理 `aci0411_r5r1_review`，非本候选实施者。此报告不是 Cursor 正式 VR、owner 决定、最终验收或生产放行。本报告范围内的 PASS 不能替代这些门禁。

## 固定对象与隔离

- Source：`7d3db230a47ea703e027d40fa9673a416d128348`。
- 直接 Parent：`cc80c762abcfd7fccc38d4939f0084d6eb9a456b`。
- 累积 review base：`2f79d7f6f50b88ee064c4a77d0d7af0f29cb42ca`。本次审查 base 至 source 全部 14 路径，不只看最后一笔提交。
- Source tree：`77775d545a6713e522b92e94cdba82d541ce97f6`。
- 新闭合 11 源 bundle SHA256（7 R5 runtime 加 4 冻结 R2）：`d1c517941f4269a198f053a2f964b118fe2f86361971664e6840a9acdc8dc804`，由审核者独立读取 Git 字节并重算。
- 原分支 `codex/aci0411-r5-r1-launcher` 仅用于发现对象；验证在 `C:/Temp/aci0411-r5r1-review-private` 的 detached exact SHA 干净副本进行。独立 clone 使用 shared object store，检出文件独立；开始和完成的 tracked/untracked 状态均干净。
- 已读独立复核规范、在岗锁、最新长期交接、工单、R5-R1 TaskRequest/AgentOutput/全部新增证据、模块 README、文档状态索引、ADR052 DRAFT、旧实际执行独立报告及全部累积差异。共享锁由父代理持有，本子代理未改共享锁、候选源码、正式治理记录或交接。

## 修复核验与对抗取证

1. **实际失败原件离线红绿成立。** 只读取实际旧 plan，原字节 SHA256 为 `b809e84c35416ff5780afb54b410bb3940c2c2c93096d8ca4e490ed6fd0272b4`。旧源码 `12327330f74c200f5badd20c75be122cc1cec5fd` 在调用 Docker 前即复现 SyntaxError，line 3、offset 58。后继在相同 subprocess 截获边界 compile 通过，AST 字面量还原后的整个 plan 与原计划相等，11 个 bundle base64 逐一解码后的 SHA256 全相等。没有调用 `launch(plan)`，没有调度旧 run，也没有使用旧许可执行任何 native 操作。
2. **生成脚本的数据不再被递归替换。** 完整差异确认 stage、execute、probe、termination postcheck 均改为先赋字面量数据再接固定脚本，已嵌入的 payload 后没有 `.replace()`。包含 PLAN/BUNDLE/RUN/PREPARED、引号、反斜杠、换行和中文的字面量能原样还原。原 witness ack 也是安全字面量加 base64，没有递归替换。
3. **不遗漏 LIVE 分支。** 除候选五项回归外，审核者在私有探针中驱动实际 `execute_job` 的模拟 LIVE_NATIVE_OBSERVED 分支，从实际 subprocess/Popen 边界截获 stage、execute、probe 和 ack，逐个 compile，核执行参数、run_path、expected_exe；ack 中 base64 解码值与实际返回 witness 相等，目标路径原样保持。此新增探针在 Linux root 下再次通过，未将脚本送入 Docker。termination postcheck 的生成脚本由候选回归另行截获和还原核验。
4. **CLI 修复成立。** 审核者用独立 subprocess 重现旧入口缺 `sys`：稳定失败 JSON 后 exit 1，stderr 含 `NameError: name 'sys' is not defined`；后继相同缺失计划入口 exit 2、同一 typed JSON、stderr 空。五项回归还从实际 subprocess 入口核对替代 launch 边界 success 0/refusal 2，以及实际生成 execute 脚本对账成功 0/失败 2。后两者是替代执行边界的模拟验证，不是真实备份成功。
5. **冻结与 fail-closed 边界保持。** Git 全差异只有一个 runtime `launch_job.py` 改动；其余六个 R5 runtime、四个冻结 R2 源与 `test_native_job.py` 字节保持。固定 identity、既有审批/新 run、30 秒/128 MiB、六事件审计、host-only HMAC、失败留证、父死与 guard、服务对账及原归档/R4 消费路径未被放宽。没有改 R2/backend/V1/R4 原件、旧 AP/VR、业务权限、临床确认、迁移或依赖。
6. **范围补件保持原接受链。** 逐对象对比需求账本：仅 REQ-W12 的 allowed_change_paths 末尾追加 README、launch_job.py、test_launcher.py 三个精确路径，撤销这三项后整本 JSON 与 base 完全相等；原状态、接受链、验收条件及批次 B3 保持。当前 WorkItem 仍 AWAITING_VALIDATION，AgentOutput 仍 DRAFT/NOT_RUNTIME_VERIFIED，未把待复核请求冒充正式独立报告。

## 独立执行检查

| 检查 | 实际结果 |
| --- | --- |
| `wsl -d Ubuntu-24.04 -u root -- python3 -B /mnt/c/Temp/aci0411-r5r1-review-private/infra/operations/aci-0411/r5/test_launcher.py` | 5/5 PASS，1.147s |
| 同目录 `test_native_job.py` | 19/19 PASS，1.435s；无 skip |
| `python -B C:/Temp/aci0411-r5r1-review-private-probe.py` | PASS：实际旧 plan/CLI 红绿、14 路径、3 schema、自哈希、18 个 repo 引用原字节 hash、账本精确差异、bundle、7 runtime compile |
| `wsl -d Ubuntu-24.04 -u root -- python3 -B /mnt/c/Temp/aci0411-r5r1-review-private-live-probe.py` | LINUX_MOCK_LIVE_BRANCH_AND_ACK=PASS |
| `node .agents/scripts/check-governance.mjs` | PASS，13 agents/5 schemas；automatic runtime DEFERRED |
| `node .agents/scripts/check-work-items.mjs` | PASS；automatic runtime DISABLED |
| `node .agents/scripts/check-request-fulfillment.mjs --base 2f79d7f6f50b88ee064c4a77d0d7af0f29cb42ca` | PASS，requirements=31/changed_paths=14 |
| `node .agents/scripts/check-handoffs.mjs` | PASS，tasks=275 |
| `node .agents/scripts/check-sensitive-logs.mjs` | PASS |
| 源至 base `git diff --check` | PASS |
| 独立副本对 14 路径 `prettier --check --ignore-unknown` | PASS，使用现有本地 formatter，不安装或更改依赖 |

三份 schema 实际对象是 WorkItem、TaskRequest、AgentOutput；自哈希采用去掉根 integrity_sha256 后的 canonical JSON SHA256，同时核对所有新增 JSON 自哈希。18 个引用均按所指文件原字节核验。个人探针不属于候选源码，未提交或替换既有测试。

首次 Windows 私有探针到本地临时文件写入时遇到 OS 无 O_NOFOLLOW；这是探针平台限制。Windows 后续模拟仅为字符串/AST比对临时替代该常量；Linux LIVE/ack 探针及 24 项候选测试均未做此替代。一次独立探针自身 AST 取值笔误也在私有探针内修正，未改候选。以上探针修正不作为候选失败或真实 OS 安全能力证据。

全仓 formatter 的四处旧问题由实施者报告，本审核者未将其认作全仓 PASS；已独立核对 `docs/adr/ADR-INDEX.md`、`docs/governance/NEXT-TASK-ROADMAP.md`、`docs/README.md`、`infra/operations/aci-0411/r5/owner-approval.template.json` 在 base/source 的 Git 对象无差异。本次没有运行全仓 TS typecheck/build/E2E，因无 TS、API、UI 或依赖变更；运行了全部受影响 Python runtime compile 和本切片全部回归。没有据切片通过声明全仓 CI 已绿。

## 14 路径

```text
.agents/work-items/ACI-0411.json
.agents/work-items/agent-outputs/ACI-0411-r5-r1.json
.agents/work-items/evidence/ACI-0411/r5-r1/actual-plan-red-green.json
.agents/work-items/evidence/ACI-0411/r5-r1/continuation-scope.md
.agents/work-items/evidence/ACI-0411/r5-r1/independent-review-request.md
.agents/work-items/evidence/ACI-0411/r5-r1/schema-check.json
.agents/work-items/evidence/ACI-0411/r5-r1/test_launcher-linux.txt
.agents/work-items/evidence/ACI-0411/r5-r1/test_native_job-linux.txt
.agents/work-items/evidence/ACI-0411/r5-r1/verification.json
.agents/work-items/task-requests/ACI-0411-r5-r1.json
docs/governance/REQUEST-FULFILLMENT-LEDGER.json
infra/operations/aci-0411/r5/README.md
infra/operations/aci-0411/r5/launch_job.py
infra/operations/aci-0411/r5/test_launcher.py
```

## 证据等级与后续边界

本次最高证据等级是 **静态分析 + 本地 Linux 合成/替代边界测试**。没有 SSH、ERP HTTP、DB/Redis、Docker、SQL/native dump、锁、部署、清 cache、赋权或重启调用；没有读取或回传归档 SQL、患者数据或秘密。ERP 经营事实、Medplum 临床事实和知识事实归属保持；本次没有 API、迁移、权限或临床业务行为变更。

真实原 site 备份权限、全局锁获取/实际时长、真实格式/体积/引擎/完整表集合/归档/cutoff、非空 UP 展开、旧 R4/409 freshness、全 catalog 及历史一致性都未由本报告验证。400 五项、历史 BLOCKED、整体 ACI-0411 REQUEST_CHANGES 与 GO_LIVE_WITHHELD 继续保持。

旧 run `aci0411_r5_7bf0b9bdccc38aade773f628` 的单次许可已耗尽，禁止重试或据其改源重跑。下一步只能准备绑定本报告、新 exact source、新 bundle、复验后的执行 context 及唯一新 run 的明确单次 owner 执行授权；授权前不调用真实作业。本报告未审批这一步，也不把历史 context 承诺当作当前现场复验。
