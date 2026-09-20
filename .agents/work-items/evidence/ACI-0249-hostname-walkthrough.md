# ACI-0249 主机名联调：https://clinic.boonai.cn（回环/SSH，非公网 DNS）

状态：`HOSTNAME_WALKTHROUGH_REACHED_DEX / LIVE_IDP_WITHHELD / GO_LIVE_WITHHELD`  
实施者：`cursor@host`  
时间：2026-09-20 17:21 +08:00  
所有者授权：`.agents/work-items/human-gates/ACI-0249-owner-hostname-walkthrough-authorization.json`

## 要不要进真实 clinic.boonai.cn？

**要进主机名，不要改公网 DNS、不要开公网 80/443。**

Dex issuer 与 callback 写死为 `https://clinic.boonai.cn/dex` 与 `https://clinic.boonai.cn/auth/callback`。OIDC 联调必须让浏览器使用该主机名。流量仍走工作站 SSH 隧道 → 临床机 `127.0.0.1:443`。

本轮**没有**把 `clinic.boonai.cn` 的公网解析改到 `82.156.85.60`，也没有对互联网开放 80/443。

## 做了什么

1. Playwright 把 `https://clinic.boonai.cn/*` 改写到隧道 `https://127.0.0.1`（本机 Clash fake-ip 会劫持系统 DNS）。
2. 打开 `https://clinic.boonai.cn/` 得到医生端登录壳。
3. 首次 OIDC：Dex 报 `Invalid client_id ("ai-clinic-doctor-web")`。原因是 `dex.yaml` 里 `id: $DEX_OIDC_CLIENT_ID` **不会**在 static client 字段展开，运行时客户端 id 不是 `ai-clinic-doctor-web`。
4. 已把仓库与主机 `/etc/clinic-os/production/dex.yaml.example` 的 public PKCE id 写成字面量 `ai-clinic-doctor-web`（不是密钥），并 `docker restart` Dex。
5. 再次走查：地址栏为 `https://clinic.boonai.cn/dex/auth?...client_id=ai-clinic-doctor-web...`，页面为 Dex「Log in to Your Account」邮箱/口令表单。未提交任何口令。

截图：`.agents/work-items/evidence/ACI-0249-hostname/01-login-shell.png`、`02-after-oidc.png`。

## 未做 / 仍阻塞

- 无 live 员工账号，未建 TOTP，未过 Integration 会话。
- Integration `OIDC_AUDIENCE` 已在主机对齐为 `ai-clinic-doctor-web`；VR-024901 要求仓库 Compose 同步（见合成员工证据）。
- 工作站无管理员 hosts；Cursor 内置浏览器仍会走 fake-ip。
- 未 push、未改公网 DNS、未开公网 80/443。

## 公网对照

- 隧道 `curl --resolve clinic.boonai.cn:443:127.0.0.1` → 200。
- 不带 resolve 的 `https://clinic.boonai.cn/` → SSL 失败 / HTTP 000（fake-ip，不是北京双机）。
- 临床机 `ss`：仅 `127.0.0.1:80/443/8080`。
