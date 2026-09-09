# ERPNext / Marley synthetic lab (ACI-0145)

状态：`AWAITING_VALIDATION / SYNTHETIC_ONLY`

按 `third-party-reference/versions.yaml` 自建镜像：

- Frappe `v16.31.0` (`6a329d068416768ec47ccd3326b9cc95a8d7bf99`)
- ERPNext `v16.32.0` (`81a6f97566b83609c3917404a560b673050e907d`)
- Marley `v16.5.1` (`fe0af92825f3ad303dae4c6e241aa876ffd70841`)

Python 3.14、MariaDB 11.8、Node 24。本仓库没有已验证的公共 all-in-one digest。本机构建时 apt 默认走腾讯云公开 Debian 镜像 `https://mirrors.cloud.tencent.com`（不是把实验室部署到腾讯云；`mirror.ccs.tencentyun.com` 只在腾讯云内网可用）。若本机 TUN 假 IP 掐断 TLS，构建可通过 `ERPNEXT_LAB_HTTP_PROXY` 走 Clash mixed 端口。不关闭 TLS 校验。可用 `APT_DEBIAN_MIRROR` 覆盖。

```powershell
Copy-Item infra\docker\erpnext-lab.env.example .env.erpnext-lab
docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml build
docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml up -d
```

首次启动会创建合成站点 `lab.localhost` 并安装 `erpnext` 与 `healthcare`（Marley）。HTTP 仅绑定 `127.0.0.1:8104`。密钥只写未跟踪 `.env.erpnext-lab`。

就绪探测（站点名必须放在 Host 头，因为 loopback 地址不是 `lab.localhost`）：

```
curl.exe -H "Host: lab.localhost" http://127.0.0.1:8104/api/method/frappe.ping
```

本机构建镜像 ID（未推送到 registry，Docker 将其显示为 Digest）：`sha256:bf4e23c8c2b1ca6a7cad3b149500de8a050cdd8fac469f75db6a0d311de486fb`。这不是生产镜像。

这不是生产 ERP，不是 `clinic-preview.boonai.cn`，也不是完整发药/收费过账。独立复核须非实施者。

回滚：`docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml down`。
