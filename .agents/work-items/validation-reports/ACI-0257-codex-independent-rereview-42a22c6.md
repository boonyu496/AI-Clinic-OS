# ACI-0257 非实施者独立复审（exact SHA 42a22c6）

- 报告编号：`VR-025703`
- 工单：`ACI-0257`
- 实施主体：`cursor@host`
- 独立复核主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 22:49–23:10 +08:00
- 候选 SHA：`42a22c6e64d1433f9a28c6d47bf59be017e70c5c`
- 父提交：`a70c685f49ca0384de0828be09f66bc7e0ee3bd9`
- 隔离目录：`C:\Temp\clinic-aci0257-rereview-42a22c6-v2`，detached HEAD；候选文件未修改

## 裁决

**`FAIL / REQUEST_CHANGES / MERGE_NOT_AUTHORIZED / GO_LIVE_WITHHELD`**

VR-025702 要求的 exact-SHA live GET-only 功能重算已经完成并通过：`SYN-PARACETAMOL` 的 `stock_uom=Nos`，`tablet@1` 与 `片@1` 一致；FEFO 返回 `READY`、`requestedUnit=片`、`BLOCK_CODE=none`；前后只有允许的员工登录会话计数增加 1，发药核验、扣库和收费计数保持 0。但候选仍有确定的格式门禁失败，而且仓库外包所称的“只读 SSH identity”实际是没有 server-side 限制的 root key；候选 helper 也仍含可写远端命令。不得 merge、push、deploy 或执行 POST 发药/库存/收费。

## 已通过

1. **exact 候选：** 隔离树 HEAD、唯一父提交与任务声明一致；工作树 clean；相对父提交 14 个路径均在 ACI-0257 允许范围；`git diff --check` PASS。
2. **外部引用哈希：** `verify-hashes.cjs` 对 WorkItem、TaskRequest、AgentOutput、授权、证据、operator note、前序复核和 5 个工件共 12 个引用复算，全部 `match=true`。
3. **语法与治理：** 两个 Node helper `--check`、5 个 shell 脚本 `bash -n`、bench Python AST、`validate:agent-governance`、`validate:work-items`、`validate:handoffs`、敏感日志自测与正式扫描全部 PASS。
4. **portable/fail-closed 输入：** 仓库外包实际存在；私钥 ACL 仅允许当前所有者读取；`known_hosts` 的 ED25519 指纹为 `SHA256:ls0q2GcLR10/v8k04nLys/oqyi0i3qibNIYnr10nloc`，与登记值一致；缺少必需环境变量时 helper 在 SSH 前退出 1；受控输入下 `StrictHostKeyChecking=yes` 的 SSH readback 成功。
5. **独立 Item/UOM 读回：** `ITEM_HTTP=200`、Item 启用、批次管理、`stock_uom=Nos`；`Nos@1`、`tablet@1`、`片@1`；三个 UOM master 均 HTTP 200。
6. **独立浏览器 GET-only：** 员工 OIDC + TOTP 登录成功；既有合成 Encounter 只读恢复；`dispense-verification` GET 200，`FEFO_OUTCOME=READY`、`FEFO_MAPPING_OUTCOME=UNIQUE`、`FEFO_BLOCK_CODE=none`、`FEFO_REQUESTED_UNIT=片`、推荐批次与预览均存在；billing service-items GET 200。
7. **零下游写入：** live 前后 `prescription_draft=4`、`prescription_signed=3`、`dispense_verification=0`、`stock_posting=0`、`billing_charge=0`；只有明确允许的 `staff_session=28→29`。
8. **公网边界：** 显式绕过本机 HTTP/HTTPS 代理后，从复核机直连 `82.156.85.60:80/443` 均超时且 HTTP 000，符合 DROP 申报。

## 一次性返修清单

### P1-1：本次变更仍有两份治理文档未通过 Prettier

对 exact SHA 运行定向格式检查：

```text
[warn] .agents/work-items/handoffs/HANDOFF-INDEX.md
[warn] docs/governance/NEXT-TASK-ROADMAP.md
[warn] Code style issues found in 2 files.
```

最小修复：只对上述两份文件执行项目固定版本 Prettier；重新运行本报告的定向 Prettier、治理四检、`verify-hashes.cjs` 与 `git diff --check`。不得顺带改业务代码或环境。

### P1-2：“read-only SSH identity”没有服务端只读约束，helper 仍可写远端主机

复核使用包内私钥成功以 `root@82.156.85.60` 执行任意命令；该公钥在 `/root/.ssh/authorized_keys` 中没有 `restrict`、forced-command、`no-pty` 等选项（`AUTHORIZED_KEY_OPTIONS=none`）。因此 `REVIEWER-LIVE.md` 与 AgentOutput 所称的“read-only SSH identity”不是技术上成立的只读凭据，只是使用者自律。包内 `known_hosts` 还继承了允许 `Authenticated Users` 修改的 ACL，不能单独承担不可篡改的主机键信任锚。

此外，`output/playwright/aci-0257/load-and-run-get-only.cjs` 的凭据读取命令以 `install -d -m 700 /root` 开头；该命令可创建目录或修改目录权限，与 GET-only 声明不符。本次运行观察到 `/root` mode 与 mtime 未变，但这不能证明命令本身只读。

最小修复边界：

1. 由所有者/主机运维通过仓库外受控流程签发**独立 reviewer key**，在服务端使用 `restrict` + forced-command/固定只读 allowlist（至少只允许受控的凭据读取、Encounter ID、Item/UOM 与计数读回），不得提供通用 root shell；或者提供等价的非 root、最小权限只读接口。
2. 将 reviewer 本地 `known_hosts` 及其目录 ACL 收紧为复核主体只读/所有者可写，并从独立受信通道核验主机键；不得只依赖实施者可写文件的自述。
3. 把 helper 的 `install -d -m 700 /root` 替换为纯 `test`/`stat` 预检；缺目录、权限或文件时 fail closed，不得尝试修复主机状态。
4. 在新 exact SHA 上复测：错误 key/错误 host key/缺 env 均在读取凭据前失败；受限 reviewer key 无法执行 allowlist 外命令；正常路径仍完成 live GET-only，且下游计数零增长。

主机 authorized_keys/ACL 的修改是外部基础设施变更，本复核未执行；须由项目所有者另行授权并由非实施者复验。

## 独立执行结果

| 检查                                         | 结果                                                               |
| -------------------------------------------- | ------------------------------------------------------------------ |
| exact SHA / parent / clean detached worktree | PASS                                                               |
| 14 个 changed paths / `git diff --check`     | PASS                                                               |
| 12 个外部引用 SHA-256                        | PASS                                                               |
| 治理四检、敏感扫描、语法                     | PASS                                                               |
| helper 缺 env fail-closed                    | PASS                                                               |
| Item/UOM 独立 readback                       | PASS                                                               |
| reviewer live GET-only / FEFO                | PASS                                                               |
| 前后下游计数                                 | PASS（仅 `staff_session +1`）                                      |
| 公网 80/443                                  | PASS（显式 `--noproxy '*'` 后均 timeout / HTTP 000）               |
| 定向 Prettier                                | **FAIL（2 文件）**                                                 |
| reviewer SSH 最小权限                        | **FAIL（无约束 root shell；`known_hosts` ACL 过宽；helper 可写）** |
| 完整 P0 E2E / 生产 / 现场                    | NOT TESTED / WITHHELD                                              |

## 下一次交接要求

实施者仅修复 P1-1；项目所有者/主机运维另行授权并完成 P1-2 的最小权限凭据与信任文件装配，实施者再移除 helper 的可写命令并冻结新 exact SHA。由非 `cursor@host` 复核者在新 SHA 和受限凭据上重跑静态门禁、权限负例与 live GET-only。在此之前 ACI-0257 保持 `AWAITING_VALIDATION / FAIL / REQUEST_CHANGES`，不得 merge、push 或 deploy。
