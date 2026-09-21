# ACI-0252 合成作用域 platform-clinic 生命周期对齐证据

- 执行时段：2026-09-20 23:32–23:48 +08:00
- 执行主体：`cursor@host`
- 部署基线：`44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`
- 结论：`PARTIAL_PASS / LIFECYCLE_ALIGNED / AWAITING_VALIDATION / GO_LIVE_WITHHELD`

## 授权与边界

项目所有者授权仅为既有合成作用域 `CLN-PROD-001 / CLN-MAIN-001` 补齐可审计的 platform-clinic 生命周期记录及必要绑定。禁止改绑合成医师，禁止绕过或弱化运营门禁，禁止创建 Patient/Encounter，禁止改产品代码、容器、DNS 或公网端口。

HTTP `POST /v1/platform-admin/tenants` 的标识符模式只接受小写 `a-z0-9-`，无法登记现有大写作用域。本轮使用已部署 Integration 镜像内的 `PostgresPlatformClinicRegistry` 正式方法，保留同一套状态机、版本校验与 `platform_clinic_lifecycle_audit_event` 写入。

## 写入前只读核验

- `identity_user` 仅 1 行：`02490000-0000-4000-8000-000000000001`，`ACTIVE`，issuer `https://clinic.boonai.cn/dex`。
- membership / DOCTOR / PHYSICIAN / TOTP 均绑定 `CLN-PROD-001 / CLN-MAIN-001`。
- `platform_tenant_registry` 与 `platform_clinic_registry` 对该作用域均为零行。
- Medplum `Organization` 检索总数为 0。
- ERP 公司名为 `Clinic`（计费/库存分离 API 键存在；共享 `ERPNEXT_API_KEY` 为空）。

## 正式生命周期

1. 创建缺失的合成诊所 Organization，引用 `Organization/bcd953ee-f406-4785-b494-713756ea94f1`。未创建或修改 Patient、Practitioner 或 PractitionerRole。
2. `createTenantWithPrimaryClinic`：`PENDING_CONFIGURATION`，`status_version=1`。
3. `bindExternalSystems`：Medplum Organization + ERP 公司 `Clinic`，`PLATFORM_MANAGED_UNVERIFIED`，`status_version=2`。
4. `verifyExternalBindings`：`PLATFORM_VERIFIED`，`status_version=3`。
5. `ACTIVATE`：`ACTIVE`，`status_version=4`。

审计事件：`TENANT_PRIMARY_CLINIC_CREATED`、`CLINIC_EXTERNAL_BINDINGS_RECORDED`、`CLINIC_EXTERNAL_BINDINGS_VERIFIED`、`CLINIC_ACTIVATE`。actor_role 均为 `PLATFORM_ADMIN`。

身份指纹（前后一致）：`0302b1ea7f5258c291e647a91ef1e863f3d156d9d241fb868e8008797f4cd894`。

## 门禁与不变量

- 合成医师仍为 `CLN-PROD-001 / CLN-MAIN-001`、`DOCTOR`、`PHYSICIAN`、`staff_mfa_totp=CONFIRMED`。
- 无会话的 `POST /v1/patients` 对未知诊所 `cln-unknown-001` 仍返回 423 `CLINIC_NOT_OPERATIONAL`。
- 同一探针对已激活的 `CLN-PROD-001 / CLN-MAIN-001` 返回 401 `AUTHENTICATION_REQUIRED`，不再被运营门禁阻断，也未创建 Patient。
- 既有 `PractitionerRole/02490000-0000-4000-8000-000000000010` 在 Medplum 中仍为 404；本轮未创建或改写该资源。

## 未做

- 未改绑医师，未修改 TOTP、角色或资格。
- 未绕过或弱化运营门禁。
- 未创建 Patient 或 Encounter，未恢复浏览器 P0。
- 未改 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID`（主机仍为 UUID，与医师作用域字符串不同）。该差异会在后续收费/发药映射中暴露，不在本授权内修复。
- 未 push、未改 DNS、未开公网 80/443。本证据不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
