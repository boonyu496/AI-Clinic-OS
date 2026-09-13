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

## ACI-0146 合成库存过账 fixture

ACI-0146 在已启动的锁定版本容器内增加最小公司、库位、`Stock Entry` 唯一操作哈希字段和仅具 `Stock User` 角色的合成 API 身份。脚本可重放；API secret 由容器内未跟踪的实验室管理员口令派生，既不写入仓库也不打印。

```powershell
docker cp infra/docker/erpnext-lab/bootstrap-aci0146-lab.py ai-clinic-os-erpnext-lab-erpnext-1:/tmp/bootstrap-aci0146-lab.py
docker exec ai-clinic-os-erpnext-lab-erpnext-1 bench --site lab.localhost execute "exec(open('/tmp/bootstrap-aci0146-lab.py').read(), globals())"
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live/aci0146-erpnext-stock-posting.live.test.ts
```

唯一字段 `custom_ai_clinic_operation_hash` 防止同一 tenant/clinic/source event/idempotency identity 生成两张库存事务；`custom_ai_clinic_payload_hash` 用于拒绝同键异载荷。fixture 使用固定合成 Item/Batch，live 测试只创建带随机 operation identity 的可审计 Stock Entry，不删除或改写既有经营记录。此 fixture 不是生产迁移；真实环境必须由受控 ERPNext 自定义应用/fixture 交付并重新做权限与并发验收。

## ACI-0147 合成收费与收款 fixture

ACI-0147 在同一锁定版本容器内增加合成 Customer、非库存服务 Item、Item Price，以及 `Sales Invoice` / `Payment Entry` 唯一操作哈希字段和仅具 `Sales User` + `Accounts User` 角色的合成 API 身份。脚本可重放；API secret 由容器内未跟踪的实验室管理员口令派生，既不写入仓库也不打印。

```powershell
docker cp infra/docker/erpnext-lab/bootstrap-aci0147-lab.py ai-clinic-os-erpnext-lab-erpnext-1:/tmp/bootstrap-aci0147-lab.py
docker exec ai-clinic-os-erpnext-lab-erpnext-1 bench --site lab.localhost execute "exec(open('/tmp/bootstrap-aci0147-lab.py').read(), globals())"
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live/aci0147-erpnext-billing.live.test.ts
```

唯一字段防止同一 identity 生成两张发票或两张收款单；payload hash 拒绝同键异载荷。live 测试只创建带随机 operation identity 的可审计财务单据，不删除既有经营记录，不处理真实患者。此 fixture 不是生产迁移。

## ACI-0208 合成药品卖价（预览试用）

ACI-0208 只给已有库存药 `ACI0146-SYNTH-DRUG` 补一条 Standard Selling 价目，让预览收费下拉能同时出现诊费与演示药。脚本可重放，不创建用户、不轮换 API secret。合成单价 1，不是临床价。

```powershell
docker cp infra/docker/erpnext-lab/bootstrap-aci0208-synth-drug-price.py docker_erpnext_1:/tmp/bootstrap-aci0208-synth-drug-price.py
docker exec -w /home/frappe/frappe-bench docker_erpnext_1 bench --site lab.localhost execute "exec(open('/tmp/bootstrap-aci0208-synth-drug-price.py').read(), globals())"
```

回滚：`docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml down`。
