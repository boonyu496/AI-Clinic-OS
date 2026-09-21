# ACI-0254 exact SHA 3d90d08 Doctor Web 生产 OIDC 静态重打包与 current 切换证据

- 工单：`ACI-0254`
- 实施主体：`cursor@host`
- 授权：`APR-ACI0254-OIDC-STATIC-REBUILD-3D90D08-20260921`
- 时间：2026-09-21 12:53–12:59 +08:00
- 目标：临床测试主机 `82.156.85.60` 合成环境
- 结论：`STATIC_REBUILD_SWITCHED / LOGIN_SHELL_CONFIGURED / AWAITING_VALIDATION / GO_LIVE_WITHHELD`
- 禁止项遵守：未改产品源码、未混用 `n3-loopback-20260920` JS、未运行时注入前端配置、未改 Nginx 配置、未重建 Integration、未提交口令/TOTP、未写入 Patient/Encounter、未 push、未改 DNS、未开放公网 80/443、未执行浏览器 P0

## 1. 构建物料

- Exact SHA：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- 隔离工作树：`C:\Temp\clinic-aci0253-build-3d90d08`（detached HEAD，工作树干净）
- 编译期环境（与 `n3-loopback-20260920` 已验证生产值相同，进程环境覆盖 `.env.production` 预览 URL）：
  - `VITE_STAFF_OIDC_ISSUER=https://clinic.boonai.cn/dex`
  - `VITE_STAFF_OIDC_CLIENT_ID=ai-clinic-doctor-web`
  - `VITE_STAFF_OIDC_AUTHORIZATION_ENDPOINT=https://clinic.boonai.cn/dex/auth`
  - `VITE_STAFF_OIDC_TOKEN_ENDPOINT=https://clinic.boonai.cn/dex/token`
  - `VITE_STAFF_OIDC_REDIRECT_URI=https://clinic.boonai.cn/auth/callback`
  - `VITE_STAFF_OIDC_SCOPE=openid profile email`
- 构建命令：`corepack pnpm --filter @ai-clinic/doctor-web build`
- 产物：`index.html`、`index-DEpMKIjJ.js`、`index-CEXJlkXk.css`
- 归档：`C:\Temp\doctor-web-aci0254-3d90d08-oidc.tar.gz`（含 `site/`）
- 归档 SHA-256：`efa13580c7494cf2db5bac01768d3291da098b9a901ddf936d923530464b6e80`

## 2. 静态哈希（本地与远端一致）

| 文件 | SHA-256 |
| --- | --- |
| `site/index.html` | `db1e78bd550b653c61024394b93b3d144d1e37e9eb540d017717612771c6ac3f` |
| `site/assets/index-DEpMKIjJ.js` | `21a7977b84e327a25123dce4dd258ccae66b3cb59c7fec4184e459338413e7e4` |
| `site/assets/index-CEXJlkXk.css` | `2e46c97ec38cc3c3d2a8a3c052fc1fafb9a2c85d22b8d6358632d4a601c0ebb8` |

CSS 哈希与 ACI-0253 包相同；HTML/JS 因编入生产 OIDC 而变化。

## 3. 受控切换

1. 新 release：`/opt/clinic-os/releases/aci0254-3d90d08-oidc-20260921/site/`
2. 权限校正为目录 `755`、文件 `644`
3. `ln -sfn` 将 `/opt/clinic-os/current` 指向新 release
4. `nginx -t` 通过后仅 `nginx -s reload`，未修改 `/etc/nginx/sites-enabled/clinic-os-loopback`
5. 保留回滚：`aci0253-3d90d08-20260921`、`n3-loopback-20260920`
6. Nginx 配置 SHA-256（未改）：`cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`

## 4. 编入字符串核验（新 JS）

- `https://clinic.boonai.cn/dex/auth`：1
- `https://clinic.boonai.cn/dex/token`：1
- `ai-clinic-doctor-web`：1
- `https://clinic.boonai.cn/auth/callback`：1
- `clinic-preview.boonai.cn/dex`：0
- `visit-action-bar visually-hidden`：0
- 含「保存医生草稿」「确认正式病历」「员工安全登录」

## 5. 运行核验

- Integration 仍为 `clinic-os/production-integration:3d90d08`，digest `sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`，状态 `Up`
- `GET http://127.0.0.1:3001/health/live`：HTTP 200，`status=ok`
- `GET http://127.0.0.1:3001/health/ready`：HTTP 200，`clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`、`todayBoard=configured`
- 回环 HTTPS `Host: clinic.boonai.cn`：HTTP 200，HTML 引用 `index-DEpMKIjJ.js` / `index-CEXJlkXk.css`
- Dex discovery：HTTP 200，`issuer=https://clinic.boonai.cn/dex`
- 监听：`127.0.0.1:80/443/8080/3001/5556` 与 Docker 网桥 `172.17.0.1:443`、`172.18.0.1:443`；无 `0.0.0.0:80/443`
- 公网 `82.156.85.60:80/443`：连接超时，记为 HTTP 000 DROP

## 6. 未认证登录壳（非 P0）

工作站 SSH `-L 127.0.0.1:443/8080` 后，headless Chrome + host-resolver MAP + SPKI pin 打开 `https://clinic.boonai.cn/`，未点击登录、未提交口令或 TOTP。

- 可见标题：「员工安全登录」
- 按钮「使用员工账号登录」可见
- 「员工登录暂不可用」不出现
- 辅助脚本：`output/playwright/aci-0254/login-shell.cjs`（SHA-256 `c58c076790897597376195d157613444e8d535b1472b9323e8571266e78e4c28`）
- 走查后已关闭工作站回环转发

## 7. 诚实边界

- 本证据证明同一 exact SHA 的 Doctor Web 已带生产 OIDC 编译期配置并切换 `current`，不是浏览器 P0，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`
- 实施者不得自验收；停在 `AWAITING_VALIDATION`，交非 `cursor@host` 独立复核
- 浏览器 P0 须另行所有者授权
