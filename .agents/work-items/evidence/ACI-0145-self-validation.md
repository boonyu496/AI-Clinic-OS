# ACI-0145 实施者自证（非独立复核）

- 时间：2026-09-09 11:35 +08:00
- 实施主体：`cursor@host`
- 基线：`delivery/dlv00-clean-baseline@7670b569f6e7daf2d3bda052d8b731e0b7efc99f`
- 分支 / worktree：`cursor/aci-0145-erpnext-lab` @ `C:\Temp\aci0145-erpnext-lab`（**尚未 git commit**）
- 实验室：`infra/docker/compose.erpnext-lab.yml`（自建 Frappe/ERPNext/Marley + MariaDB 11.8 + Redis 7）

## 已执行命令与结果

| 命令                                                                                       | 结果                                                                                                                                   |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| 自建镜像 `ai-clinic-os/erpnext-marley-lab:v16.32.0-marley-16.5.1`                          | PASS；本机镜像 ID `sha256:bf4e23c8c2b1ca6a7cad3b149500de8a050cdd8fac469f75db6a0d311de486fb`（未推 registry，Docker 将其显示为 Digest） |
| `docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml up -d` | PASS；ERP `127.0.0.1:8104`、MariaDB `127.0.0.1:3307`、Redis `127.0.0.1:56380` 均为 healthy                                             |
| `docker inspect` 主机端口                                                                  | PASS；三项均为 `HostIp=127.0.0.1`                                                                                                      |
| `bench --site lab.localhost install-app erpnext`                                           | PASS（exit 0）；本 volume 首次引导曾因无效 `install-app --skip-assets` 只装了 Frappe，已用当前 entrypoint 手工补装                     |
| `bench --site lab.localhost install-app healthcare`                                        | PASS（exit 0）；Marley 应用名 `healthcare`                                                                                             |
| `bench --site lab.localhost list-apps`                                                     | PASS：`frappe 16.31.0`、`erpnext 16.32.0`、`healthcare 16.5.1`                                                                         |
| `curl.exe -H "Host: lab.localhost" http://127.0.0.1:8104/api/method/frappe.ping`           | PASS：`{"message":"pong"}`                                                                                                             |
| `git check-ignore -v .env.erpnext-lab`                                                     | PASS；被 `.gitignore` 的 `.env.*` 忽略；`ls-files` 无该文件                                                                            |
| `vitest run src/testing/live/aci0145-erpnext.live.test.ts`                                 | PASS：1 file / 1 test                                                                                                                  |

未打印管理员口令、数据库口令或其它密钥。

## 证据等级（诚实标注）

- 本机 loopback 合成 ERP HTTP `frappe.ping`：实验室 `TESTED`
- 锁定 tag 自建镜像运行时（list-apps 版本匹配 `versions.yaml`）：实验室 `TESTED`
- 完整发药过账 / 收费 / 日结：未执行
- Integration 经营写入（非 `UnconfiguredBillingProvider`）：未接线；Doctor Web 本切片范围外
- 独立复核：未执行（须另一 AI，不能是 `cursor@host`）
- 生产使用 / 云部署 / `clinic-preview.boonai.cn`：未授权、未触碰
- 不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`
- 尚无 git commit，因此没有 exact candidate SHA

## 实现说明（复核要点）

- Dockerfile 锁定 Frappe `v16.31.0` / `6a329d068416768ec47ccd3326b9cc95a8d7bf99`，ERPNext `v16.32.0` / `81a6f97566b83609c3917404a560b673050e907d`，Marley `v16.5.1` / `fe0af92825f3ad303dae4c6e241aa876ffd70841`。
- apt 构建走腾讯云公开 Debian 镜像；不是把实验室部署到腾讯云。
- `bench init` / `get-app` 使用 `--skip-assets`（实验室不需要 Desk UI）。`install-app --skip-assets` 在此 bench 无效，entrypoint 已改为普通 `install-app`。
- 对 `127.0.0.1:8104` 的请求必须带 `Host: lab.localhost`，否则站点 404。
- 现有 sites volume 已补装 `erpnext` + `healthcare`。全新 `down -v` 后应由 entrypoint 自动 `new-site` 并安装两应用。
- `.env.erpnext-lab` 不入库。

## 禁止项核对

- 未使用 SSH 连接或部署云服务器
- 未修改 `clinic-preview.boonai.cn`、`/opt/clinic-preview` 或 `www.boonai.cn`
- 未写入真实库存/收费/患者数据
- 未把内存假适配器称作 ERPNext 集成
- 未 merge、push origin 或 deploy
- 实施者未自我最终验收
