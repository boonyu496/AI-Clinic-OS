# 部署基线

状态：`DRAFT v0.1`。当前仅承诺本地开发 Profile。

## 本地开发

应用在宿主机运行，PostgreSQL、Redis 与 MinIO 通过 `infra/docker/compose.dev.yml` 启动。复制 `.env.example` 为未提交的 `.env` 后运行：

```powershell
docker compose --env-file .env -f infra/docker/compose.dev.yml up -d
corepack pnpm --filter @ai-clinic/integration run db:migrate
corepack pnpm dev
```

`docker compose ... config` 必须在提交前通过。开发凭据不得复用于共享、试点或生产环境。

`MEDPLUM_BASE_URL`、`MEDPLUM_CLIENT_ID`、`MEDPLUM_CLIENT_SECRET` 必须同时配置；留空时 Integration 仍提供 liveness，但 readiness 返回 `503`，Patient/Encounter 路由保持关闭。`DATABASE_URL` 仅用于 Integration 迁移/仓储，不承载 Patient 主数据。

日常开发前滚仍使用 `corepack pnpm --filter @ai-clinic/integration run db:migrate`。ACI-0135 另提供最小迁移实验室（无宿主端口、合成数据）：

```powershell
corepack pnpm test:migration-lab
node scripts/migration-lab/run-migration-lab.mjs
```

自测不需要 Docker。实际实验室会应用当前共享 SQL、证明幂等重放、故意失败事务回滚、校验和冲突失败关闭，并报告工作层对账缺口；它不改写已共享迁移，不自动修复映射，也不授权 D-06A 真实数据迁移。

## 最小历史导入闸（ACI-0204 / T-07）

D-06A 空库起步走 `docs/24-HISTORICAL-IMPORT.md`。领域针脚在 Integration：`src/domain/historical-import-policy.ts`。复用 ACI-0135，不重写实验室脚本。

```powershell
corepack pnpm test:historical-import
```

该门禁证明空库起步不得导入患者/药品/库存/欠款、校验和冲突失败关闭、禁止自动合并与静默覆盖、禁止 PHI 入库。所有者最小集合仍 WITHHELD。它不是 T-07 完成，也不重开 D-06A。

## 本机合成联调实验室（ACI-0139 / ACI-0144）

仅用于合成数据。与日常 `compose.dev.yml` 隔离，主机端口偏移，避免抢占 5432/6379。ACI-0144 增加 loopback HTTPS 员工 OIDC（Dex + Caddy），以满足 `OidcVerifiedIdentityResolver` 的 HTTPS issuer 要求。这不是云部署，也不是 `clinic-preview.boonai.cn`。

```powershell
copy infra\docker\integration-lab.env.example .env.integration-lab
node infra/docker/prepare-integration-lab.mjs
docker compose --env-file .env.integration-lab -f infra/docker/compose.integration-lab.yml up -d
node infra/docker/bootstrap-integration-lab.mjs
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live
```

`.env.integration-lab`、Medplum ClientApplication 密钥和 `infra/docker/.integration-lab-certs/` 不得入库。本实验室不是生产 Medplum、不是公网身份提供方。浏览器员工登录 E2E 见 ACI-0154，默认不在本实验室断言为已验证。

## 本机浏览器员工登录 E2E（ACI-0154）

仅合成数据。复用 ACI-0144 loopback HTTPS OIDC 与 Integration Postgres，不启动 Medplum/ERPNext，不改公网预览站。未配置 OIDC 的 fail-closed 用例不需要 Docker：

```powershell
corepack pnpm test:e2e:staff-login
```

合成员工登录与医生工作台挂载（需 Docker 与未跟踪 `.env.integration-lab`）：

```powershell
node testing/e2e/staff-login/run-regression.mjs --live
```

该套件证明浏览器登录壳与受保护工作台骨架挂载，不得据此声称 `E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 本机 ERPNext/Marley 合成实验室（ACI-0145）

按锁定 tag 自建镜像，仅 loopback。详见 `infra/docker/erpnext-lab/README.md`。

```powershell
Copy-Item infra\docker\erpnext-lab.env.example .env.erpnext-lab
docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml build
docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml up -d
```

`.env.erpnext-lab` 不得入库。首次站点创建可能需要数分钟。就绪探测必须带 `Host: lab.localhost`（`curl.exe -H "Host: lab.localhost" http://127.0.0.1:8104/api/method/frappe.ping`）。这不是生产经营系统。

ACI-0146 在已就绪站点内创建可重放的合成公司、最小权限 API 用户、物料、批次、库存和 Stock Entry 防重字段，并运行真实 REST 库存过账测试：

```powershell
$erpContainer = docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml ps -q erpnext
docker cp infra/docker/erpnext-lab/bootstrap-aci0146-lab.py "${erpContainer}:/tmp/bootstrap-aci0146-lab.py"
docker exec $erpContainer bench --site lab.localhost execute "exec(open('/tmp/bootstrap-aci0146-lab.py').read(), globals())"
$env:ACI0146_LIVE_ERPNEXT = "true"
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live/aci0146-erpnext-stock-posting.live.test.ts
```

Live test 还需要从未跟踪的 `.env.erpnext-lab` 向当前进程注入实验室管理员密码，用于派生 fixture API secret；不得打印或提交该值。此证据只覆盖合成批次的扣减、幂等重放、只读对账、退回、payload 冲突和负库存拒绝。它不授权生产凭据、真实经营数据、server 装配、迁移或部署。

ACI-0147 在同一站点内增加合成 Customer、非库存服务 Item、Item Price，以及 Sales Invoice / Payment Entry 防重字段，并运行真实 REST 收费与收款测试：

```powershell
$erpContainer = docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml ps -q erpnext
docker cp infra/docker/erpnext-lab/bootstrap-aci0147-lab.py "${erpContainer}:/tmp/bootstrap-aci0147-lab.py"
docker exec $erpContainer bench --site lab.localhost execute "exec(open('/tmp/bootstrap-aci0147-lab.py').read(), globals())"
$env:ACI0147_LIVE_ERPNEXT = "true"
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live/aci0147-erpnext-billing.live.test.ts
```

此证据只覆盖合成发票过账、部分收款、欠款对账、幂等重放、payload 冲突和超收拒绝。它不授权退款/日结、生产凭据、真实财务数据、server 装配、迁移或部署。

ACI-0148 复用同一合成 Customer/Item，并为 API 用户补充发票 cancel 权限，再运行真实 REST 退款与作废测试：

```powershell
$erpContainer = docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml ps -q erpnext
docker cp infra/docker/erpnext-lab/bootstrap-aci0148-lab.py "${erpContainer}:/tmp/bootstrap-aci0148-lab.py"
docker exec $erpContainer bench --site lab.localhost execute "exec(open('/tmp/bootstrap-aci0148-lab.py').read(), globals())"
$env:ACI0148_LIVE_ERPNEXT = "true"
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live/aci0148-erpnext-refund.live.test.ts
```

此证据只覆盖合成部分退款、超退拒绝、未收款发票作废、仍有净收款时作废拒绝、幂等重放和只读对账。它不授权日结自动调账、生产凭据、真实财务数据、server 装配、迁移或部署。

ACI-0149 复用同一合成 Customer/Item，只读聚合当日 Sales Invoice 与 Payment Entry：

```powershell
$erpContainer = docker compose --env-file .env.erpnext-lab -f infra/docker/compose.erpnext-lab.yml ps -q erpnext
docker cp infra/docker/erpnext-lab/bootstrap-aci0149-lab.py "${erpContainer}:/tmp/bootstrap-aci0149-lab.py"
docker exec $erpContainer bench --site lab.localhost execute "exec(open('/tmp/bootstrap-aci0149-lab.py').read(), globals())"
$env:ACI0149_LIVE_ERPNEXT = "true"
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live/aci0149-erpnext-daily-close.live.test.ts
```

此证据只覆盖合成空营业日零值、部分收款与退款后的日结对账、跨 scope 隔离和作废笔数。它不授权自动调账、锁账、生产凭据、真实财务数据、迁移或部署。

## Integration ERP REST 组成（ACI-0164）

Integration `server.ts` 在八个 ERP 环境变量同时存在时装配 `ErpNextRestInventoryWriter` 与 `ErpNextRestBillingWriter`。默认 TCP 目标是临床机隧道 `http://127.0.0.1:8104`，Frappe 站点头是 `Host: lab.localhost`。Node 默认 `fetch` 可能改写 Host，因此组成层使用 `createErpNextSiteFetch()` 保留站点头。

容器内要到达宿主隧道时，把 `ERPNEXT_BASE_URL` 设为 `http://host.docker.internal:8104`，并加 `extra_hosts: host.docker.internal:host-gateway`；Host 头仍是 `lab.localhost`。密钥只进未跟踪 env。`/health/ready` 增加 `erpPlatform=configured|unconfigured`，ERP 未配置不阻断临床就绪。

durable 库存过账仓储与 HTTP `BillingProvider` 在诊所→ERP 映射、数据库与 ERP REST 变量同时齐全时装配（ACI-0165）。缺任一项则收费/发药 HTTP 继续失败关闭。禁止把 `clinic.boonai.cn` 配成 ERP 站点。合成云主机操作见 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`。

## Integration 诊所 ERP HTTP 组成（ACI-0165）

当 ERP REST 八项、诊所映射五项（`CLINIC_ERP_TENANT_ID`、`CLINIC_ERP_CLINIC_ID`、`ERPNEXT_WAREHOUSE`、`ERPNEXT_CUSTOMER`、`CLINIC_TIMEZONE`）与 `DATABASE_URL` 同时齐全时，Integration 装配：

- HTTP `DurableErpBillingProvider`（Postgres 收费单视图 + ERP Item Price 读取 + Sales Invoice/Payment Entry 写入）
- durable `PostgresStockPostingRepository`
- Postgres 收费审计
- 映射诊所时区资料（仅精确 tenant/clinic 命中）

请求 tenant/clinic 必须与映射一致，否则 `403 CLINIC_ERP_MAPPING_SCOPE_MISMATCH`。映射或数据库缺一则保持 `UnconfiguredBillingProvider` 与未装配过账仓储。`/health/ready` 增加 `clinicErpHttp=configured|unconfigured`。现金收款才写 ERP Payment Entry；外部已确认付款返回 `409 BILLING_ERP_CASH_ONLY`。不是 `PRODUCTION-READY`。

```powershell
corepack pnpm --filter @ai-clinic/integration exec vitest run src/clinic-erp-mapping.test.ts src/clinic-erp-http-runtime.test.ts src/adapters/billing/durable-erp-billing-provider.test.ts src/database/billing-stock-aci0165.test.ts
```

## Integration ERP 批次 Reader 与发药核验仓储（ACI-0166）

当 ACI-0165 的同一组成门禁满足时，额外装配：

- 经验证的 `ErpNextRestInventoryReader`（`Item` + `Batch` + `get_batch_qty`，只读映射库位）
- durable `PostgresDispenseVerificationRepository`（迁移 0023）

请求 scope 与映射不一致时不读取 ERP。`Batch.disabled` 视为隔离；不发明召回状态。禁止内存发药仓储作为生产 HTTP 路径。发药 POST 仍要求已签署处方、二次核验与审计；核验本身不扣库存。不是 `PRODUCTION-READY`。

```powershell
corepack pnpm --filter @ai-clinic/integration exec vitest run src/adapters/erpnext/erpnext-rest-inventory-reader.test.ts src/database/dispense-verification-repository.test.ts src/clinic-erp-http-runtime.test.ts src/database/migration-numbering.test.ts
```

## Integration durable 临床写仓储（ACI-0167）

当 `DATABASE_URL` 存在时，Integration 装配：

- durable `PostgresEncounterNoteRepository`
- durable `PostgresPrescriptionDraftRepository`
- `LocalDrugCatalogProvider`
- `LocalInventoryStatusProvider`

该组成与 `DEVELOPMENT_CLINICAL_WRITES` 无关，因此 `IAM_RUNTIME_MODE=production_verified` 也可打开病历草稿、处方草稿、药品目录与 Lite 库存状态 HTTP。缺数据库时保持 `503 CLINICAL_NOTE_WORKFLOW_UNCONFIGURED` / `PRESCRIPTION_WORKFLOW_UNCONFIGURED` / `DRUG_CATALOG_UNCONFIGURED` / `INVENTORY_STATUS_UNCONFIGURED`。`/health/ready` 增加 `clinicalWriteStores=configured|unconfigured`。

`FixedDevelopmentPrincipalResolver` 仍只在 `DEVELOPMENT_CLINICAL_WRITES=true` 且 `NODE_ENV=development` 时接线。`InMemoryPatientConfirmationGate` 不得进入生产 HTTP。不是 `PRODUCTION-READY`。

```powershell
corepack pnpm --filter @ai-clinic/integration exec vitest run src/clinical-write-runtime.test.ts src/app.test.ts
```

## Integration durable 患者确认回执（ACI-0168）

当 `DATABASE_URL` 存在时，Integration 再装配：

- durable `PostgresPatientConfirmationGate`（迁移 0024）
- 既有 `PostgresPatientConfirmationAuditRepository`

回执只存租户/诊所/主体/患者 id、签发与 Encounter 幂等键哈希、过期时间。五分钟 TTL；同一回执只能绑定一个 Encounter 幂等键。跨范围查找失败关闭且不泄露其他租户是否存在回执。缺数据库保持 `503 PATIENT_CONFIRMATION_GATE_UNCONFIGURED`。`/health/ready` 增加 `patientConfirmation=configured|unconfigured`。不引入签名 JWT 或客户端确认凭据。不是 `PRODUCTION-READY`。

```powershell
corepack pnpm --filter @ai-clinic/integration exec vitest run src/patient-confirmation-runtime.test.ts src/database/patient-confirmation-gate.test.ts src/database/migration-numbering.test.ts src/app.test.ts
```

## P0 试点边界

计划采用 Docker Compose + reverse proxy；Medplum、ERPNext/Marley、数据库、对象存储和自研服务保持独立容器/服务。P0 不引入 Kubernetes、Service Mesh、Kafka、OpenSearch 或 Neo4j。

试点前仍需完成：

- 为已固定的第三方源码版本构建并验证不可变镜像/digest；
- TLS、密钥管理、MFA、最小权限和网络分区；
- 加密备份、异地副本、恢复演练与恢复日志；
- 审计留存、日志脱敏和监控告警；
- 数据驻留、隐私、等保（如适用）及医疗合规评估；
- AI/ASR/知识服务降级演练。

当前 compose 文件不是生产模板。

## ACI-0134 安全与恢复基线

`infra/security/deployment-security-baseline.json` 是可机检的 development/test 契约，不是生产配置或安全签字：

- 外部入口只允许 TLS 1.2/1.3，明文 HTTP 只能重定向；证书和私钥必须由运行时托管 secret 文件注入，仓库、镜像层、浏览器存储和普通日志禁止承载 secret；
- secret 必须具备 `CREATED → ACTIVE → ROTATING → REVOKED → DESTROYED` 生命周期，轮换需重叠验证，撤销/销毁需保留不含 secret 值的证据；
- 当前开发与合成联调 Compose 的宿主端口全部显式绑定 `127.0.0.1`。数据库、Redis、Medplum 实验室端口、MinIO API/控制台不得直接成为公网入口；
- `infra/security/nginx.pilot.conf.template` 仅冻结反向代理契约。没有已批准域名、托管证书、固定镜像 digest、私有网络和安全责任人验收时不得启用为生产入口。

静态及负向门禁：

```powershell
corepack pnpm validate:deployment-security
corepack pnpm scan:loopback-ports
```

端口扫描器强制限制在 loopback；其结果只证明执行时该工作站所扫端口，不能替代云防火墙、互联网边界或生产主机扫描。

## 备份与恢复演练

暂定目标保持关键数据 `RPO ≤ 15 分钟`、核心临床可用性 `RTO ≤ 4 小时`。`infra/operations/recovery-lab/` 提供不含患者数据的 PostgreSQL 隔离实验室：内存生成凭据和 AES-256-GCM 测试密钥，生成 `pg_dump`、加密、完整性校验、恢复到第二实例、逐行散列比对、测量 RPO/RTO，随后删除容器、卷、密钥和备份文件。

```powershell
corepack pnpm test:recovery-drill
node infra/operations/recovery-lab/run-recovery-drill.mjs
```

第一条只运行无需 Docker 的负向/密码学自测。第二条需要本机 Docker，并输出不含凭据的 JSON。即使合成实验室通过，也不能证明 Medplum、ERPNext/Marley、MinIO、异地副本、生产 KMS、真实证书续期或生产拓扑恢复；恢复后必须由授权人员完成临床/库存/财务对账，再人工批准恢复写入。

## 境内异地隔离恢复（ACI-0202 / T-05）

D-02 冻结的上海 `ap-shanghai` 加密备份走 `docs/22-OFFSITE-RESTORE.md`。领域针脚在 Integration：`src/domain/offsite-restore-policy.ts`。

```powershell
corepack pnpm test:offsite-restore
```

该门禁证明临床/经营/Integration 分系统信封、隔离只读恢复、散列对账失败关闭、禁止静默覆盖、禁止宣称生产 RPO。它不连接上海 COS 或生产 KMS，不是 T-05 完成，也不重开 D-02。

## 成都生产平台装配目录（ACI-0203 / T-06）

D-02 冻结的成都 `ap-chengdu` Docker Compose 生产专用环境走 `docs/23-PRODUCTION-PLATFORM.md`。领域针脚在 Integration：`src/domain/production-platform-assembly-policy.ts`。

```powershell
corepack pnpm test:production-platform
```

该门禁证明 Medplum/ERPNext/PostgreSQL/Dex/Integration 与 clinic/company/warehouse/customer 映射清单、写入失败关闭、禁止北京预览站升生产、禁止密钥入库。它不 SSH 成都或北京主机，不是 T-06 完成，也不重开 D-02。

## 北京双机纯净重装物料（ACI-0248 / D-02-B）

D-02-B 初期过渡把北京临床机与经营机在 **Debian 12 控制台纯净重装之后** 作为冷启动生产候选。Compose、Swap、autossh 自愈隧道与 T-01 身份规划草案在 `infra/docker/production/`。production Compose 不引用 lab/cloud-test 运行物，应用镜像必须以不可变 digest 注入；Medplum Binary 使用持久卷。安全扫描会递归检查回环端口和 production BOM 语义。

```powershell
corepack pnpm test:production-platform
corepack pnpm validate:deployment-security
node infra/docker/production/validate-production-bom.mjs \
  --clinical-env /etc/clinic-os/clinical.env \
  --operations-env /etc/clinic-os/operations.env
```

两个环境文件参数必须成对提供；该门禁会拒绝未用 `@sha256:` digest 固定的 Integration 或 ERPNext/Marley 应用镜像。省略参数只验证仓库软件目录，不能作为主机装配证据。

该门禁证明两套独立 Compose、脏预览站升产失败关闭、8 GiB/4 GiB Swap、禁止 lab 运行物、必需变量失败关闭、autossh 单一路径、Dex/TOTP 接线、Binary 持久卷与仓库占位文件检查。它不证明镜像已发布或签名，不是主机已重装，不是 DNS 已改，不是 T-06 完成，也不是 `PRODUCTION-READY`。

## 纸质连续性与试点监控（ACI-0137）

系统不可写时走 `docs/18-PAPER-CONTINUITY.md`；试点值班看 `docs/19-PILOT-MONITOR.md`。可机检配置在 `infra/operations/pilot-monitor/`：

```powershell
corepack pnpm test:pilot-monitor
```

该门禁证明纸质单据与监控信号存在、禁止在第 13.1 节签字前启动试点、禁止真实身份入看板、禁止纸质自动过账。它不是受控真实试点，也不是生产监控平台。

## 最小运营告警与值守（ACI-0201 / T-04）

审计失败、临床/库存/收费 UNKNOWN、备份失败、磁盘和证书到期走 `docs/21-OPS-ALERTING.md`。领域目录在 Integration：`src/domain/ops-alert-policy.ts`。

```powershell
corepack pnpm test:alert-ops
```

该门禁证明最小告警目录、双肩值守必须记停写、15 分钟后升级夜间替补（仅停写）、告警记录不含 PHI、生产 webhook/短信 WITHHELD。它不是生产监控平台，不是 T-04 完成，也不重开 D-02。

## 现场走查目录（ACI-0205 / T-08）

D-06B 设备无关走查走 `docs/25-FIELD-WALKTHROUGH.md`。领域针脚在 Integration：`src/domain/field-walkthrough-policy.ts`。

```powershell
corepack pnpm test:field-walkthrough
```

该门禁证明打印/扫码/纸质/A11Y 走查清单、扫码不自动发药收费、禁止型号绑定。医生现场签字仍 WITHHELD。它不是 T-08 完成，也不重开 D-06B。

## 真实边界故障注入目录（ACI-0206 / T-09）

剩余 live 注入走 `docs/26-LIVE-RELIABILITY.md`。领域针脚在 Integration：`src/domain/live-reliability-injection-policy.ts`。ACI-0187 合成矩阵保持已记录基线。

```powershell
corepack pnpm test:live-reliability
```

该门禁证明仍缺的 PostgreSQL/Medplum/ERPNext 注入清单、同一幂等键冲突失败关闭、禁止自动修复。live 实测仍 WITHHELD。它不是 T-09 完成，也不重写 ACI-0187。

## 发布工件与供应链目录（ACI-0207 / T-10）

当前 RC 供应链走 `docs/27-RELEASE-SUPPLY-CHAIN.md`。领域针脚在 Integration：`src/domain/release-supply-chain-policy.ts`。历史 ACI-0151/0152 只证明当时的依赖树。

```powershell
corepack pnpm test:release-supply-chain
corepack pnpm audit:dependencies
```

该门禁证明仍缺的镜像 digest/SBOM 清单，并要求对当前 RC 重跑 `pnpm audit --prod`。镜像与 SBOM 仍 WITHHELD。它不是 T-10 完成，也不是 `PRODUCTION-READY`。

## 上线与回退决策包（ACI-0138）

从试点转正式生产看 `docs/20-GO-LIVE-ROLLBACK.md`。可机检配置在 `infra/operations/go-live-decision/`：

```powershell
corepack pnpm test:go-live-decision
```

该门禁证明第 13.2 节条件与回退动作存在，并在缺少三方「正式上线签字」时失败关闭。它不是生产启用，也不是 `PRODUCTION-READY`。

## P1 现场与生产准入矩阵（ACI-0246）

31 计划 P1 / Phase 6 的 fail-closed 台账见 `.agents/work-items/evidence/ACI-0246-p1-enablement-matrix.md`。对照交付计划 T-01～T-10 与第 13.1/13.2 节。总状态 `SOFTWARE_SLICE_TESTED / PRODUCTION_ENABLEMENT_WITHHELD`。这不是试点已签字、不是上线、不是 `PRODUCTION-READY`。

## ACI-0316 W02 发布门禁后继入口

W02/B0新增受控入口 node infra/operations/release/release-production.mjs，合同见 infra/operations/release/README.md 与 docs/governance/ACI-0316-IMMUTABLE-RELEASE-GATE.md。使用 build/deploy/verify 分离阶段；正式发布必须绑定 exact 清洁候选、接受包含、签名批准、备份/停写/回滚与运行字节。旧镜像说明不能代替本入口。当前仅实施候选，未真实 Docker/远端 CI/生产验证，GO_LIVE_WITHHELD 不解除。


## 2026-10-08 ACI-0317软件后继

W03新平台装配软件候选；真实Dex/同账号TOTP/Compose未验证，不授权实际装配或部署。


## ACI-0329版本化接受清单后继（DRAFT）

既有不可变发布入口新增source-only前置与版本2选择器，原registry/接受历史保持；无本软件独立VR/AP时activation=null、实际build拒绝。详见[版本化合同](./governance/ACI-0329-VERSIONED-ACCEPTED-SCOPE.md)。不替代批次/真实配置/知识/恢复/发布授权。


## ACI-0332 F01外部source接受原件（DRAFT）

新documents可选source_acceptance_custody指定源码外Linux/root不可变原件根与raw index_ref；可信DEPLOY_APPROVAL签名绑定source_acceptance_custody_sha256，index绑定实际source SHA/tree、AP/VR全raw/self链。deploy/verify共享来源前置并保留clean HEAD/tree/lock/acceptedScope。旧CLI/manifest1.0.0保持，不启用未独立接受的新控制。详见[0332合同](./governance/ACI-0332-SOURCE-ACCEPTANCE-CUSTODY-REPAIR.md)。没有真实主机/签名/配置/备份/批次或构建部署。


## ACI-0333受控控制版本链（DRAFT）

selector2保留原业务registry/AP，将当前controller与历史控制接受义务按原selector字段、AP/VR/freeze/tag/祖先/全字节绑定，原manifest不变。新合同未独立接受control_activation=null，实际入口拒绝。控制版本接受/metadata激活与正式source/配置/批次/恢复/生产授权分开。见[0333合同](./governance/ACI-0333-CONTROL-SCOPE-SUCCESSOR.md)。
