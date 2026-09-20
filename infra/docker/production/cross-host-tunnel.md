# 跨机自愈加密通道（ACI-0248）

状态：`DRAFT / TUNNEL_LISTENER_ENABLED / HOST_KEY_CONSOLE_VERIFIED / SELF_HEAL_VERIFIED / GO_LIVE_WITHHELD`
证据上限：主机侧 **持久隧道已启用且自愈已验证**（`VR-024808 PASS / AP-024803 ACCEPTED`）；2026-09-20 `cursor@host` 演练中断 tunnel 会话，systemd 自动重连（`NRestarts=1`），由 `antigravity@host` 穿透实机复核通过。**不是** `PRODUCTION-READY`。
临床机 Integration 访问经营机 ERPNext 的唯一规划路径：由 `systemd` 托管的非交互 autossh 本地转发，把经营机 `127.0.0.1:8104` 映射到临床机 `127.0.0.1:8104`。经营机 ERP、MariaDB 和 Redis 不绑定公网。

禁止：临时手工 `ssh -L`、关闭主机密钥校验、口令登录、开放公网 8104/3306、把隧道私钥提交到 Git。

## 1. 固定拓扑

```text
Integration container
  -> clinical host 127.0.0.1:8104
  -> systemd autossh (key-only, strict known_hosts)
  -> operations host SSH
  -> operations host 127.0.0.1:8104
  -> ERPNext frontend
```

该拓扑与 `compose.operations.yml` 的 `127.0.0.1:8104:8080` 保持一致，不使用未监听的跨机私网地址作为 ERP 目标。

## 2. 临床机文件

以下文件只在纯净重装后的临床机 `/etc/clinic-os/` 创建，权限由 root 管理，不回传仓库：

| 文件             | 权限       | 内容                                                        |
| ---------------- | ---------- | ----------------------------------------------------------- |
| `tunnel.env`     | `0640`     | `OPERATIONS_HOST=<经营机地址>`                              |
| `tunnel_ed25519` | `0600`     | 专用转发私钥，不复用管理员登录密钥                          |
| `known_hosts`    | `0644`     | 经营机 SSH 主机公钥；指纹须与云控制台/第二可信通道核对      |
| systemd unit     | root-owned | 复制 `clinic-erp-tunnel.service.example` 后再由人类批准启用 |

`known_hosts` **MUST NOT** 只靠当前网络会话盲信。可采集候选主机键，但 **启用前 MUST** 用腾讯云控制台或另一独立可信通道核对指纹，并把核对结果记入交接。工作站 `known_hosts` 与同一次 SSH 读到的主机公钥交叉比对 **不算** 闭合该门禁。

`ssh-keygen -l` 输出是：位数 `SHA256:`指纹 注释 `(算法)`。**只比指纹**。注释是标签：主机公钥文件常为 `root@主机名`，`known_hosts` 常为 IP；注释不同是预期，不算不匹配。

2026-09-20 所有者独立通道核验：经营机 `/etc/ssh/ssh_host_ed25519_key.pub` 与临床机 `/etc/clinic-os/known_hosts` 的 ED25519 `SHA256` 指纹一致；注释分别为 `root@VM-0-5-debian` 与 `154.8.237.187`。状态：`HOST_KEY_CONSOLE_VERIFIED`。这 **不是** 自愈已验证，也 **不是** 隧道闭环验收通过。

## 3. 经营机最小转发账号

创建无管理权限的 `tunnel` 账号。其 `authorized_keys` 只允许转发 ERP loopback：

```text
restrict,port-forwarding,permitopen="127.0.0.1:8104" ssh-ed25519 <PUBLIC_KEY_PLACEHOLDER>
```

sshd 对该账号保持口令登录关闭，并限制来源为临床机公网地址。该账号不得拥有 sudo、交互运维权限或访问数据库文件的权限。

## 4. systemd 失败关闭

仓库示例 unit 包含：

- `EnvironmentFile=/etc/clinic-os/tunnel.env`
- `BatchMode=yes`，禁止等待口令或交互提示
- `StrictHostKeyChecking=yes` 与固定 `known_hosts`
- `ExitOnForwardFailure=yes`
- `ServerAliveInterval=30` / `ServerAliveCountMax=3`
- `Restart=always`
- 启动前检查私钥和 `known_hosts` 非空

语义必须分开，禁止把 `systemctl is-active` 当成 ERP 可用：

- `OPERATIONS_HOST` 缺失、私钥/`known_hosts` 缺失、SSH 会话建立失败，或**本机** `127.0.0.1:8104` 转发监听未能建立时，unit **MUST** 失败并按 `Restart=always` 重试。`ExitOnForwardFailure=yes` 只覆盖这一层。
- 远端 ERP 进程未监听 `127.0.0.1:8104` 时，autossh unit **可以保持 active**（本地转发口已占用）。此时临床机回环 8104 可被连上，随后通道被对端重置；`frappe.ping` 失败。这 **不是** unit 故障，也 **不是** ERP ready。
- Integration 的 ERP writer **MUST** 在 ERP 不可达时失败关闭，不得因 tunnel unit active 而伪造库存、收费或对账成功。

## 5. 装配后验证

所有者已授权 N2-2 主机侧装配后，可执行 1–3 与 5。第 4、6 步仍须 ERP/Integration 在场，且第 6 步须另授；**不得**为演练而长时间停掉经营机整段 `sshd`（会锁死运维登录）。

1. `systemd-analyze verify /etc/systemd/system/clinic-erp-tunnel.service`
2. `systemctl enable --now clinic-erp-tunnel.service`
3. `systemctl is-active clinic-erp-tunnel.service` — 只证明持久转发已启用，不证明自愈，不证明 ERP ready
4. 经营机 ERP 监听后，在临床机只读请求 `http://127.0.0.1:8104/api/method/frappe.ping`
5. 确认经营机公网 8104/3306 不可达。公网不通若仅因无监听或云侧边界，**不算**主机防火墙已收口
6. 自愈演练（另授）：中断 **tunnel 会话**（不要关死 root SSH），确认 unit 自动重连；Integration 报依赖不可用且不产生写入成功回执。`NRestarts=0` 时只能写 **持久隧道已启用**，不得写 **自愈已验证**

2026-09-20 15:28 GMT+8 `cursor@host` 按所有者「批准授权执行」做第 6 步：仅 `kill` 临床机 `clinic-erp-tunnel` 的 ssh 子进程 `280128`，未停经营机 `sshd`。中断期间宿主与 Integration 对 `127.0.0.1:8104` / `host.docker.internal:8104` 均为 `ECONNREFUSED`；约 8 秒后 unit `active`，`NRestarts=1`，新 MainPID `352669`，宿主与容器 `frappe.ping` 恢复 `pong`。经营机发票/出库水位仍为 `ACC-SINV-2026-00004` / `MAT-STE-2026-00004`。证据：`.agents/work-items/evidence/ACI-0248-selfheal-rehearsal.md`。

2026-09-20 16:30 GMT+8 `antigravity@host` 完成非实施者独立实机复核（`VR-024808 PASS / AP-024803 ACCEPTED`）：实测双机证实 `NRestarts=1`，journalctl 记录中断 6 秒后自动重连成功；`frappe.ping` 与容器内连通性恢复 pong；经营机 `sshd` 保持 16h+ 稳定运行；ERPNext MariaDB 水位（SINV=4, PAY=3, STE=4, Bin=73.0）零漂移；公网全部业务端口 HTTP 000 拒绝。跨机自愈正式晋级为 **`SELF_HEAL_VERIFIED`**。生产启用仍严格保持 `GO_LIVE_WITHHELD`。未改 DNS、未 push、未开 80/443。

未获对应步骤授权前，不执行该步骤，不改 DNS，不启动业务 Compose。
