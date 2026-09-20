# ACI-0248 跨机隧道自愈演练（实施者自测）

- 证据编号：实施者自测，不是独立复核
- 工单：ACI-0248
- 授权：AP-024802 / APR-ACI0248-EXEC-SELFHEAL-20260920（所有者指令「批准授权执行」）
- 执行身份：`cursor@host`
- 时间：2026-09-20 15:28 GMT+8
- 结论：`SELF_HEAL_REHEARSAL_EXECUTED / AWAITING_VALIDATION / SELF_HEAL_UNVERIFIED / GO_LIVE_WITHHELD`
- 禁止：不得由实施者最终验收；不得标 `PRODUCTION-READY`

## 做法

只中断临床机 `clinic-erp-tunnel.service` 的 ssh 子进程，不停止经营机 `sshd`，不改 DNS，不开 80/443。

## 基线

- unit `active`，MainPID `280124`（autossh），ssh 子进程 `280128`，`NRestarts=0`
- 宿主与规划路径 `frappe.ping` → `{"message":"pong"}`
- 经营机 `sshd` listener PID `2452`；`tunnel` 会话 `295703`/`295709`；root 会话另在
- ERP 水位：`sinv=4` `pay=3` `ste=4`；`ACC-SINV-2026-00004`；`MAT-STE-2026-00004`

## 中断窗口

- `kill 280128`
- unit 进入 `activating / auto-restart`，MainPID `0`
- 宿主 `curl 127.0.0.1:8104`：`Failed to connect` / `http=000`（无监听）
- Integration 容器：`FAIL:TypeError:ECONNREFUSED`
- 无库存/发票成功回执

## 自动重连

- 约 8 秒后 unit 再 `active`
- `NRestarts=1`，新 MainPID `352669`，新 ssh `352689`
- 宿主与 Integration `frappe.ping` 均为 `{"message":"pong"}`
- 经营机 `sshd` 仍 `active`，listener PID 仍为 `2452`；新 `tunnel` 会话 `370093`/`370099`
- ERP 水位仍为 `sinv=4` `pay=3` `ste=4`，最后单据号未变

## 未做

- 非 `cursor@host` 独立复核
- 停全部 sshd
- 真实写路径重放
- push / DNS / 80/443
