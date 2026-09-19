# 跨机自愈加密通道（ACI-0248）

状态：`DRAFT / TUNNEL_CATALOG_ONLY / LIVE_ASSEMBLY_WITHHELD`  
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

`known_hosts` 不得只靠当前网络会话盲信。可采集候选主机键，但启用前必须用腾讯云控制台或另一可信通道核对指纹。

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

`OPERATIONS_HOST` 缺失、私钥/主机键缺失、远端 8104 不可达或转发建立失败时，unit 必须保持失败并重试；Integration 的 ERP writer 同时保持失败关闭，不得伪造库存、收费或对账成功。

## 5. 装配后验证（另行部署授权后）

1. `systemd-analyze verify /etc/systemd/system/clinic-erp-tunnel.service`
2. `systemctl enable --now clinic-erp-tunnel.service`
3. `systemctl is-active clinic-erp-tunnel.service`
4. 在临床机只读请求 `http://127.0.0.1:8104/api/method/frappe.ping`
5. 确认经营机公网 8104/3306 不可达
6. 主动停止经营机 SSH，确认 unit 自动重连且 Integration 报依赖不可用，不产生写入成功回执

未获另行部署授权前，不执行上述命令，不 SSH 两台主机。
