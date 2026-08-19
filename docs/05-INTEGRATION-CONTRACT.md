# Integration Contract

状态：`BASELINE v0.1`。

## HTTP 基线

- 公开 API 经过网关；平台适配接口仅供内部网络使用。
- 请求接受 `x-correlation-id`；缺失时服务生成 UUID，并在响应头和日志中返回。
- 产生副作用的请求必须接受 `Idempotency-Key`。
- 错误使用稳定机器码，不把平台密钥、患者敏感字段或原始堆栈暴露给客户端。

错误信封：

```json
{
  "error": {
    "code": "PATIENT_SYNC_FAILED",
    "message": "患者同步暂未完成，请稍后重试。",
    "correlationId": "uuid",
    "retryable": true
  }
}
```

## 事件信封

```json
{
  "eventId": "uuid",
  "eventType": "patient.created",
  "eventVersion": 1,
  "occurredAt": "2026-08-13T00:00:00Z",
  "tenantId": "tenant-id",
  "clinicId": "clinic-id",
  "source": "medplum",
  "subject": "Patient/id",
  "correlationId": "uuid",
  "causationId": "uuid-or-null",
  "payload": {}
}
```

事件表中的 `eventId` 全局唯一。消费者在本地保存处理结果，同一事件重复投递不得重复创建业务事实。

## 同步状态

```text
PENDING -> PROCESSING -> SUCCEEDED
                    \-> RETRY_SCHEDULED -> PROCESSING
                    \-> DEAD_LETTER -> MANUAL_REVIEW
```

重试只用于瞬时错误。校验错误、权限错误和无法可靠匹配患者进入人工处理，不做无限重试。

## 当前端点

- `GET /health/live`：进程存活；
- `GET /health/ready`：真实探测 Medplum OAuth/FHIR；未配置或不可达返回 `503`；
- `GET /v1/patients/search`：按姓名、手机号或患者号搜索当前 tenant/clinic，返回脱敏候选；
- `POST /v1/patients`：最小 Patient conditional create；
- `POST /v1/encounters`：验证 Patient scope 后直接创建 `in-progress` Encounter，不要求 Appointment。
- `GET /v1/encounters/:encounterId/workspace`：仅向具备可信临床身份、tenant/clinic 成员范围和 `CLINICIAN` 角色的请求返回当前患者最小安全头、当前 Encounter、当前患者范围内的历史 Encounter 与工作层草稿状态；读取先写入最小化访问审计。

Patient 路由要求 `x-tenant-id`、`x-clinic-id`；两个写入路由还要求 `Idempotency-Key`。这些 scope header 目前只服务本地开发路由，**不是身份认证**；接入真实用户前必须由认证网关从受信任会话派生，不能信任浏览器自报值。

当前端点仍是开发契约，Medplum 运行时验证和认证网关完成前不得公开到生产网络。`GET /v1/encounters/:encounterId/workspace` 不将浏览器传入的 tenant/clinic 作为授权依据：请求范围必须与服务端可信 principal 的 tenant 和 clinic 成员关系一致。
