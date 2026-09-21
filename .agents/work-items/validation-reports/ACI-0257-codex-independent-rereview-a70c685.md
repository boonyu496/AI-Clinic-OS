# ACI-0257 非实施者独立复审（exact SHA a70c685）

- 报告编号：`VR-025702`
- 工单：`ACI-0257`
- 实施主体：`cursor@host`
- 独立复核主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 21:39–21:44 +08:00
- 候选 SHA：`a70c685f49ca0384de0828be09f66bc7e0ee3bd9`
- 父提交：`7110ef51c24e4726ec855c0c085889577a2acf23`
- 隔离目录：`C:\Temp\clinic-aci0257-rereview-a70c685`，detached HEAD；候选文件未修改

## 裁决

**`FAIL / REQUEST_CHANGES / MERGE_NOT_AUTHORIZED / GO_LIVE_WITHHELD`**

VR-025701 的 exact SHA、真实外部哈希、bench fail-closed/事务和 ACI-0256 治理红灯已基本修复；但当前候选仍有一个确定的格式门禁失败，且“可由非实施者执行的独立 live GET-only 取证入口”没有闭环。不得 merge、push、deploy 或执行 POST 发药/库存/收费。

## 已通过

1. **exact 候选：** 隔离树 HEAD、唯一父提交与任务声明一致；工作树 clean；相对父提交 22 个路径，均在 ACI-0257 治理/证据/走查允许范围；`git diff --check` PASS。
2. **外部引用哈希：** `verify-hashes.cjs` 对 WorkItem、TaskRequest、AgentOutput、授权、证据、operator note、GET-only helper、hash helper 与 bench 脚本共 10 个引用复算，全部 `match=true`。
3. **bench fail-closed：** 静态审查确认先校验 Item 存在/启用、`stock_uom=Nos`、`tablet@1` 与 `片` 无冲突，再开始事务；后置检查失败 rollback，成功最后 commit。
4. **对抗性负例：** 独立 fake-frappe 探针验证：缺 `tablet` 零写入、冲突 `片@2` 零写入、已存在 `片@1` 零写入、后置检查失败 rollback 且零 commit、正常路径仅在后置检查通过后 commit；5/5 PASS。探针只存在于临时复核目录，运行后已删除。
5. **治理门禁：** `validate:agent-governance`、`validate:work-items`、`validate:handoffs`、敏感日志自测和正式扫描全部 PASS；ACI-0256 的 validation/acceptance refs 与 handoff 状态已对账。
6. **语法：** JSON 解析、两个 Node helper `--check`、5 个 shell 脚本 `bash -n`、bench Python AST 解析全部 PASS。
7. **公网边界：** 从复核机直接访问 `82.156.85.60:80/443` 均超时且 HTTP 000，符合 DROP 申报；未改 DNS/Nginx/公网规则。

## 一次性返修清单

### P1-1：新增 hash helper 未通过格式门禁

对冻结候选运行定向 Prettier：

```text
[warn] output/playwright/aci-0257/verify-hashes.cjs
[warn] Code style issues found in the above file.
```

最小修复：只对 `output/playwright/aci-0257/verify-hashes.cjs` 执行 Prettier，重新计算并更新 AgentOutput 对该 helper 的 SHA-256、AgentOutput 文件 SHA-256 及 WorkItem `agent_output_ref`，再运行 `verify-hashes.cjs`、定向 Prettier、治理四检与 `git diff --check`。冻结新的 exact SHA；不得顺带改业务代码或环境。

### P1-2：独立 live GET-only 入口仍不可由本复核主体执行

`output/playwright/aci-0257/load-and-run-get-only.cjs` 仍硬编码 `C:\Users\陈雨\Downloads\manus.pem`。该路径在当前复核主机不存在；临床机当前 22 端口 ED25519 主机键也未登记在本机可信清单。实际运行在读取任何合成凭据前退出 255：

```text
Warning: Identity file C:\Users\陈雨\Downloads\manus.pem not accessible
Host key verification failed
```

这意味着 VR-025701 要求的“非实施者可运行的 secret-safe GET-only 取证入口”以及工单本身要求的独立 live Item/UOM、FEFO 和零下游写入重算仍未完成。实施者原 live 证据和 bench 重放不能代替非实施者验收。

最小修复边界：

1. helper 从显式环境变量读取 reviewer-local 私钥路径和受控 `known_hosts` 路径；两者缺失时明确 fail closed，不得提供仓库默认密钥、不得使用 `StrictHostKeyChecking=no` 或 `accept-new`。
2. 项目所有者通过仓库外受控渠道为复核主体提供只读 SSH 凭据和经控制台/独立通道核验的临床机 host-key 条目；秘密和私钥不得进入仓库、命令输出或交接。
3. 非 `cursor@host` 复核者独立执行：Item/UOM 读回 → 计数基线 → 既有合成 Encounter 的 GET-only FEFO → 计数复核。必须确认 `stock_uom=Nos`、`tablet@1`、`片@1`、`FEFO_BLOCK_CODE=none`、`requestedUnit=片`，且 `dispense_verification` / `stock_posting` / `billing_charge` 不增加；只允许明确记录的登录会话增量。

## 独立执行结果

| 检查                                         | 结果                                     |
| -------------------------------------------- | ---------------------------------------- |
| exact SHA / parent / clean detached worktree | PASS                                     |
| 22 个 changed paths / `git diff --check`     | PASS                                     |
| 10 个外部引用 SHA-256                        | PASS                                     |
| bench 5 组对抗性事务探针                     | PASS                                     |
| 治理四检与敏感扫描                           | PASS                                     |
| Node / shell / Python 语法                   | PASS                                     |
| 定向 Prettier                                | **FAIL（1 文件）**                       |
| reviewer live GET-only                       | **BLOCKED（私钥缺失、host key 未受信）** |
| 完整 P0 E2E / 生产 / 现场                    | NOT TESTED / WITHHELD                    |

## 下一次交接要求

实施者只修复 P1-1 的格式及随之变化的真实哈希，并把 P1-2 helper 改为显式、fail-closed、reviewer-portable 的凭据/known_hosts 输入；随后冻结新 exact SHA。项目所有者须通过仓库外受控渠道提供可独立使用的只读凭据与已验证 host key。由非 `cursor@host` 在新 exact SHA 上复审并完成 live GET-only；在此之前 ACI-0257 保持 `AWAITING_VALIDATION / FAIL / REQUEST_CHANGES`，不得 merge、push 或 deploy。
