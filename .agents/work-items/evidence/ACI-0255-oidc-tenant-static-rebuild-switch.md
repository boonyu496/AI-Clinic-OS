# ACI-0255 exact SHA 3d90d08 Doctor Web 生产 OIDC 与 CLN-PROD-001 静态重打包切换证据

- 工单：`ACI-0255`
- 实施主体：`cursor@host`
- 授权：`APR-ACI0255-OIDC-TENANT-STATIC-REBUILD-3D90D08-20260921`
- 时间：2026-09-21 14:58–15:00 +08:00
- 目标：临床测试主机 `82.156.85.60` 合成环境
- 结论：`STATIC_REBUILD_SWITCHED / TENANT_ENV_BAKED / AWAITING_VALIDATION / GO_LIVE_WITHHELD`
- 禁止项遵守：未改产品源码、未混用 `n3-loopback-20260920` JS、未运行时注入前端配置、未改 Nginx 配置、未重建 Integration、未 push、未改 DNS、未开放公网 80/443

## 1. 构建物料

- Exact SHA：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- 隔离工作树：`C:\Temp\clinic-aci0253-build-3d90d08`（detached HEAD，工作树干净）
- 编译期环境（进程环境覆盖 `.env.production` 预览 URL）：
  - `VITE_STAFF_OIDC_ISSUER=https://clinic.boonai.cn/dex`
  - `VITE_STAFF_OIDC_CLIENT_ID=ai-clinic-doctor-web`
  - `VITE_STAFF_OIDC_AUTHORIZATION_ENDPOINT=https://clinic.boonai.cn/dex/auth`
  - `VITE_STAFF_OIDC_TOKEN_ENDPOINT=https://clinic.boonai.cn/dex/token`
  - `VITE_STAFF_OIDC_REDIRECT_URI=https://clinic.boonai.cn/auth/callback`
  - `VITE_STAFF_OIDC_SCOPE=openid profile email`
  - `VITE_CLINIC_TENANT_ID=CLN-PROD-001`
  - `VITE_CLINIC_ID=CLN-MAIN-001`
- 构建命令：`corepack pnpm --filter @ai-clinic/doctor-web build`
- 产物：`index.html`、`index-ASibeOf2.js`、`index-CEXJlkXk.css`
- 归档：`C:\Temp\doctor-web-aci0255-3d90d08-oidc-tenant.tar.gz`
- 归档 SHA-256：`a96d3dcddd0bf0e82e6efa2d75dc59415dc1a0e3a5a17919b85d293b6c465c67`

## 2. 静态哈希（本地与远端一致）

| 文件                             | SHA-256                                                            |
| -------------------------------- | ------------------------------------------------------------------ |
| `site/index.html`                | `0d9bf453fd44b25ec786720ce39b656656c8684361858efc2fba4f0a2c8604c2` |
| `site/assets/index-ASibeOf2.js`  | `37b05bd7d1131b0b4dd20ba8146255210e87946113d8f69d8b62344364f9b671` |
| `site/assets/index-CEXJlkXk.css` | `2e46c97ec38cc3c3d2a8a3c052fc1fafb9a2c85d22b8d6358632d4a601c0ebb8` |

CSS 哈希与 ACI-0253/0254 包相同；HTML/JS 因编入生产 OIDC 与租户/诊所 ID 而变化。

## 3. 受控切换

1. 新 release：`/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921/site/`
2. 权限校正为目录 `755`、文件 `644`
3. `ln -sfn` 将 `/opt/clinic-os/current` 指向新 release
4. `nginx -t` 通过后仅 `nginx -s reload`，未修改 `/etc/nginx/sites-enabled/clinic-os-loopback`
5. 保留回滚：`aci0254-3d90d08-oidc-20260921`、`aci0253-3d90d08-20260921`、`n3-loopback-20260920`
6. Nginx 配置 SHA-256（未改）：`cab7b3329b9d83971bdf77755a515b122aaee0d705eb65b9f747e3b0ab8e7144`

## 4. 编入字符串核验（新 JS，本地与远端一致）

- `tenant-local`：0
- `clinic-local`：0
- `CLN-PROD-001`：2
- `CLN-MAIN-001`：2
- `clinic.boonai.cn/dex/auth`：2
- `clinic-preview.boonai.cn/dex`：0
- `visit-action-bar visually-hidden`：0
- 含「保存医生草稿」「确认正式病历」「员工安全登录」

## 5. 运行核验

- Integration 仍为 `clinic-os/production-integration:3d90d08`，digest `sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`，状态 `running`
- `GET /health/live` HTTP 200 `ok`；`GET /health/ready` HTTP 200，七项检查均为 configured/ok/production_verified
- Dex discovery HTTP 200，`issuer=https://clinic.boonai.cn/dex`
- ERP `frappe.ping` HTTP 200 `pong`
- 监听仍为回环与 Docker 网桥；无 `0.0.0.0:80/443`
- 公网 `82.156.85.60:80/443` HTTP 000 DROP
- 未认证登录壳：标题「员工安全登录」，按钮「使用员工账号登录」可见

## 6. 诚实边界

本证据证明同一 exact SHA 的 Doctor Web 已带生产 OIDC 与 `CLN-PROD-001` / `CLN-MAIN-001` 并切换 `current`。不是完整 P0，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。实施者不得自验收；停在 `AWAITING_VALIDATION`。
