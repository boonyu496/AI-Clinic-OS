/**
 * ACI-0114 合成 Medplum 联调场景（VR-0114-R4 所有者验收前置 2/2）。
 *
 * 目的：在受控 FHIR stub（ACI-0114-medplum-fhir-stub.mjs）+ 真实 PostgreSQL
 * 审计库之上，用真实 MedplumClinicalGateway / 路由编排执行端到端验证：
 *   S1 token/Patient/Encounter 读取与条件创建链路；
 *   S2 Observation/AllergyIntolerance 条件创建 + tag 搜索读回（DOCTOR/NURSE 双角色）；
 *   S3 timeout-after-success 后同幂等键重放 + OUTCOME_UNKNOWN 审计对账；
 *   S4 跨诊所拒绝与多角色归因。
 *
 * 仅合成数据；凭据经环境变量注入，不写入仓库。运行前提：
 *   - 受控 stub 已启动并导出 ACI0114_MEDPLUM_BASE_URL 指向它；
 *   - 目标库已由 db:migrate 全量应用迁移（owner 执行）；
 *   - 连接串使用 clinic_integration_app 运行角色（最小权限验证的一部分）。
 */
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { buildApp } from "../../../services/integration/src/app.js";
import { createMedplumClinicalGateway } from "../../../services/integration/src/adapters/medplum/medplum-clinical-gateway.js";
import { PostgresClinicalRecordAuditRepository } from "../../../services/integration/src/database/clinical-record-audit-repository.js";
import { PostgresSqlDatabase } from "../../../services/integration/src/database/encounter-note-repository.js";

const requireFromIntegration = createRequire(
  new URL("../../../services/integration/package.json", import.meta.url),
);
const { Pool } = requireFromIntegration("pg");

function requiredEnv(name) {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(`缺少环境变量 ${name}`);
  }
  return value;
}

const DATABASE_URL = requiredEnv("ACI0114_DATABASE_URL");
const MEDPLUM_BASE_URL = requiredEnv("ACI0114_MEDPLUM_BASE_URL");
const MEDPLUM_CLIENT_ID = requiredEnv("ACI0114_MEDPLUM_CLIENT_ID");
const MEDPLUM_CLIENT_SECRET = requiredEnv("ACI0114_MEDPLUM_CLIENT_SECRET");
// 与 routes/clinical-records.test.ts 同性质的合成托管密钥（非生产凭据）。
const AUDIT_OPERATION_KEY =
  "aci0114-synthetic-audit-operation-key-0123456789abcdef";

const TENANT_A = "synthetic-tenant-a";
const CLINIC_A = "synthetic-clinic-a";
const TENANT_B = "synthetic-tenant-b";
const CLINIC_B = "synthetic-clinic-b";
const SCOPE_A_HEADERS = {
  "x-tenant-id": TENANT_A,
  "x-clinic-id": CLINIC_A,
};
const SCOPE_B_HEADERS = {
  "x-tenant-id": TENANT_B,
  "x-clinic-id": CLINIC_B,
};

function syntheticPrincipal(id, role, tenantId, clinicId) {
  const scope = { tenantId, clinicId };
  return {
    id,
    authenticationIssuer: "synthetic-integration-test",
    authenticationSessionId: `synthetic:${id}`,
    authenticationExpiresAt: new Date(Date.now() + 3600_000),
    roleAssignments: [{ role, ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  };
}

let passedChecks = 0;
function check(label, condition, detail) {
  if (!condition) {
    console.error(`FAIL ${label}${detail ? ` :: ${detail}` : ""}`);
    process.exitCode = 1;
    throw new Error(`断言失败：${label}`);
  }
  passedChecks += 1;
  console.log(`PASS ${label}`);
}

async function stubState(baseUrl) {
  const response = await fetch(new URL("/__state", baseUrl));
  return response.json();
}

async function stubControl(baseUrl, body) {
  await fetch(new URL("/__control", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

function auditOperationId(action, tenantId, clinicId, patientId, uniquePart) {
  return createHmac("sha256", AUDIT_OPERATION_KEY)
    .update([action, tenantId, clinicId, patientId, uniquePart].join(":"))
    .digest("hex");
}

/* __SCENARIOS__ */

async function main() {
  const pool = new Pool({ connectionString: DATABASE_URL });
  const database = new PostgresSqlDatabase(pool);
  const auditRepository = new PostgresClinicalRecordAuditRepository(database);
  const gateway = createMedplumClinicalGateway({
    baseUrl: MEDPLUM_BASE_URL,
    clientId: MEDPLUM_CLIENT_ID,
    clientSecret: MEDPLUM_CLIENT_SECRET,
    patientNumberSystem:
      "https://ai-clinic.local/fhir/identifier/patient-number",
  });

  function scenarioApp(principal) {
    return buildApp({
      clinicalGateway: gateway,
      principalResolver: { resolve: async () => principal },
      clinicalRecordAuditRepository: auditRepository,
      clinicalAuditOperationKey: AUDIT_OPERATION_KEY,
    });
  }

  const doctorA = scenarioApp(
    syntheticPrincipal("synthetic-doctor-a", "DOCTOR", TENANT_A, CLINIC_A),
  );
  const nurseA = scenarioApp(
    syntheticPrincipal("synthetic-nurse-a", "NURSE", TENANT_A, CLINIC_A),
  );
  const doctorB = scenarioApp(
    syntheticPrincipal("synthetic-doctor-b", "DOCTOR", TENANT_B, CLINIC_B),
  );

  try {
    console.log(`\n===== S1 平台握手：token/Patient/Encounter 链路 =====`);
    let response = await doctorA.inject({
      method: "POST",
      url: "/v1/patients",
      headers: {
        ...SCOPE_A_HEADERS,
        "idempotency-key": "syn-key-patient-0001",
      },
      payload: {
        name: "Synthetic test only - 患者甲",
        phone: "13800001111",
        patientNumber: "SYN-0114-001",
      },
    });
    check(
      "S1 患者建档成功",
      response.statusCode === 200 &&
        Boolean(response.json()?.data?.patient?.id),
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );
    const patientId = response.json().data.patient.id;

    response = await doctorA.inject({
      method: "POST",
      url: "/v1/encounters",
      headers: {
        ...SCOPE_A_HEADERS,
        "idempotency-key": "syn-key-encounter-0001",
      },
      payload: { patientId },
    });
    check(
      "S1 Quick Visit 接诊成功（in-progress）",
      response.statusCode === 200 &&
        response.json()?.data?.encounter?.status === "in-progress",
      `status=${response.statusCode}`,
    );
    const encounterId = response.json().data.encounter.id;

    let state = await stubState(MEDPLUM_BASE_URL);
    check(
      "S1 stub 已收到客户端凭据 token（stats.tokenIssued>=1）",
      state.stats.tokenIssued >= 1,
      JSON.stringify(state.stats),
    );
    check(
      "S1 stub 存量 Patient=1 Encounter=1（条件创建各一次）",
      state.counts.Patient === 1 && state.counts.Encounter === 1,
      JSON.stringify(state.counts),
    );

    console.log(
      `\n===== S2 Observation/AllergyIntolerance 条件创建 + tag 搜索 =====`,
    );
    response = await doctorA.inject({
      method: "POST",
      url: "/v1/vital-signs",
      headers: {
        ...SCOPE_A_HEADERS,
        "idempotency-key": "syn-key-vital-000001",
      },
      payload: {
        patientId,
        encounterId,
        code: "heart-rate",
        value: 72,
        unit: "bpm",
        observedAt: "2026-08-26T01:00:00.000Z",
      },
    });
    check(
      "S2 生命体征写入成功（Observation 条件创建）",
      response.statusCode === 200 &&
        Boolean(response.json()?.data?.vitalSign?.id),
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );
    state = await stubState(MEDPLUM_BASE_URL);
    check(
      "S2 stub Observation=1",
      state.counts.Observation === 1,
      JSON.stringify(state.counts),
    );

    response = await nurseA.inject({
      method: "POST",
      url: "/v1/allergies",
      headers: {
        ...SCOPE_A_HEADERS,
        "idempotency-key": "syn-key-allergy-0001",
      },
      payload: {
        patientId,
        substance: "Synthetic test only - 青霉素",
        criticality: "high",
        reaction: "皮疹（合成）",
      },
    });
    check(
      "S2 NURSE 过敏史写入成功（ALLERGY_CREATE 允许 DOCTOR/NURSE）",
      response.statusCode === 200 &&
        Boolean(response.json()?.data?.allergy?.id),
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );

    response = await doctorA.inject({
      method: "GET",
      url: `/v1/patients/${patientId}/allergies`,
      headers: { ...SCOPE_A_HEADERS },
    });
    const allergies = response.json()?.data?.allergies;
    check(
      "S2 过敏史列表读回（scope tag 搜索）含已写入致敏原",
      response.statusCode === 200 &&
        Array.isArray(allergies) &&
        allergies.some((entry) => entry.substance.includes("青霉素")),
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );
    console.log(
      `\n===== S3 timeout-after-success：同幂等键重放 + OUTCOME_UNKNOWN 审计对账 =====`,
    );
    const replayKey = "syn-key-allergy-0002";
    const replayPayload = {
      patientId,
      substance: "Synthetic test only - 磺胺",
      criticality: "high",
      reaction: "荨麻疹（合成）",
    };
    // 幂等 tag code 与网关 requestCode 算法一致（sha256），用于精确武装故障。
    const idempotencyTagCode = createHash("sha256")
      .update(`allergy-create:${TENANT_A}:${CLINIC_A}:${replayKey}`)
      .digest("hex");
    await stubControl(MEDPLUM_BASE_URL, {
      arm: "timeout-after-success",
      resourceType: "AllergyIntolerance",
      matchTagCode: idempotencyTagCode,
    });

    response = await doctorA.inject({
      method: "POST",
      url: "/v1/allergies",
      headers: { ...SCOPE_A_HEADERS, "idempotency-key": replayKey },
      payload: replayPayload,
    });
    check(
      "S3 首次写入在平台已落盘但响应丢失 -> 502 OUTCOME_UNKNOWN",
      response.statusCode === 502 &&
        response.json()?.error?.code === "CLINICAL_PLATFORM_OUTCOME_UNKNOWN",
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );
    await stubControl(MEDPLUM_BASE_URL, {});

    state = await stubState(MEDPLUM_BASE_URL);
    check(
      "S3 平台实际已写入该过敏史（AllergyIntolerance=2，不得假设未写入）",
      state.counts.AllergyIntolerance === 2,
      JSON.stringify(state.counts),
    );

    const operationIdA2 = auditOperationId(
      "ALLERGY_CREATE",
      TENANT_A,
      CLINIC_A,
      patientId,
      replayKey,
    );
    let auditRows = (
      await pool.query(
        `SELECT event_type, failure_code, correlation_id, resource_id
           FROM clinical_record_audit_event WHERE operation_id = $1
          ORDER BY created_at ASC, id ASC`,
        [operationIdA2],
      )
    ).rows;
    check(
      "S3 审计对账（首次调用）：ATTEMPTED + OUTCOME_UNKNOWN 各一条",
      auditRows.length === 2 &&
        auditRows[0].event_type === "ALLERGY_CREATE:ATTEMPTED" &&
        auditRows[1].event_type === "ALLERGY_CREATE:OUTCOME_UNKNOWN" &&
        auditRows[1].failure_code === "CLINICAL_PLATFORM_OUTCOME_UNKNOWN",
      JSON.stringify(auditRows),
    );
    // 同一 Idempotency-Key 安全重放：条件创建命中 If-None-Exist，不重复写入。
    response = await doctorA.inject({
      method: "POST",
      url: "/v1/allergies",
      headers: { ...SCOPE_A_HEADERS, "idempotency-key": replayKey },
      payload: replayPayload,
    });
    check(
      "S3 同幂等键重放成功且返回既有资源",
      response.statusCode === 200 &&
        Boolean(response.json()?.data?.allergy?.id),
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );
    const replayedAllergyId = response.json().data.allergy.id;

    state = await stubState(MEDPLUM_BASE_URL);
    check(
      "S3 重放未产生重复写入（AllergyIntolerance 仍为 2）",
      state.counts.AllergyIntolerance === 2,
      JSON.stringify(state.counts),
    );

    auditRows = (
      await pool.query(
        `SELECT event_type, failure_code, correlation_id, resource_id
           FROM clinical_record_audit_event WHERE operation_id = $1
          ORDER BY created_at ASC, id ASC`,
        [operationIdA2],
      )
    ).rows;
    const outcomeCounts = {};
    for (const row of auditRows) {
      outcomeCounts[row.event_type] = (outcomeCounts[row.event_type] ?? 0) + 1;
    }
    const attemptCorrelations = new Set(
      auditRows
        .filter((row) => row.event_type === "ALLERGY_CREATE:ATTEMPTED")
        .map((row) => row.correlation_id),
    );
    check(
      "S3 审计对账（重放后）：两次调用各留 ATTEMPTED（不同 correlationId），OUTCOME_UNKNOWN×1 + SUCCEEDED×1 终态去重",
      outcomeCounts["ALLERGY_CREATE:ATTEMPTED"] === 2 &&
        attemptCorrelations.size === 2 &&
        outcomeCounts["ALLERGY_CREATE:OUTCOME_UNKNOWN"] === 1 &&
        outcomeCounts["ALLERGY_CREATE:SUCCEEDED"] === 1 &&
        auditRows[auditRows.length - 1].resource_id === replayedAllergyId,
      JSON.stringify({ auditRows, outcomeCounts }),
    );
    console.log(`\n===== S4 跨诊所拒绝与多角色归因 =====`);

    response = await doctorB.inject({
      method: "GET",
      url: `/v1/patients/${patientId}/allergies`,
      headers: { ...SCOPE_B_HEADERS },
    });
    check(
      "S4 跨诊所读取被服务端范围核验拒绝（404，不泄露存在性）",
      response.statusCode === 404 &&
        response.json()?.error?.code === "PATIENT_NOT_FOUND",
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );

    response = await doctorB.inject({
      method: "POST",
      url: "/v1/allergies",
      headers: {
        ...SCOPE_B_HEADERS,
        "idempotency-key": "syn-key-crossclinic-01",
      },
      payload: { patientId, substance: "Synthetic test only - 跨诊所尝试" },
    });
    check(
      "S4 跨诊所写入被服务端范围核验拒绝（404）",
      response.statusCode === 404 &&
        response.json()?.error?.code === "PATIENT_NOT_FOUND",
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );

    response = await doctorB.inject({
      method: "GET",
      url: `/v1/patients/${patientId}/allergies`,
      // 头部声明诊所与主体成员资格不一致：必须在授权层拒绝。
      headers: { ...SCOPE_A_HEADERS },
    });
    check(
      "S4 伪造 scope 头与成员资格不一致 -> 403 授权拒绝",
      response.statusCode === 403 &&
        response.json()?.error?.code === "CLINICAL_ACCESS_FORBIDDEN",
      `status=${response.statusCode} body=${response.body.slice(0, 300)}`,
    );

    state = await stubState(MEDPLUM_BASE_URL);
    check(
      "S4 被拒调用不产生任何新 FHIR 写入（stub 写入计数不变）",
      state.counts.AllergyIntolerance === 2 && state.counts.Observation === 1,
      JSON.stringify(state.counts),
    );

    const attribution = (
      await pool.query(
        `SELECT DISTINCT actor_id, actor_role
           FROM clinical_record_audit_event
          WHERE tenant_id = $1 AND clinic_id = $2 AND patient_id = $3
          ORDER BY actor_id, actor_role`,
        [TENANT_A, CLINIC_A, patientId],
      )
    ).rows;
    check(
      "S4 多角色归因：doctor-a 记 DOCTOR、nurse-a 记 NURSE（角色来自服务端授权决策）",
      attribution.some(
        (row) =>
          row.actor_id === "synthetic-doctor-a" && row.actor_role === "DOCTOR",
      ) &&
        attribution.some(
          (row) =>
            row.actor_id === "synthetic-nurse-a" && row.actor_role === "NURSE",
        ),
      JSON.stringify(attribution),
    );

    console.log(
      `\n===== 汇总：全部 ${passedChecks} 项断言通过；证据等级 INTEGRATION-VERIFIED（合成 Medplum 联调，受控 stub） =====`,
    );
  } finally {
    await doctorA.close();
    await nurseA.close();
    await doctorB.close();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(`联调异常终止：${String(error)}`);
  process.exitCode = 1;
});
