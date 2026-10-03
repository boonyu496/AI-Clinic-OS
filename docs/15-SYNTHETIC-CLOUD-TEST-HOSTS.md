# 合成云测试主机清单（两台 2 核约 4G）

状态：`DRAFT`。仅合成测试，**不是**生产、**不是** `PRODUCTION-READY`、**不是** `clinic.boonai.cn`。

2026-10-03 ACI-0302 维度 3 返修快照：临床机 Nginx 的 80/443 仅监听回环与既定 Docker 网桥；已启用的 `clinic-os-firewall.service` 重放脚本更新为双栈先建链再切换，临床角色不放行公网 80/443。服务重复重启、活动规则与本地健康检查已有实施者回执，见 `infra/operations/aci-0302/README.md`；主机重启与维度 3 全套身份/隐私负例仍未独立验收。`GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 保持。
任何 AI 在云上登录、维护或部署前 MUST 先读本文，再读根目录 `AI-ONDUTY.md` 与 `AI-HANDOFF.md` 最后一条。

所有者决定：前期用两台小机器拆开跑；效果好了再升到 4 核 8G 或合并。升配是搬家，不是改数据所有权。

## 分工（不要混装）

| 角色       | 公网 IP         | 跑什么                                                  | 不要跑什么                             |
| ---------- | --------------- | ------------------------------------------------------- | -------------------------------------- |
| **临床机** | `82.156.85.60`  | 预览站、Integration、Medplum、Dex、两套 Postgres、Redis | ERPNext / Marley / MariaDB（内存不够） |
| **经营机** | `154.8.237.187` | 合成 ERPNext + Marley + MariaDB + Redis（ACI-0163）     | 不要再装一套 Medplum；不要装宝塔       |

公开入口只有：`https://clinic-preview.boonai.cn/`（TLS 在临床机 Nginx）。
**禁止**把 `clinic.boonai.cn` 解析到任一主机，除非所有者另行书面授权。

```
浏览器 ──HTTPS──► 临床机 Nginx :443
                    ├─ 静态 Doctor Web
                    ├─ /api/  → 127.0.0.1:3001 Integration
                    └─ /dex/  → 127.0.0.1:5556 Dex
临床机 127.0.0.1:8104 ──SSH 隧道──► 经营机 127.0.0.1:8104 ERPNext（Host: lab.localhost）
```

Integration **已**把 ERP REST writer、HTTP Billing Provider、durable 库存过账/收费/发药仓储写入组成（ACI-0164–0166），环境变量与诊所映射齐全时 `erpPlatform=configured` 且 `clinicErpHttp=configured`。运行时是否已追平 exact SHA、最小权限凭据和全链路对账必须由当前验证证据确认；禁止把 ERP HTTP/MariaDB 对公网。

## 密钥（禁止入库）

密钥只在操作者本机，**禁止**复制进仓库、禁止提交、禁止写进证据、禁止贴进聊天/交接正文。

| 主机   | 本机私钥路径（Windows 工作站）      | 备注                         |
| ------ | ----------------------------------- | ---------------------------- |
| 临床机 | `C:\Users\陈雨\Downloads\manus.pem` | 历史密钥文件名，与「人」无关 |
| 经营机 | `C:\Users\陈雨\Downloads\os.pem`    | 轻量服务器密钥               |

Windows OpenSSH 若报 `UNPROTECTED PRIVATE KEY FILE`，先收紧 ACL（仍不要把密钥拷进仓库）：

```powershell
$p = "C:\Users\陈雨\Downloads\os.pem"   # 或 manus.pem
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls $p /inheritance:r
icacls $p /grant:r "${me}:(R)"
```

Linux / macOS：`chmod 600` 该 pem。丢失密钥只能走云控制台重置，不要另造一份写进 git。

## SSH

两台都用 `root`，SSH 端口统一为标准 **22**。

```powershell
# 临床机（CVM，北京，SSH 22）
ssh -i "C:\Users\陈雨\Downloads\manus.pem" -p 22 -o IdentitiesOnly=yes root@82.156.85.60

# 经营机（轻量，北京 ap-beijing，SSH 22）
ssh -i "C:\Users\陈雨\Downloads\os.pem" -p 22 -o IdentitiesOnly=yes root@154.8.237.187
```

ACI-0257 独立 live GET-only **不**把上表私钥路径写进 helper。复核者必须设置 `ACI0257_SSH_IDENTITY_FILE` 与 `ACI0257_SSH_KNOWN_HOSTS`。仓库外包为 `C:\Temp\aci0257-reviewer-readonly\clinical-reviewer-restricted`（不入库）。该公钥在临床机 `authorized_keys` 使用 `restrict` + forced-command allowlist（`aci0257-read-login` / `aci0257-read-encounter`），不是通用 root shell。operator 密钥 `manus.pem` 仍仅供主机运维，不得作为 reviewer identity。`StrictHostKeyChecking=yes`，禁止 `accept-new`。临床机 ED25519 指纹：`SHA256:ls0q2GcLR10/v8k04nLys/oqyi0i3qibNIYnr10nloc`。说明见 `output/playwright/aci-0257/REVIEWER-LIVE.md`。

|                 | 临床机                                                                                      | 经营机                                                                    |
| --------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 产品            | 腾讯云 CVM                                                                                  | 腾讯云轻量应用服务器                                                      |
| 地域            | 北京（与 `82.156.*` 一致）                                                                  | `ap-beijing`（元数据）                                                    |
| 主机名          | `VM-0-10-debian`                                                                            | `VM-0-5-debian`                                                           |
| 系统            | Debian 12 (bookworm，已重装纯净系统)                                                        | Debian 12 (bookworm，已重装纯净系统)                                      |
| CPU / 内存 / 盘 | 2 vCPU / ~3.6GiB / 50G                                                                      | 2 vCPU / ~3.6GiB / 59G                                                    |
| SSH             | `root@82.156.85.60:22`                                                                      | `root@154.8.237.187:22`                                                   |
| 其它系统用户    | 无（已清空宝塔）                                                                            | `debian`（勿当主运维账号）                                                |
| 交换分区        | `/swapfile` **8 GiB**，`vm.swappiness=10`，已写入 fstab                                     | `/swapfile` **4 GiB**，`vm.swappiness=10`，已写入 fstab                   |
| Docker          | Docker CE 29.8.1 + Compose v5.5.1，systemd `enabled`；无业务容器                            | Docker CE 29.8.1 + Compose v5.5.1，systemd `enabled`；无业务容器          |
| 宝塔            | **已彻底清空，严禁再装**                                                                    | **严禁安装**                                                              |
| 跨机隧道        | 持久 `clinic-erp-tunnel`：回环 `127.0.0.1:8104`；自愈已验证（`VR-024808 PASS / AP-024803`） | 受限 `tunnel`；`PermitOpen 127.0.0.1:8104`；主机键独立通道核验 **已闭合** |

`scp` 端口大写 `-P`：两台均为 `-P 22`。

2026-09-20 `cursor@host`：项目所有者授权按 `infra/docker/production/host-prep-clean-reinstall.md` 配置 Swap 并安装 Docker CE + Compose 插件。登录时两台已是 Debian 12 纯净系统（无宝塔、无 `/opt/clinic-os`、无 `/opt/clinic-erp`、无 `/opt/clinic-preview`、无 `/var/lib/docker`）。未启动 production Compose、未改 DNS、未装宝塔、未 push。下文 ACI-0162/0163 为**重装前**历史记录，不能当作当前主机事实。

2026-09-20 `cursor@host`：按 `cross-host-tunnel.md` 启用单向持久 autossh（`clinic-erp-tunnel.service`，`127.0.0.1:8104`）。经营机 `permitopen=127.0.0.1:8104`。未转发数据库端口，未建反向隧道。**不是** 自愈已验证。`frappe.ping` 因 ERP 未监听而失败，且 unit active ≠ ERP ready。公网端口不通主要因无监听/云侧边界，**不是**主机防火墙已收口。未改 DNS、未 push。

2026-09-20 `cursor@host`：所有者独立通道核验经营机 ED25519 主机键：`/etc/ssh/ssh_host_ed25519_key.pub` 与临床机 `/etc/clinic-os/known_hosts` 的 `SHA256` 指纹一致。`ssh-keygen -l` 注释不同（`root@VM-0-5-debian` vs `154.8.237.187`）是标签，不算不匹配。状态 `HOST_KEY_CONSOLE_VERIFIED`。**不是** 自愈已验证。未改 DNS、未 push。

2026-09-20 `cursor@host`：所有者授权防火墙收口、镜像 digest、主机 env、Compose。两台主机 iptables `CLINIC-OS-INPUT` 已启用（22 来源受限；经营机另放行临床机 22；未开 80/443）。主机 env 已生成且未回传仓库。仓库与主机均无已发布的 `PROD_INTEGRATION_IMAGE` / `PROD_ERPNEXT_IMAGE` `@sha256:` digest，`docker compose config` 失败关闭，`docker ps` 为空。未改 DNS、未 push、未装宝塔。**不是** `PRODUCTION-READY`。

2026-09-20 `cursor@host`：所有者指令「批准授权执行」后验收 VR-024807，并做隧道第 6 步自愈演练（只杀 ssh 子进程，未停 sshd）。`NRestarts=1`，约 8 秒恢复 `pong`。实施者自测，保持 **不是** 自愈已验证，直至非 `cursor@host` 独立复核。未改 DNS、未 push、未开 80/443。

2026-09-20 `antigravity@host`：完成自愈演练非实施者独立实机复核（`VR-024808 PASS / AP-024803 ACCEPTED`）。实测验证 `NRestarts=1`，journalctl 记录中断 6 秒内自动拉起，`frappe.ping` 与 Integration `/health/live`、`/health/ready` 恢复 ok；经营机 `sshd` 16h+ 持续运行未受影响；ERP MariaDB 水位（SINV=4, PAY=3, STE=4, Bin=73.0）完全一致零漂移；公网全部端口 HTTP 000。状态正式晋级为 **`SELF_HEAL_VERIFIED`**。生产启用仍保持 `GO_LIVE_WITHHELD`。未改 DNS、未 push、未开 80/443。

2026-09-20 `cursor@host`：所有者授权开启 N3 医生端真实浏览器走查（ACI-0249）。临床机回环 Nginx 绑定 `127.0.0.1:80/443/8080`，静态 Doctor Web `index-Cyyl9v7N.js`；工作站 SSH 隧道打开 `http://127.0.0.1:8080/` 员工登录壳。OIDC 跳转 `https://clinic.boonai.cn/dex` 因无管理员 hosts、DNS 仍 WITHHELD 而失败关闭。Live 员工账号未建。apt 安装 Nginx 时默认站点曾短暂监听 `0.0.0.0:80`，已停掉并纠偏为仅回环。未改 DNS、未 push、未开公网 80/443。**不是** 浏览器 P0 E2E，**不是** `PRODUCTION-READY`。

2026-09-20 `cursor@host`：所有者确认 OIDC 联调须进入主机名 `clinic.boonai.cn`，并授权执行。**未改公网 DNS、未开公网 80/443。** 经 SSH 隧道打开 `https://clinic.boonai.cn/`，修复 Dex static client id 字面量 `ai-clinic-doctor-web` 后到达 Dex 邮箱/口令页。无 live 员工、未提交口令。Integration `OIDC_AUDIENCE` 仍为 `ai-clinic-integration`。不是 `PRODUCTION-READY`。

2026-09-20 `cursor@host`：所有者授权「只在主机上建合成员工 + TOTP（口令不得入库）」。临床机已开通合成医师 `physician-01@clinic.local`（Dex `userID`/`identity_user.id` `02490000-0000-4000-8000-000000000001`），租户 `CLN-PROD-001` / 诊所 `CLN-MAIN-001`，角色 `DOCTOR`，资格 `PHYSICIAN`，`staff_mfa_totp` 为 `CONFIRMED`。明文口令与 TOTP 种子只在 `/root/aci0249-synthetic-physician-login.txt`（0600），未入库、未写入证据正文。主机 Dex 有 `staticPasswords`；仓库 `dex.yaml.example` 仍无。主机 Integration `OIDC_AUDIENCE=ai-clinic-doctor-web`，容器内 `https://clinic.boonai.cn/dex/.well-known/openid-configuration` 返回 200。Nginx 另绑 Docker 网桥 `172.17.0.1:443` 与 `172.18.0.1:443` 供 JWKS，不是 `0.0.0.0`。公网 80/443 仍 HTTP 000。未做登录后浏览器 P0。不是 `PRODUCTION-READY`。

2026-09-20 `antigravity@host`：项目所有者授权（`APR-ACI0250-OWNER-DEPLOY-44FC8BE-20260920`）将已验收的 exact SHA `44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7` 受控部署至临床测试主机合成环境。主机端通过 `Dockerfile.integration` 构建生成新镜像 `clinic-os/production-integration:44fc8be`（digest `sha256:0eba6330cbfa3e2c7cca07ef46012a6cdede3e31f274bfc9d80f0fd64caf49da`），并锁定至 `/etc/clinic-os/clinical.env`。Integration 容器已受控 recreate 重启；实测验证：`staff_session.issued_at` 与 `mfa_verified_at` 单源一致性契约已在容器内生效；`/health/live` 与 `/health/ready`（7 项检查）全部 PASS；回环 Nginx HTTPS/8080 反代正常；Dex 与跨机 8104 ERPNext 隧道连接正常；公网全部端口 HTTP 000 保持 DROP；生产 DNS 保持未解析。未 push、未改动 live session 历史行、未触碰真实患者数据。**不是** `PRODUCTION-READY`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-20 `cursor@host`：所有者授权仅为既有合成作用域 `CLN-PROD-001 / CLN-MAIN-001` 补齐可审计 platform-clinic 生命周期记录及必要绑定。临床机 Integration 经正式 `PostgresPlatformClinicRegistry` 路径创建、绑定 Medplum `Organization/bcd953ee-f406-4785-b494-713756ea94f1` 与 ERP 公司 `Clinic`、核验后激活为 `ACTIVE` + `PLATFORM_VERIFIED`。合成医师 membership / DOCTOR / PHYSICIAN / TOTP 未改。未知诊所 `POST /v1/patients` 仍 423 `CLINIC_NOT_OPERATIONAL`。未创建 Patient/Encounter，未改 DNS，未开公网 80/443，未 push。主机 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID` 仍为 UUID，不在本授权内改绑。**不是** 浏览器 P0 E2E，**不是** `PRODUCTION-READY`。

2026-09-21 `cursor@host`：项目所有者授权在 ACI-0253 exact SHA `3d90d08` 受控部署后执行合成环境真实浏览器 P0。Integration 镜像与 digest、live/ready、回环 HTTPS、Dex、ERP `pong` 与公网 80/443 DROP 均核验。真实 Chrome 打开 `https://clinic.boonai.cn/` 后因新静态包 `index-C5lViaoB.js` 未写入生产 `VITE_STAFF_OIDC_*`，登录壳为“员工登录暂不可用”；未提交口令或 TOTP，未写入 Patient/Encounter。对照旧包 `n3-loopback-20260920` 含生产 OIDC，本轮未切回。工作站回环转发结束后已关闭。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：项目所有者授权 ACI-0254，在 exact SHA `3d90d08` 注入既有生产 OIDC 编译期环境、重新构建 Doctor Web 并受控切换 `current` 为 `/opt/clinic-os/releases/aci0254-3d90d08-oidc-20260921`（资源 `index-DEpMKIjJ.js` / `index-CEXJlkXk.css`）。未改 Nginx 配置、未重建 Integration、未混用 `n3-loopback-20260920` JS。回环 HTTPS/Dex/live/ready HTTP 200，公网 80/443 保持 DROP。未认证登录壳为「员工安全登录」；未提交口令或 TOTP，未执行浏览器 P0。旧 release `aci0253-3d90d08-20260921` 保留可回滚。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `antigravity@host`：项目所有者授权接受 ACI-0254 VR-025402 结论并执行合成临床测试主机真实浏览器 P0 走查。回环 SSH 隧道建立，真实 Chrome 打开 `https://clinic.boonai.cn/`，登录壳、Dex 登录与 Dex 授权通过。在建立会话时因 ACI-0254 构建未注入 `VITE_CLINIC_TENANT_ID=CLN-PROD-001` 与 `VITE_CLINIC_ID=CLN-MAIN-001`（回退为 `tenant-local`），触发服务端租户隔离拦截（403 `STAFF_IDENTITY_FORBIDDEN`），在 `stage=mfa_challenge` 失败关闭。未改 Nginx、未重建 Integration、未改 DNS、未开放公网、未写入任何会话或业务数据。结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：同一所有者指令在本会话再次执行。确认 AP-025401 仍为 ACI-0254 ACCEPTED / GO_LIVE_WITHHELD。独立复跑真实 Chrome：登录壳与 Dex 通过；`POST /v1/staff-identity/sessions` 再次 403 `STAFF_IDENTITY_FORBIDDEN`；现网 JS `tenant-local=1`、`CLN-PROD-001=0`；`staff_session` 保持 9；公网 80/443 DROP；Nginx 哈希未变。未 push、未改 DNS、未开放公网、未修改 Nginx、未重建 Integration、未使用真实患者数据。结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：项目所有者授权 ACI-0255，在 exact SHA `3d90d08` 同时注入生产 OIDC 与 `VITE_CLINIC_TENANT_ID=CLN-PROD-001` / `VITE_CLINIC_ID=CLN-MAIN-001`，重新构建 Doctor Web 并受控切换 `current` 为 `/opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`（资源 `index-ASibeOf2.js` / `index-CEXJlkXk.css`）。远端 JS `tenant-local=0`、`CLN-PROD-001=2`。未改 Nginx 配置、未重建 Integration、未混用旧 JS。回环 HTTPS/Dex/live/ready HTTP 200，公网 80/443 保持 DROP。旧 release `aci0254-3d90d08-oidc-20260921` 保留可回滚。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：ACI-0255 切换后按授权恢复合成临床测试主机真实浏览器 P0。登录壳、Dex 口令/授权、TOTP/会话、Quick Visit 与正式病历确认通过；在 `stage=diagnosis_confirmation` 因「确认签署当前诊断」位于 visually-hidden 测试控件而失败关闭，未 force-click。`staff_session` 9→10，正式病历确认 1 条；处方/发药/库存/收费仍为 0。公网 80/443 DROP；Nginx 哈希未变。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：项目所有者授权调整走查选择器至可见金色诊断条并重跑完整 P0。真实 Chrome 正式诊断签署 PASS；进入可见 L4「处方签署」后 `GET /v1/drugs` 200 但无可见建议项，失败关闭。未 force-click 隐藏控件。对账 `staff_session` 10→18，`prescription_draft=0`。公网 80/443 DROP；Nginx 哈希未变。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：项目所有者授权补充合成药品目录并继续 P0 处方/发药/收费。已为 `CLN-PROD-001` / `CLN-MAIN-001` 写入 LOCAL_MVP 目录与到现网 `SYN-PARACETAMOL` 的唯一映射。真实 Chrome 正式签方 PASS。发药核验无 FEFO 推荐保持禁用；`GET /v1/billing/service-items` 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`（`CLINIC_ERP_*` 仍为 UUID）。未重建 Integration。公网 80/443 DROP；Nginx 哈希未变。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：按「返修：ACI-0251」处理 `VR-025105`。只读重算窗内目录/映射审计/3 条 SIGNED；GET-only 捕获 FEFO `INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED`（HTTP 200）与收费 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH` 为两条失败关闭面。未对齐 `CLINIC_ERP_*`，未 POST 发药/库存/收费。AP-025101 仅覆盖上一阶段目录为空停止。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：`VR-025107` PASS 后按所有者授权合入。`AP-025102` 接受 candidate `55dc9d02`（parent `c41db18`）的目录/映射/正式签方失败关闭里程碑。未 push、未对齐 `CLINIC_ERP_*`、未开放公网。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：项目所有者授权对齐 `CLINIC_ERP_*`。临床机 `/etc/clinic-os/clinical.env` 仅将 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID` 从 UUID 改为 `CLN-PROD-001` / `CLN-MAIN-001`，并以同一 Integration 镜像 `sha256:01a8cfaf…0f70da` recreate（`--no-build`）。GET `/v1/billing/service-items` HTTP 200，不再 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`。发药 GET-only 观察为 `UNIT_CONVERSION_NOT_ESTABLISHED`。发药/库存/收费写入仍为 0。公网 80/443 DROP；Nginx 哈希未变。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-21 `cursor@host`：项目所有者授权修复 FEFO `UNIT_CONVERSION_NOT_ESTABLISHED`。现网 `SYN-PARACETAMOL` 在保持 `stock_uom=Nos` 与 `tablet@1` 的前提下补 Item 级 UOM `片@1`（UOM 主数据原先 404）。GET-only 发药核验 HTTP 200，`FEFO_BLOCK_CODE=none`，推荐批次 present。发药/库存/收费写入仍为 0。未重建 Integration，未改 Nginx/DNS/公网。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-22 `cursor@host`：项目所有者授权 ACI-0258，在现有合成已签处方上续跑收费 → 发药核验 → 库存过账。真实 Chrome 登录与 workspace GET 200；2026-09-22 今日板为空且不含该 Encounter，失败关闭。`staff_session` 30→32；发药/库存/收费写入仍为 0。公网 80/443 DROP；Nginx 哈希未变。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-22 `cursor@host`：项目所有者授权 ACI-0261，在 ACI-0260 已部署 SHA `61331142` 上从今日板恢复既有合成已签 Encounter 并续跑收费 → 发药核验 → 库存过账。今日板含目标 Encounter；收费 `POSTED/PAID`。发药 POST 409 `FEFO_ALLOCATION_MISMATCH`：连续 FEFO GET 的 `sourceVersion` 固定、`validUntil` 每次变化。库存未写；接诊未结束。`dispense_verification=0`，`stock_posting=0`，`billing_charge=1`。公网 80/443 DROP；Nginx 哈希未变。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-22 `cursor@host`：独立复核 ACI-0260 部署证据（`VR-026001 PASS`）。隔离检出 exact SHA `61331142eea709b63b43ba40d449d61a28ff23eb`。临床机 Integration 运行镜像 `clinic-os/production-integration:61331142@sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f`；`health/live` 与 `health/ready` HTTP 200，`todayBoard=configured`；回环 HTTPS 与 Dex discovery HTTP 200；无 `0.0.0.0:80/443`；工作站公网 80/443 连接超时。未业务 POST、未改 Nginx/DNS。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-22 `antigravity@host`：项目所有者授权部署 ACI-0262（exact SHA `f3cf017`，FEFO TTL 修复）。临床机 Integration 运行镜像 `clinic-os/production-integration:f3cf017`（digest `sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc`）；`health/live` 与 `health/ready` HTTP 200，`todayBoard=configured`；回环与 Docker 网桥监听正常，公网 80/443 关闭。未执行发药/扣库写入。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-22 `cursor@host`：独立复核 ACI-0263 部署证据（`VR-026301 PASS`）。隔离检出 exact SHA `f3cf017b781a4823c5644f385a1340115ec3cd7d`。临床机 Integration 运行镜像 `clinic-os/production-integration:f3cf017@sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc`；`health/live` 与 `health/ready` HTTP 200，`todayBoard=configured`；回环 HTTPS 与 Dex discovery HTTP 200；无 `0.0.0.0:80/443`；工作站公网 80/443 连接超时。同一分钟 compose recreate 了 Dex 与 Integration Postgres 容器（镜像未重建，Postgres 数据卷保留）；Medplum 未动。未业务 POST、未改 Nginx/DNS。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

2026-09-22 `cursor@host`：所有者授权 ACI-0261 在已部署 `f3cf017` 上续跑发药核验与库存过账。真实 Chrome 登录壳 PASS；Dex 两次拒绝合成医师口令。现网 Dex 挂载仓库 `dex.yaml.example`（无 `physician-01@clinic.local`）；主机仍保留 ACI-0249 口令文件与含该账号的 `/etc/clinic-os/production/dex.yaml.example`。未改 Dex、未 MFA、未业务 POST。`staff_session=37`，`dispense_verification=0`，`stock_posting=0`，收费仍 `PAID`。公网 80/443 DROP。**不是** `E2E-VERIFIED`，结论保持 `GO_LIVE_WITHHELD`。

## 临床机上已部署（ACI-0162，`TESTED`）

源码树：`/opt/clinic-os`（compose：`infra/docker/compose.cloud-test.yml`）。
前端：`/opt/clinic-preview/current` → `/opt/clinic-preview/releases/v2-med-rec-f234ad2-20260919`（2026-09-19 cursor@host：用药候选软件切片发布到合成预览；资源 `index-cpPHuVF1.js` / `index-CEXJlkXk.css`。Integration 已叠加 `dist` 与迁移 `0048`–`0061`。K1 发布清单仍 BLOCKED；不是 `clinic.boonai.cn`，不是 `PRODUCTION-READY`）。上一版 `v2-doctor-workspace-v4-golden-final-20260916-29` 可回滚。Nginx `root` 为 `/opt/clinic-preview/current/site`。发布目录必须 `www:www` 且目录 `755`，禁止 `umask 077` 把 release 做成 `700`（Nginx 会 500）。回滚静态页可把 `current` 指回 `v2-doctor-workspace-v4-golden-final-20260916-29`、`v2-doctor-workspace-v4-golden-20260915`、`v2-doctor-workspace-v4-layout-20260915`、`v2-doctor-workspace-v4-20260915`、`v2-doctor-workspace-ux-20260915`、`v2-scribe-draft-adopt-20260914`、`v2-scribe-note-draft-20260914`、`v2-scribe-mobile-start2-20260914`、`v2-scribe-mobile-start-20260914`、`v2-scribe-label-draft-20260914`、`v2-scribe-wav-repeat-20260914`、`v2-iflytek-optional-secret-20260914`、`v2-custodied-ai-20260914`、`v2-secret-inline-verify-20260914`、`v2-secret-save-enable-20260914`、`v2-main-c9fc64d-20260914`、`v2-figma-04-align3-20260914`、`v2-home-visit-split-20260914`、`v2-figma-agy-20260914`、`cloud-test-b41007b`，或更早版本。Integration 文件回滚包：`/root/integration-pre-med-rec-f234ad2.tgz`。Dex 回滚：恢复 `dex.cloud-test.yaml.bak-figma-login-20260913` 与 `compose.cloud-test.yml.bak-figma-login-20260913` 后 `docker compose ... up -d --no-deps dex`。
Nginx：`/www/server/panel/vhost/nginx/clinic-preview.boonai.cn.conf`（`/api/`、`/dex/` 反代到回环）。

未跟踪密钥（mode 600，可读不可打印到 git）：

- `/opt/clinic-os/.env.cloud-test`
- `/root/aci0162-cloud-test-login.txt`（合成医生邮箱与口令）
- `/root/aci0224-cloud-test-platform-admin-login.txt`（合成平台管理员邮箱与口令）
- Dex 配置 `/opt/clinic-os/infra/docker/dex.cloud-test.yaml`（含 bcrypt，容器需能读，当前 0644）

合成登录邮箱：`synthetic-doctor@ai-clinic.local`（口令只在医生 login 文件）。
合成平台管理员邮箱：`synthetic-platform-admin@ai-clinic.local`（口令只在平台管理员 login 文件）。该账号只有 `PLATFORM_ADMIN`，没有医生/护士/诊所管理员角色，也没有医师资格。公网站关闭本地角色切换，必须用这个独立账号进入平台工作台。开通脚本：`infra/docker/cloud-test/provision-synthetic-platform-admin-on-cvm.sh`。2026-09-14 所有者授权后已重建临床机 Integration 镜像并应用 `0038`/`0039`。`GET /v1/platform-admin/tenants` 与诊所目录现为 200。预览 `tenant-local`/`clinic-local` 已走正式核验接口成为 `ACTIVE` + `PLATFORM_VERIFIED`（并写生命周期审计）。密钥页可对未核验诊所直接点「确认绑定已核验」。前端 `v2-secret-inline-verify-20260914`。Integration 运行容器已 docker cp `clinic.status_version` 限定补丁（源码在 `/opt/clinic-os`；旧镜像 recreate 会丢容器内 JS）。保管供应商密钥还要求 `.env.cloud-test` 里有 64 位 hex 的 `PROVIDER_SECRET_ENCRYPTION_KEY_HEX`（及录音对象用的 `SCRIBE_AUDIO_ENCRYPTION_KEY_HEX`），并由 `compose.cloud-test.yml` 注入 Integration。这两项只在主机生成，禁止打印、禁止入库、禁止把讯飞/大模型密钥写进 env。预览库已有分配给 `clinic-local` 的讯飞 ASR 与 DeepSeek LLM 保管记录。医生端「生成 AI 候选」走平台保管的 `LLM_NOTE_DRAFT`，不再依赖 `AI_SYNTHETIC_PROVIDER_ENABLED`。问诊录音仍须本诊所医生在「诊所设置 → 录音与转写运行时」登记告知全文后才会 `READY`；系统不得代签生产告知全文。2026-09-14：暂停/停止曾因会话 UPDATE 复用未转型的 `$5`/`$7` 触发 Postgres `42P08`；已加显式类型。转写：浏览器停止后把麦克风音频转成 16kHz 单声道 WAV 再上传（讯飞格式不含 WebM）；鉴权参数按官方示例用 `appId`；转写时长优先读 WAV 头。同一就诊停止后可「再录一段」，仅 `RECORDING`/`PAUSED` 互斥。平台密钥页只需 AppID 与接口密钥；APISecret 可留空。部署用 `docker cp` 后 **`docker restart` 同一容器**。迁移 `0040` 把 `UNIQUE (tenant, clinic, encounter)` 改成进行中会话的部分唯一索引。2026-09-14 22:10 cursor@host：讯飞 `duration` 改为毫秒、句子 `bg`/`ed` 按官方毫秒解析（不再乘 10 帧）；医生文案改为「语音转写不可用」不再出现「批量」。已用保管密钥对会话 `9b5b7821` 的 WAV 探针转写成功，并在预览医生工作台点「生成转写」看到转写原文。2026-09-14 23:30 cursor@host：病历草稿对保管 DeepSeek V4 先关闭 thinking；HTTP 400 再去掉 `json_object`/temperature，必要时回退 `deepseek-chat`；`deepSeekChatCompletionsUrl` 不再重复拼接 `/chat/completions`。已 docker cp 生成器与 URL helper 后 **restart 同一容器**。预览对已停止会话点「生成病历草稿」得到 `DRAFT_AI_GENERATED` 工作层主诉。禁止 `--force-recreate`。

日常维护：

```bash
cd /opt/clinic-os
docker compose --env-file /opt/clinic-os/.env.cloud-test \
  -f /opt/clinic-os/infra/docker/compose.cloud-test.yml ps
docker compose --env-file /opt/clinic-os/.env.cloud-test \
  -f /opt/clinic-os/infra/docker/compose.cloud-test.yml logs --tail=80 <service>
```

健康检查（公网）：

- `https://clinic-preview.boonai.cn/api/health/live`
- `https://clinic-preview.boonai.cn/api/health/ready`
- `https://clinic-preview.boonai.cn/dex/.well-known/openid-configuration`

宿主只回环发布：Integration `127.0.0.1:3001`，Dex `127.0.0.1:5556`。Postgres / Redis / Medplum 不映射到宿主公网口。
INPUT：非回环 DROP `3001`/`3306`/`21`；回环 ACCEPT `3001`/`5556`。规则文件 `/etc/iptables/rules.v4`。

回退静态预览（不要轻易做）：

```bash
ln -sfn /opt/clinic-preview/releases/dlv00-c1d6dd5 /opt/clinic-preview/current
```

Nginx 回退：同目录 `clinic-preview.boonai.cn.conf.aci0162-*.bak`。
其他旧站点隔离在 `/root/aci0161-quarantine-*`，不要 `rm -rf` 磁盘。

## 经营机上已部署（ACI-0163，实验室 `TESTED`）

源码/compose：`/opt/clinic-erp`（`infra/docker/compose.erpnext-cloud-test.yml`，context `erpnext-lab/`）。
镜像：`ai-clinic-os/erpnext-marley-lab:v16.32.0-marley-16.5.1`（本机构建，不是生产镜像）。
容器（compose v1 项目名 `docker`）：`docker_erpnext_1`、`docker_mariadb_1`、`docker_erpnext-redis_1`。
站点：`lab.localhost`。HTTP **只绑** `127.0.0.1:8104`；MariaDB `127.0.0.1:3307`；Redis `127.0.0.1:56380`。

未跟踪密钥（mode 600，可读不可打印到 git）：

- `/opt/clinic-erp/.env.erpnext-lab`
- `/root/aci0163-erp-admin.txt`（合成 Administrator 口令）

探测必须带 Host 头：

```bash
curl -H "Host: lab.localhost" http://127.0.0.1:8104/api/method/frappe.ping
# 期望：{"message":"pong"}
```

日常维护：

```bash
cd /opt/clinic-erp/infra/docker
docker-compose --env-file /opt/clinic-erp/.env.erpnext-lab \
  -f compose.erpnext-cloud-test.yml ps
docker-compose --env-file /opt/clinic-erp/.env.erpnext-lab \
  -f compose.erpnext-cloud-test.yml logs --tail=80 erpnext
```

已跑可重放 fixture：`bootstrap-aci0146-lab.py` … `0149`（合成公司/库存/收费字段与 API 身份）。不要把 API secret 打印到日志或 git。

INPUT：回环 ACCEPT `8104`/`3307`/`56380`，非回环 DROP 同端口。规则 `/etc/iptables/rules.v4`，开机 `aci0163-iptables.service`。

临床机隧道（不要把 `os.pem` 拷到临床机）：

- 密钥：临床机 `/root/.ssh/id_ed25519_erp`（公钥已进经营机 `authorized_keys`）
- 单元：`clinic-erp-tunnel.service` → 临床机 `127.0.0.1:8104` 转到经营机回环 `8104`
- 临床机探测：`curl -H "Host: lab.localhost" http://127.0.0.1:8104/api/method/frappe.ping`

**ACI-0164 / ACI-0180：** Integration 在 ERP connection/account 字段与一套完整 credential mode 齐全时装配 REST writer。ACI-0180 云验收必须使用分离模式：`ERPNEXT_INVENTORY_API_KEY/SECRET` 对应 ACI-0146 Stock User，`ERPNEXT_BILLING_API_KEY/SECRET` 对应 ACI-0147 Sales User + Accounts User；不得再填 legacy 共享 `ERPNEXT_API_KEY/SECRET`。容器内 `ERPNEXT_BASE_URL=http://host.docker.internal:8104`，`ERPNEXT_SITE_HOST=lab.localhost`，并加 `extra_hosts: host.docker.internal:host-gateway`。secret 只写未跟踪 `/opt/clinic-os/.env.cloud-test`。`/health/ready` 的 `erpPlatform` 为 `configured` 或 `unconfigured`；未配置不阻断临床就绪。

**ACI-0165：** 另需 `DATABASE_URL` 与诊所映射 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID` / `ERPNEXT_WAREHOUSE` / `ERPNEXT_CUSTOMER` / `CLINIC_TIMEZONE`。云上合成医生身份行是 `tenant-local` / `clinic-local`（不是 `tenant-lab`）。客户 `ACI0147-SYNTH-CUSTOMER`，库位 `Stores - ACS`，时区 `Asia/Shanghai`。齐全时装配 HTTP BillingProvider、durable 过账仓储与收费审计。`clinicErpHttp=configured`。范围不一致失败关闭。

**ACI-0166：** 同一组成门禁再装配 ERP 批次 Reader 与 durable 发药核验仓储，并执行迁移 0023。

**ACI-0167：** `DATABASE_URL` 齐全时装配 durable 病历草稿与处方草稿仓储、本地药品目录与 Lite 库存状态，不再要求 `DEVELOPMENT_CLINICAL_WRITES`。`/health/ready` 的 `clinicalWriteStores` 为 `configured` 或 `unconfigured`。

**ACI-0168：** 同一 `DATABASE_URL` 再装配 durable 患者确认回执（迁移 0024）。`/health/ready` 的 `patientConfirmation` 为 `configured` 或 `unconfigured`。内存确认门不得进入生产 HTTP。

**ACI-0169：** 临床测试机已按 `delivery/dlv00-clean-baseline@78257c3` 重建 Integration，迁移 0022–0024 已应用。公网 `/api/health/ready` 现为 `clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`。Dex/Medplum/身份行未重建。合成 Quick Visit 已创建 Encounter。前端静态资源哈希与 `cloud-test-c1d6dd5` 相同，未改 `clinic.boonai.cn`。

**ACI-0170：** `DATABASE_URL` 齐全时装配 durable 今日任务板（投影表 0017 + 读审计迁移 0025）。`/health/ready` 的 `todayBoard` 为 `configured` 或 `unconfigured`。任务板仍是工作视图，不是病历或经营事实源。Quick Visit 创建 Encounter 后尽最大努力投影 `WAITING_INTAKE`，失败不阻断接诊。

**ACI-0171：** 合成医生 `identity_qualification_projection.practitioner_reference` 必须是 `PractitionerRole/{id}`。ACI-0162 曾写入 `Practitioner/{practitionerId}`，临床历史/过敏/体征因此失败关闭。修复后不要把空集合解释为无过敏。既有主机用 `infra/docker/cloud-test/bind-practitioner-role-on-cvm.sh` UPDATE，禁止重跑 `install-on-cvm.sh`。

**ACI-0172：** Encounter 创建后尽最大努力把 Encounter id 写回确认回执。医生工作台按本接诊查找后显示 `recorded` / `not-recorded`。查找失败保持未记录，不 503 工作台。确认回执不是 Patient 临床事实，工作台不得返回回执 UUID。历史 `encounter_id IS NULL` 保持未记录，须用新 Quick Visit 核验。合成机已应用迁移 0026，预览前端当时为 `cloud-test-aci0172`。新 Quick Visit Encounter `411289ad-e9df-4476-82ee-d34b2df9de90` 显示「身份确认记录：已记录（本接诊）」。空过敏/病史仍是未建立已确认记录。保留 `cloud-test-c1d6dd5` 供回滚。未改 `clinic.boonai.cn`。

**ACI-0173：** 医生工作台把既有 `POST /v1/encounters/:id/note-confirm` 接到显式「确认正式病历」按钮。保存只写草稿，不会成为 `CLINICIAN_CONFIRMED`。确认后病历只读，任务行显示「已医生确认（本接诊）」。预览前端 `current` → `cloud-test-aci0173`（资源 `index-DXz0AiKH.js`）。新 Quick Visit Encounter `9b254f6f-941f-4e2b-97db-95ae0c1db7e6` 保存草稿后显式确认，徽章为「已医生确认（正式病历）」。空过敏/病史仍是未建立已确认记录。补正/作废不在本切片。未改 `clinic.boonai.cn`。

**ACI-0174：** 医生工作台把既有 `POST /v1/encounters/:id/prescription-sign` 状态接到任务行。保存只写草稿，不会成为 `SIGNED`。显式「签署正式处方」才签方。预览前端 `current` → `cloud-test-aci0174`（资源 `index-Dc4r_3UW.js`）。云上首次 `PUT /prescription-draft` 曾因 Postgres `CASE` 参数类型推断失败；仓储改为应用层计算 `original_ai_snapshot_hash` 后只重建 Integration。新 Quick Visit Encounter `68ca3439-e8ef-440a-8072-5dfe1cd8f3d4` 保存 PARACETAMOL 草稿后任务行为「草稿未签署；保存不会签方」；过敏未建立弃答并填写知情后显式签署，徽章「已签署正式处方」，任务行「已医生签署（本接诊）」。空过敏/病史仍是未建立已确认记录。未改 `clinic.boonai.cn`。

**ACI-0179 候选 E2E 凭据边界：** 云端认证型 Playwright 套件只从操作者进程的 `CLOUD_DOCTOR_PASSWORD` 注入合成医生密码，仓库代码、配置、测试 fixture 与命令记录不得提供默认值或字符串回退；缺失时认证型用例显式 skip，未授权回调负向用例仍可运行。任何曾进入提交或日志的测试密码必须先轮换，再由独立复核者在隔离合成机运行全链路套件。全链路必须强断言正式诊断、Safety、签方、收费创建/过账/全额付款、发药核验/库存扣减与医生显式完成；可选探测不构成 E2E 通过。该套件不得使用真实患者或生产凭据。

**ACI-0180 对账证据：** 云 E2E 为每次合成运行生成唯一 `runMarker`，并把 Patient、Encounter、durable stock posting、ERP document 与 billing charge 的最小 ID 作为 Playwright attachment 保存；附件不含登录口令、API secret、临床正文或真实身份信息。只有 exact candidate、认证用例无 skip、FHIR/Integration PostgreSQL/ERPNext 记录按相同 Encounter/operation identity 对齐时，才可报告合成云 `E2E-VERIFIED`；仍不等于生产就绪。

**ACI-0208：** 所有者授权在现有两台用演示数据接通收费/发药。公网 `/health/ready` 已是 `erpPlatform=configured` 且 `clinicErpHttp=configured`。合成会话下 `GET /v1/billing/service-items` 现返回 `ACI0146-SYNTH-DRUG` 与 `ACI0147-SYNTH-CONSULT`；演示收费单已创建、过账并现金付清（`POSTED` / `PAID`）。`GET .../fefo-preview` 对 `ACI0146-SYNTH-DRUG` 返回 `PREVIEW_COMPLETE`（批次 `ACI0146-SYNTH-BATCH`，库位 `Stores - ACS`）。经营机补了该药的 Standard Selling 价目（合成单价 1，不是临床价）。前端 `cloud-test-3b2aaa5-oidc` 已含「办理接诊收费 / 查看单据」与「确认发药核验」。发药时 ERP 药品编码填 `ACI0146-SYNTH-DRUG`，核验批次填 `ACI0146-SYNTH-BATCH`。当前仍用 legacy 共享 `ERPNEXT_API_KEY`（分离凭据为空）；容器走 `172.19.0.1:8104` 可达隧道，`host.docker.internal:8104` 失败。未改 `clinic.boonai.cn`。不是浏览器全链路 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。

回退（经营机，会停合成 ERP）：

```bash
cd /opt/clinic-erp/infra/docker
docker-compose --env-file /opt/clinic-erp/.env.erpnext-lab \
  -f compose.erpnext-cloud-test.yml down
```

不要 `docker compose down -v`，除非所有者明确授权丢掉实验室 MariaDB 卷。

## 后续 AI 怎么部署 / 维护

1. 读 `AI-ONDUTY.md`；`FREE` 才改主机或仓库。
2. 改临床机只动 `/opt/clinic-os`、`/opt/clinic-preview`、诊所 Nginx。不要用宝塔覆盖这些路径。
3. 改经营机只动 `/opt/clinic-erp` 与其 compose / 未跟踪 env。不要装宝塔。
4. 跨机：Integration 在临床机，ERP 在经营机。凭据写各机未跟踪 env，**不要**把 ERP 管理员密码或 API secret 提交到 git。ACI-0164 已把 REST writer 写入组成；容器用 `host.docker.internal:8104` + `Host: lab.localhost`。
5. 不要 `push --force`，不要格式化磁盘，不要把真实患者数据放到任一主机。
6. 升配到 4 核 8G：可关机升配或新买后 rsync/卷迁移。轻量套餐未必能直接改规格，以控制台为准。

## 证据与边界

- 临床机公开登录证据：`.agents/work-items/evidence/ACI-0162-cloud-test-deploy.md`
- 经营机合成 ERP 证据：`.agents/work-items/evidence/ACI-0163-erp-cloud-test-deploy.md`
- 本文件只登记主机与操作入口，不提升完成等级。
- 证据上限：实验室 `TESTED` / 合成。**不是** `E2E-VERIFIED`、**不是** `CONTROLLED_PILOT_READY`、**不是** `PRODUCTION-READY`。
- 预览站收费/发药 HTTP 在 ACI-0165/0166 映射、数据库、迁移 0022/0023 与容器重建完成前仍可能显示不可用。ACI-0169 之后 `/health/ready` 已呈 `clinicErpHttp=configured`。ACI-0170 候选装配今日任务板后，`todayBoard` 应为 `configured`；浏览器核验仍属实施者自证，不是独立复核。
