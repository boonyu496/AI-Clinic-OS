# ACI-0249 实施者自测：N3 医生端回环/SSH 走查

状态：`IMPLEMENTED_CANDIDATE / LOGIN_WALL / LIVE_IDP_WITHHELD / GO_LIVE_WITHHELD`  
实施者：`cursor@host`  
时间：2026-09-20 16:55 +08:00  
证据上限：真实浏览器打开员工登录壳并点到 OIDC 跳转。**不是** P0 就诊闭环浏览器 E2E，**不是** `E2E-VERIFIED`，**不是** `PRODUCTION-READY`。

## 授权与红线

- 所有者指令：「开启 N3 医生端真实浏览器走查与联调」。
- 凭证：`.agents/work-items/human-gates/ACI-0249-owner-execution-authorization.json`。
- 未改 `clinic.boonai.cn` 公网 DNS；未 `git push`；未装宝塔；未导入真实患者；未把 `staticPasswords` 写入仓库 Dex。
- 主机 Nginx 只绑定 `127.0.0.1:80` / `:443` / `:8080`。公网 `0.0.0.0:80/443` 在纠偏后 **无监听**。

## 主机侧

1. 临床机原先无 Nginx、无 `/opt/clinic-os/current/site`。Integration `127.0.0.1:3001` 与 Dex `127.0.0.1:5556` 已在。
2. Dex issuer 仍为 `https://clinic.boonai.cn/dex`；callback 仅 `https://clinic.boonai.cn/auth/callback`；client id `ai-clinic-doctor-web`。`enablePasswordDB: true`，无仓库 `staticPasswords`。
3. 安装 Debian `nginx` 后，apt 默认站点曾短暂监听 `0.0.0.0:80`（欢迎页 615 字节）。已 `systemctl stop`、删除 default site、仅保留 loopback 配置后重启。当前 `ss`：`127.0.0.1:80`、`127.0.0.1:443`、`127.0.0.1:8080`；`PUBLIC_BIND_ABSENT`。主机 `CLINIC-OS-INPUT` 仍无 80/443 ACCEPT。
4. 回环自签证书只放 `/etc/clinic-os/loopback-tls/`，未入库。
5. 静态站：`/opt/clinic-os/current` → `releases/n3-loopback-20260920`；资源 `index-Cyyl9v7N.js` / `index-CEXJlkXk.css`。OIDC 已打进生产 issuer。
6. 临床机回环：`https://127.0.0.1/api/health/live` 与 `ready` 为 ok；`identityRuntime=production_verified`。`https://127.0.0.1/dex/.well-known/openid-configuration` issuer 为 `https://clinic.boonai.cn/dex`。
7. 工作站 `curl --resolve clinic.boonai.cn:443:127.0.0.1` 访问 Dex `/dex/auth` 返回 302 + “Log in with Email”。未提交任何口令。无 live 员工账号。

## 工作站浏览器

1. SSH `-L 127.0.0.1:443:127.0.0.1:443`、`:80`、`:8080` 成功。
2. 写系统 hosts `127.0.0.1 clinic.boonai.cn` **失败**（无管理员权限）。工作站解析 `clinic.boonai.cn` → `198.18.0.64`（MaoMaoCloud fake-ip），**不是**临床机。
3. Cursor 浏览器打开 `https://127.0.0.1/` 因自签证书停在 `chrome-error://chromewebdata/`。
4. 打开 `http://127.0.0.1:8080/`：员工登录壳「员工安全登录」+「使用员工账号登录」。无本地角色切换。
5. 点击登录后跳向 `https://clinic.boonai.cn/dex/auth`，浏览器再次 `chrome-error`。登录墙成立：`DNS_WITHHELD` + 无管理员 hosts + live IdP 无员工。

## 未做

- 未创建生产 Dex 用户或 TOTP 种子。
- 未走 Quick Visit / 签方 / 收费 / 发药浏览器路径。
- 未开放公网 80/443，未改 DNS，未 push。

## 建议独立复核核对

- `ss -lntn` 仅 `127.0.0.1:80/443/8080`，无 `0.0.0.0:80/443`。
- 公网 `curl` 临床机 80/443 仍无业务 HTTP。
- 浏览器登录壳可复现；OIDC 跳转在无 hosts 时失败关闭。
- 仓库 Dex 示例仍无 `staticPasswords`。
