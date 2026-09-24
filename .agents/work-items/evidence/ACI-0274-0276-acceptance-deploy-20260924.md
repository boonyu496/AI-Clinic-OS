# ACI-0274 / 0275 / 0276 所有者验收与临床机静态站部署

- 时间：2026-09-24 13:20–13:31 +08:00；执行 AI：`codex@host`。
- 所有者本轮指令：“授权验收合入，部署到服务器，我现在打开服务器测试”。验收记录：`AP-027401`、`AP-027501`、`AP-027601`；独立报告：`VR-027604 = CONDITIONAL_PASS`。本轮直接授权验收满足该报告要求的 owner 对 ACI-0275 模态抽屉裁定核认；软件复核原有边界不变。
- 受验收代码 Candidate：`fa393d4bc2b82906250188d99f9c90ac8e4ce2d3`，Parent：`d715c8aff65bbc7f83c7e22adc20276916c99694`。候选原已在本地 `main`；治理验收提交：`ef38cfbe8fd902694ab6e85108f38a8d6d09b526`。本轮未向 `origin` push；本地 `main` 原先领先 `origin/main` 138 个提交，未将无关历史一并远推。
- 目标：仓库拓扑指定的临床机 `82.156.85.60` 现有 **回环 HTTPS** Doctor Web 静态站 `/opt/clinic-os/current/site`。未触碰经营机。此举用于合成作用域服务器测试，不代表生产上线或解除 `GO_LIVE_WITHHELD`。

## 构建与受控切换

1. 新建干净 detached worktree 精确检出 `fa393d4`，`corepack pnpm install --frozen-lockfile` PASS。用既有回环站公开 OIDC 编译期配置构建：issuer `https://clinic.boonai.cn/dex`，public client `ai-clinic-doctor-web`，redirect `https://clinic.boonai.cn/auth/callback`，租户 `CLN-PROD-001`、诊所 `CLN-MAIN-001`。无 client secret 或患者数据。`corepack pnpm --filter @ai-clinic/doctor-web build` PASS。
2. 新构建 JS 中 `CLN-PROD-001`、`CLN-MAIN-001` 与 `clinic.boonai.cn/dex/auth` 各出现 2 次；`tenant-local`、`clinic-local` 与预览域名 issuer 均为 0 次。构建仅含 `index.html`、一个 CSS、一个 JS。
3. 归档 `doctor-web-fa393d4-oidc-tenant-20260924.tar.gz` SHA-256：`f8a333089940a5a04f3a7923633fac44fb327cd19a462adcbdecd7e245ff86b0`。经已知主机键的 SSH 上传后，远端复算一致；新建 release `/opt/clinic-os/releases/aci0274-0276-fa393d4-oidc-tenant-20260924`，未覆盖旧目录。`nginx -t` PASS。
4. 切换前 `/opt/clinic-os/current` 为 `/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`。核对旧目标后，以新软链接和 `mv -T` 原子切换 `current`，只 reload Nginx。旧 release 保留，作为回退目标；未改 Nginx 配置、Integration、Dex、数据库、DNS 或防火墙。

| 静态文件 | 本地及远端落盘 SHA-256 | 回环 HTTPS 实际返回 |
| --- | --- | --- |
| `index.html` | `878e13145d3ad9daf7b431de000e44bb2820ac36ba053b464cedf59b16b31e1c` | HTTP 200，SHA-256 一致 |
| `assets/index-CmVOZdFj.css` | `77f951b21acadd2b8fcbaecbd18a703bafa065563515d8cfc5a509e11f373c1d` | HTTP 200，SHA-256 一致 |
| `assets/index-Mngzeo8Y.js` | `d171a2a86296fb852c2c229e85229682bdddbe011704fc602b1aa133ac4e9031` | HTTP 200，SHA-256 一致 |

## 切换后核验与访问边界

- `readlink -f /opt/clinic-os/current` 指向上述新 release；旧 release 的 `site` 仍在。Nginx 配置 SHA-256 `cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`，与既有 ACI-0255 证据一致；`nginx -t` PASS。
- 回环 `/health/live` 与 `/health/ready` 均为 HTTP 200，Dex discovery 为 HTTP 200。`ss -lnt` 未见 `0.0.0.0:80/443`，回环 `127.0.0.1:443` 正在监听。
- 域名 `clinic.boonai.cn` 在本工作站解析到 `127.0.0.1`；公网 80/443 门禁未改变。站点现有证书为自签名，标准 curl TLS 校验失败；静态资产核验在受控回环路径使用 `-k`，因此不声明公网 TLS 验收。
- 当前工作站没有现成的本地 443 隧道。自动审批策略拒绝 `Start-Process` 启动后台 SSH 转发；未绕行。用户要从此工作站浏览现有回环站，需自行建立到临床机的本地 443 转发，或使用其已配置的受控访问通道。此处不把服务器静态响应算作真实浏览器登录或临床 E2E。
- 2026-09-24 本地合入后 `corepack pnpm verify` 退出码 0：Doctor Web 51 文件/267 测试、Integration 205 文件通过/14 跳过，1442 测试通过/36 跳过；治理、格式、lint、类型与构建通过。合成自测 `blockedCount=12`、`SYNTHETIC_TEST_ONLY`，`GO_LIVE_WITHHELD` 持续。

## 回退

若静态页面异常，先确认当前仍为本次 release，再将 `/opt/clinic-os/current` 原子指回 `/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`，`nginx -t` 后 reload，并复验 HTTPS 首页及 live/ready。保留新 release 供调查，不删除业务数据。
