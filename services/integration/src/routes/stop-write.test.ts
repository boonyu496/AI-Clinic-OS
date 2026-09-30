import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { DefaultAuthorizationService } from "../domain/default-authorization-service.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import { InMemoryStopWriteRepository } from "../adapters/stop-write/in-memory-stop-write-repository.js";
import { InMemoryStopWriteAuditRepository } from "../adapters/stop-write/in-memory-stop-write-audit-repository.js";
import { DefaultAuthoritativeReconciliationVerifier } from "../adapters/stop-write/default-authoritative-reconciliation-verifier.js";
import type { AuthoritativeReconciliationVerifier } from "../ports/stop-write-latch-repository.js";
import { AppError } from "../errors.js";
import { registerStopWriteRoutes } from "./stop-write.js";

describe("Stop-Write Latch and Paper Continuity Routes", () => {
  const tenantId = "ten_default";
  const clinicId = "cli_default";

  function makeDoctor(id = "doc-1", name = "张医生"): AuthenticatedPrincipal {
    return {
      id,
      displayName: name,
      roleAssignments: [{ tenantId, clinicId, role: "DOCTOR", active: true }],
      clinicMemberships: [{ tenantId, clinicId, active: true }],
      clinicalQualifications: [
        { tenantId, clinicId, type: "PHYSICIAN", active: true },
      ],
    };
  }

  function makeNurse(id = "nur-1", name = "李护士"): AuthenticatedPrincipal {
    return {
      id,
      displayName: name,
      roleAssignments: [{ tenantId, clinicId, role: "NURSE", active: true }],
      clinicMemberships: [{ tenantId, clinicId, active: true }],
      clinicalQualifications: [
        { tenantId, clinicId, type: "REGISTERED_NURSE", active: true },
      ],
    };
  }

  function makeAdmin(id = "adm-1", name = "王管理员"): AuthenticatedPrincipal {
    return {
      id,
      displayName: name,
      roleAssignments: [
        { tenantId, clinicId, role: "CLINIC_ADMIN", active: true },
      ],
      clinicMemberships: [{ tenantId, clinicId, active: true }],
      clinicalQualifications: [],
    };
  }

  function makeAiAgent(id = "ai-1"): AuthenticatedPrincipal {
    return {
      id,
      displayName: "AI Agent",
      roleAssignments: [],
      clinicMemberships: [],
      clinicalQualifications: [],
    };
  }

  function buildTestServer(
    principal: AuthenticatedPrincipal | null,
    repo?: InMemoryStopWriteRepository,
    auditRepo?: InMemoryStopWriteAuditRepository,
    authoritativeVerifier?: AuthoritativeReconciliationVerifier,
  ) {
    const app = Fastify();
    const repository = repo ?? new InMemoryStopWriteRepository();
    const audit = auditRepo ?? new InMemoryStopWriteAuditRepository();
    const principalResolver: PrincipalResolver = {
      resolve: async () => principal,
    };
    const authorizationService = new DefaultAuthorizationService();

    app.setErrorHandler(async (error, request, reply) => {
      if (error instanceof AppError) {
        await reply.status(error.statusCode).send({
          error: {
            code: error.code,
            message: error.message,
          },
        });
        return;
      }
      reply.status(500).send({ error: { message: (error as Error).message } });
    });

    registerStopWriteRoutes(app, {
      stopWriteLatchRepository: repository,
      stopWriteAuditRepository: audit,
      principalResolver,
      authorizationService,
      authoritativeVerifier,
    });

    return { app, repository, audit };
  }

  const defaultHeaders = {
    "x-tenant-id": tenantId,
    "x-clinic-id": clinicId,
  };
  const verifiedFixture: AuthoritativeReconciliationVerifier = {
    async verify({ electronicReferenceId }) {
      return {
        matched: true,
        officialReceiptId: `synthetic-readback:${electronicReferenceId}`,
      };
    },
    async verifyResolution({ record }) {
      return {
        verified: true,
        officialReceiptId: `synthetic-correction:${record.id}`,
      };
    },
  };

  it("permits Doctor or ClinicAdmin to latch stop-write; rejects Nurse or AI", async () => {
    // 1. Doctor can latch
    const { app: docApp, audit: docAudit } = buildTestServer(makeDoctor());
    const resDoc = await docApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "核心光纤中断演练" },
    });
    expect(resDoc.statusCode).toBe(200);
    const bodyDoc = resDoc.json();
    expect(bodyDoc.state.mode).toBe("STOP_WRITE");
    expect(docAudit.entries.length).toBe(1);
    expect(docAudit.entries[0]?.action).toBe("STOP_WRITE_LATCHED");

    // 1b. ClinicAdmin can also latch
    const { app: adminApp } = buildTestServer(makeAdmin());
    const resAdmin = await adminApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "管理员触发应急演练" },
    });
    expect(resAdmin.statusCode).toBe(200);

    // 2. Nurse cannot latch (403)
    const { app: nurseApp } = buildTestServer(makeNurse());
    const resNurse = await nurseApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "护士尝试熔断" },
    });
    expect(resNurse.statusCode).toBe(403);

    // 3. AI cannot latch (403)
    const { app: aiApp } = buildTestServer(makeAiAgent());
    const resAi = await aiApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "AI 尝试熔断" },
    });
    expect(resAi.statusCode).toBe(403);

    // 4. Anonymous cannot latch (401)
    const { app: anonApp } = buildTestServer(null);
    const resAnon = await anonApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "匿名尝试熔断" },
    });
    expect(resAnon.statusCode).toBe(401);
  });

  it("handles state transitions: ACTIVE -> STOP_WRITE -> READ_ONLY -> ACTIVE with Doctor Sign-off", async () => {
    const repo = new InMemoryStopWriteRepository();
    const audit = new InMemoryStopWriteAuditRepository();
    const doctor = makeDoctor();
    const { app } = buildTestServer(doctor, repo, audit, verifiedFixture);

    // 1. Initially ACTIVE
    const initialStatus = await app.inject({
      method: "GET",
      url: "/v1/ops/stop-write/status",
      headers: defaultHeaders,
    });
    expect(initialStatus.statusCode).toBe(200);
    expect(initialStatus.json().state.mode).toBe("ACTIVE");

    // 2. Latch to STOP_WRITE
    const latchRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "应急停写演练启动" },
    });
    expect(latchRes.statusCode).toBe(200);
    expect(latchRes.json().state.mode).toBe("STOP_WRITE");

    // 3. Duplicate latch -> 409
    const dupLatch = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "重复锁定" },
    });
    expect(dupLatch.statusCode).toBe(409);

    // 4. Try release directly from STOP_WRITE -> 422 (must transition to READ_ONLY first)
    const earlyRelease = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: { releaseNote: "尝试直接解除" },
    });
    expect(earlyRelease.statusCode).toBe(422);

    // 5. Transition to READ_ONLY
    const toReadOnly = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: { note: "网络恢复，转入只读补录对账" },
    });
    expect(toReadOnly.statusCode).toBe(200);
    expect(toReadOnly.json().state.mode).toBe("READ_ONLY");

    // 6. Record paper slips (Doctor or Nurse can record)
    const recordRx = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-RX",
        paperSerialNo: "PRX-20260929-001",
        electronicReferenceId: "med-req-001",
        patientIdentifier: "SYN-PT-88",
        status: "MATCHED",
      },
    });
    expect(recordRx.statusCode).toBe(201);

    const recordCharge = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-CHARGE",
        paperSerialNo: "PCH-20260929-001",
        electronicReferenceId: "inv-001",
        patientIdentifier: "SYN-PT-88",
        status: "DISCREPANCY_FLAGGED",
        discrepancyNote: "实收80元与系统应收100元存在差额",
      },
    });
    expect(recordCharge.statusCode).toBe(201);

    // 7. Check summary with discrepancy
    const summary1 = await app.inject({
      method: "GET",
      url: "/v1/ops/paper-reconciliation/summary",
      headers: defaultHeaders,
    });
    expect(summary1.statusCode).toBe(200);
    expect(summary1.json().summary.discrepancyCount).toBe(1);
    expect(summary1.json().summary.canReleaseLatch).toBe(false);

    // 8. Doctor attempts sign-off with unresolved discrepancy -> 422
    const failSignOff = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "主诊医生签字" },
    });
    expect(failSignOff.statusCode).toBe(422);

    // 9. Fix discrepancy using the REAL resolve API instead of bypassing via clean repo
    const chargeRecordId = recordCharge.json().record.id;
    const resolveCharge = await app.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${chargeRecordId}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "20元差额已核验为残疾优抚减免并补录ERP凭证",
        correctionReferenceId: "ACC-SINV-CORR-001",
      },
    });
    expect(resolveCharge.statusCode).toBe(200);
    expect(resolveCharge.json().record.status).toBe("RESOLVED");
    expect(resolveCharge.json().record.dispositionAction).toBe(
      "FORMAL_CORRECTION_FILED",
    );
    expect(resolveCharge.json().record.resolutionNote).toBe(
      "20元差额已核验为残疾优抚减免并补录ERP凭证",
    );

    // Verify summary reflects 0 discrepancies and 1 resolved record
    const summaryAfterResolve = await app.inject({
      method: "GET",
      url: "/v1/ops/paper-reconciliation/summary",
      headers: defaultHeaders,
    });
    expect(summaryAfterResolve.statusCode).toBe(200);
    expect(summaryAfterResolve.json().summary.discrepancyCount).toBe(0);
    expect(summaryAfterResolve.json().summary.resolvedCount).toBe(1);
    expect(summaryAfterResolve.json().summary.matchedCount).toBe(1);

    // 10. Doctor signs off on resolved records in the SAME workflow
    const signOffRes = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "主诊医生张医生核验全量纸质单据无误" },
    });
    expect(signOffRes.statusCode).toBe(200);
    const summaryAfterSignOff = signOffRes.json().summary;
    expect(summaryAfterSignOff.signOff).toBeDefined();
    expect(summaryAfterSignOff.signOff.signedDoctorId).toBe("doc-1");
    expect(summaryAfterSignOff.canReleaseLatch).toBe(true);

    // 11. Now release stop-write back to ACTIVE
    const releaseRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: { releaseNote: "演练与对账全部闭环，解除锁定恢复正常写入" },
    });
    expect(releaseRes.statusCode).toBe(200);
    expect(releaseRes.json().state.mode).toBe("ACTIVE");

    // 12. Check final status is ACTIVE
    const finalStatus = await app.inject({
      method: "GET",
      url: "/v1/ops/stop-write/status",
      headers: defaultHeaders,
    });
    expect(finalStatus.statusCode).toBe(200);
    expect(finalStatus.json().state.mode).toBe("ACTIVE");
  });

  it("enforces Nurse cannot sign off reconciliation (Doctor qualification required)", async () => {
    const repo = new InMemoryStopWriteRepository();
    const nurseServer = buildTestServer(makeNurse(), repo);

    // Nurse attempts sign-off -> 403
    const res = await nurseServer.app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "护士尝试会签" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("fails closed (503) when audit persistence fails and rolls back state", async () => {
    const repo = new InMemoryStopWriteRepository();
    const failingAudit = new InMemoryStopWriteAuditRepository();
    failingAudit.shouldFailOnAppend = true;

    const { app } = buildTestServer(makeDoctor(), repo, failingAudit);

    const latchRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "审计故障测试" },
    });
    expect(latchRes.statusCode).toBe(503);
    expect(latchRes.json().error.code).toBe("STOP_WRITE_AUDIT_FAILED");

    // Latch state should have been rolled back to ACTIVE
    const status = await app.inject({
      method: "GET",
      url: "/v1/ops/stop-write/status",
      headers: defaultHeaders,
    });
    expect(status.json().state.mode).toBe("ACTIVE");
  });

  it("rolls back release to READ_ONLY when release audit fails", async () => {
    const repo = new InMemoryStopWriteRepository();
    const audit = new InMemoryStopWriteAuditRepository();
    const doctor = makeDoctor();
    const { app } = buildTestServer(doctor, repo, audit, verifiedFixture);

    // Enter STOP_WRITE and transition to READ_ONLY
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "演练启动" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: { note: "进入只读恢复" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-VISIT",
        paperSerialNo: "PV-AUDIT-001",
        electronicReferenceId: "enc-001",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
      },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "医生会签完毕" },
    });

    // Make audit fail on release
    audit.shouldFailOnAppend = true;

    const releaseRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: { releaseNote: "尝试恢复" },
    });
    expect(releaseRes.statusCode).toBe(503);
    expect(releaseRes.json().error.code).toBe("STOP_WRITE_AUDIT_FAILED");

    // State MUST NOT remain ACTIVE; it must be rolled back to READ_ONLY
    const statusRes = await app.inject({
      method: "GET",
      url: "/v1/ops/stop-write/status",
      headers: defaultHeaders,
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().state.mode).toBe("READ_ONLY");
  });

  it("rejects sign-off on zero records (422 RECONCILIATION_NO_RECORDS)", async () => {
    const repo = new InMemoryStopWriteRepository();
    const doctor = makeDoctor();
    const { app } = buildTestServer(doctor, repo);

    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "演练测试启动" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: { note: "进入只读恢复阶段" },
    });

    const res = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "空记录会签尝试" },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe("RECONCILIATION_NO_RECORDS");
  });

  it("invalidates sign-off when a new discrepancy record is added, blocking release (422)", async () => {
    const repo = new InMemoryStopWriteRepository();
    const doctor = makeDoctor();
    const { app } = buildTestServer(doctor, repo, undefined, verifiedFixture);

    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "演练测试启动" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: { note: "进入只读恢复阶段" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-VISIT",
        paperSerialNo: "PV-VAL-001",
        electronicReferenceId: "enc-001",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
      },
    });

    // Valid sign-off
    const signOffRes = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "医生核对无误会签" },
    });
    expect(signOffRes.statusCode).toBe(200);

    // Record a subsequent discrepancy record
    const postRecordRes = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-RX",
        paperSerialNo: "PRX-POST-001",
        electronicReferenceId: "rx-999",
        patientIdentifier: "SYN-PT-99",
        status: "DISCREPANCY_FLAGGED",
        discrepancyNote: "发现遗漏处方差额",
      },
    });
    expect(postRecordRes.statusCode).toBe(201);

    // Attempting release now MUST fail with 422
    const releaseRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: { releaseNote: "尝试释放" },
    });
    expect(releaseRes.statusCode).toBe(422);

    // Summary should show signOff is cleared or invalid
    const summaryRes = await app.inject({
      method: "GET",
      url: "/v1/ops/paper-reconciliation/summary",
      headers: defaultHeaders,
    });
    expect(summaryRes.json().summary.discrepancyCount).toBe(1);
    expect(summaryRes.json().summary.canReleaseLatch).toBe(false);
  });

  it("rejects duplicate paperSerialNo with 409 DUPLICATE_PAPER_SERIAL_NO", async () => {
    const repo = new InMemoryStopWriteRepository();
    const doctor = makeDoctor();
    const { app } = buildTestServer(doctor, repo);

    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "演练测试启动" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: { note: "进入只读恢复阶段" },
    });

    const res1 = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-VISIT",
        paperSerialNo: "PV-DUP-001",
        electronicReferenceId: "enc-001",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
      },
    });
    expect(res1.statusCode).toBe(201);

    const res2 = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-VISIT",
        paperSerialNo: "PV-DUP-001",
        electronicReferenceId: "enc-002",
        patientIdentifier: "SYN-PT-02",
        status: "MATCHED",
      },
    });
    expect(res2.statusCode).toBe(409);
    expect(res2.json().error.code).toBe("DUPLICATE_PAPER_SERIAL_NO");
  });

  it("rejects unauthorized AI or anonymous actors from resolving discrepancies", async () => {
    const repo = new InMemoryStopWriteRepository();
    const doctor = makeDoctor();
    const { app: docApp } = buildTestServer(doctor, repo);

    // Enter READ_ONLY and record a flagged discrepancy
    await docApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "测试差异处置权限" },
    });
    await docApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: { note: "只读对账" },
    });
    const recordRes = await docApp.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-CHARGE",
        paperSerialNo: "PCH-AUTH-01",
        electronicReferenceId: "inv-999",
        patientIdentifier: "SYN-PT-88",
        status: "DISCREPANCY_FLAGGED",
        discrepancyNote: "待处置差异",
      },
    });
    const recordId = recordRes.json().record.id;

    // AI cannot resolve (403)
    const { app: aiApp } = buildTestServer(makeAiAgent(), repo);
    const aiRes = await aiApp.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${recordId}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "AI尝试处置",
      },
    });
    expect(aiRes.statusCode).toBe(403);

    // Anonymous cannot resolve (401)
    const { app: anonApp } = buildTestServer(null, repo);
    const anonRes = await anonApp.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${recordId}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "匿名尝试处置",
      },
    });
    expect(anonRes.statusCode).toBe(401);
  });

  it("returns 404 when resolving non-existent discrepancy record", async () => {
    const repo = new InMemoryStopWriteRepository();
    const { app } = buildTestServer(makeDoctor(), repo);

    const res = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records/non-existent-rec-id/resolve",
      headers: defaultHeaders,
      payload: {
        dispositionAction: "PAPER_VOIDED",
        resolutionNote: "不存在的记录",
        adjudicationReason: "作废裁决：该纸单记录不存在，确认作废处理",
      },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("RECONCILIATION_RECORD_NOT_FOUND");
  });

  it("enforces authoritative verifier to flag discrepancy when electronic reference does not exist", async () => {
    const repo = new InMemoryStopWriteRepository();
    const doctor = makeDoctor();

    const mockVerifier: AuthoritativeReconciliationVerifier = {
      async verify({ electronicReferenceId }) {
        if (electronicReferenceId === "enc-authoritative-real") {
          return {
            matched: true,
            officialReceiptId: "synthetic-readback:enc-authoritative-real",
          };
        }
        return {
          matched: false,
          discrepancyNote:
            "权威系统未检索到该电子就诊记录 (FHIR Encounter not found)",
        };
      },
    };

    const { app } = buildTestServer(doctor, repo, undefined, mockVerifier);

    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "权威只读校验测试" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: { note: "进入只读" },
    });

    // 1. Claim MATCHED for non-existent record -> authoritative verifier flags it as DISCREPANCY_FLAGGED
    const fakeRecRes = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-VISIT",
        paperSerialNo: "PV-AUTH-TEST-01",
        electronicReferenceId: "enc-does-not-exist",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
      },
    });
    expect(fakeRecRes.statusCode).toBe(201);
    expect(fakeRecRes.json().record.status).toBe("DISCREPANCY_FLAGGED");
    expect(fakeRecRes.json().record.discrepancyNote).toContain(
      "AUTHORITATIVE_MATCH_UNVERIFIED",
    );

    // 2. Claim MATCHED for valid record -> accepted as MATCHED
    const realRecRes = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-VISIT",
        paperSerialNo: "PV-AUTH-TEST-02",
        electronicReferenceId: "enc-authoritative-real",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
      },
    });
    expect(realRecRes.statusCode).toBe(201);
    expect(realRecRes.json().record.status).toBe("MATCHED");
  });

  it("keeps plausible IDs unresolved and blocks resolution without formal readers", async () => {
    const { app } = buildTestServer(
      makeDoctor(),
      undefined,
      undefined,
      new DefaultAuthoritativeReconciliationVerifier(),
    );
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "权威依赖缺失演练" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: {},
    });
    const forged = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-RX",
        paperSerialNo: "PRX-UNVERIFIED-001",
        electronicReferenceId: "MedicationRequest/ordinary-looking-id",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
      },
    });
    expect(forged.statusCode).toBe(201);
    expect(forged.json().record.status).toBe("DISCREPANCY_FLAGGED");
    expect(forged.json().record.officialReceiptId).toBeUndefined();

    const selfResolved = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-RX",
        paperSerialNo: "PRX-UNVERIFIED-002",
        electronicReferenceId: "MedicationRequest/ordinary-looking-id-2",
        patientIdentifier: "SYN-PT-01",
        status: "RESOLVED",
      },
    });
    expect(selfResolved.statusCode).toBe(422);
    expect(selfResolved.json().error.code).toBe("CALLER_CANNOT_RESOLVE");

    const unverifiedCorrection = await app.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${forged.json().record.id}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "仅有自报说明，无正式回执",
        correctionReferenceId: "ACC-SINV-CORR-001",
      },
    });
    expect(unverifiedCorrection.statusCode).toBe(503);
    expect(unverifiedCorrection.json().error.code).toBe(
      "AUTHORITATIVE_RESOLUTION_UNCONFIGURED",
    );
    const signOff = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "尝试签署伪核对" },
    });
    expect(signOff.statusCode).toBe(422);
  });

  it("does not sign off or release a historical local receipt without current formal readback", async () => {
    const repo = new InMemoryStopWriteRepository();
    const actor = { id: "doc-1", name: "张医生", role: "DOCTOR" as const };
    const scope = { tenantId, clinicId };
    await repo.latch(scope, actor, "historical synthetic cycle");
    await repo.transitionToReadOnly(scope, actor);
    await repo.recordPaperReconciliation({
      tenantId,
      clinicId,
      paperDocType: "PAPER-RX",
      paperSerialNo: "PRX-LEGACY-001",
      electronicReferenceId: "enc-1",
      patientIdentifier: "pat-1",
      status: "MATCHED",
      officialReceiptId: "fhir:MedicationRequest/local-draft-1",
      reconciledBy: actor,
      reconciledAt: "2026-09-30T04:00:00Z",
    });
    const { app } = buildTestServer(
      makeDoctor(),
      repo,
      undefined,
      new DefaultAuthoritativeReconciliationVerifier(),
    );
    const signOff = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "历史本地回执尝试会签" },
    });
    expect(signOff.statusCode).toBe(422);
    expect(signOff.json().error.code).toBe("PAPER_AUTHORITY_READBACK_REQUIRED");

    await repo.signOffReconciliation(scope, actor, "历史模拟会签");
    const summary = await app.inject({
      method: "GET",
      url: "/v1/ops/paper-reconciliation/summary",
      headers: defaultHeaders,
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().summary.canReleaseLatch).toBe(false);
    const release = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: { releaseNote: "历史本地回执尝试释放" },
    });
    expect(release.statusCode).toBe(422);
    expect(release.json().error.code).toBe("PAPER_AUTHORITY_READBACK_REQUIRED");
    expect((await repo.getState(scope)).mode).toBe("READ_ONLY");
  });

  it("does not reuse an earlier outage's paper batch for a new release", async () => {
    const { app } = buildTestServer(
      makeDoctor(),
      undefined,
      undefined,
      verifiedFixture,
    );
    const post = (url: string, payload: object) =>
      app.inject({ method: "POST", url, headers: defaultHeaders, payload });
    await post("/v1/ops/stop-write/latch", { reason: "第一轮停写" });
    await post("/v1/ops/stop-write/transition-to-read-only", {});
    const record = await post("/v1/ops/paper-reconciliation/records", {
      paperDocType: "PAPER-VISIT",
      paperSerialNo: "PV-CYCLE-001",
      electronicReferenceId: "enc-001",
      patientIdentifier: "SYN-PT-01",
      status: "MATCHED",
    });
    expect(record.statusCode).toBe(201);
    expect(
      (
        await post("/v1/ops/paper-reconciliation/sign-off", {
          signOffNote: "第一轮会签",
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await post("/v1/ops/stop-write/release", {
          releaseNote: "第一轮解除",
        })
      ).statusCode,
    ).toBe(200);

    await post("/v1/ops/stop-write/latch", { reason: "第二轮停写" });
    await post("/v1/ops/stop-write/transition-to-read-only", {});
    const secondSignOff = await post("/v1/ops/paper-reconciliation/sign-off", {
      signOffNote: "试图复用上轮单据",
    });
    expect(secondSignOff.statusCode).toBe(422);
    expect(secondSignOff.json().error.code).toBe("RECONCILIATION_NO_RECORDS");
  });

  it("rolls back transition, record, resolution and sign-off when required audit fails", async () => {
    const repo = new InMemoryStopWriteRepository();
    const audit = new InMemoryStopWriteAuditRepository();
    const { app } = buildTestServer(makeDoctor(), repo, audit, verifiedFixture);
    const post = (url: string, payload: object) =>
      app.inject({ method: "POST", url, headers: defaultHeaders, payload });
    await post("/v1/ops/stop-write/latch", { reason: "审计事务故障演练" });

    audit.shouldFailOnAppend = true;
    const failedTransition = await post(
      "/v1/ops/stop-write/transition-to-read-only",
      {},
    );
    expect(failedTransition.statusCode).toBe(503);
    expect((await repo.getState({ tenantId, clinicId })).mode).toBe(
      "STOP_WRITE",
    );

    audit.shouldFailOnAppend = false;
    await post("/v1/ops/stop-write/transition-to-read-only", {});
    audit.shouldFailOnAppend = true;
    const failedRecord = await post("/v1/ops/paper-reconciliation/records", {
      paperDocType: "PAPER-VISIT",
      paperSerialNo: "PV-ATOMIC-001",
      electronicReferenceId: "enc-atomic-001",
      patientIdentifier: "SYN-PT-01",
      status: "MATCHED",
    });
    expect(failedRecord.statusCode).toBe(503);
    expect(
      await repo.listPaperReconciliationRecords({ tenantId, clinicId }),
    ).toHaveLength(0);

    audit.shouldFailOnAppend = false;
    const matched = await post("/v1/ops/paper-reconciliation/records", {
      paperDocType: "PAPER-VISIT",
      paperSerialNo: "PV-ATOMIC-001",
      electronicReferenceId: "enc-atomic-001",
      patientIdentifier: "SYN-PT-01",
      status: "MATCHED",
    });
    expect(matched.statusCode).toBe(201);
    const discrepancy = await post("/v1/ops/paper-reconciliation/records", {
      paperDocType: "PAPER-CHARGE",
      paperSerialNo: "PCH-ATOMIC-001",
      electronicReferenceId: "inv-atomic-001",
      patientIdentifier: "SYN-PT-01",
      status: "DISCREPANCY_FLAGGED",
    });
    expect(discrepancy.statusCode).toBe(201);

    audit.shouldFailOnAppend = true;
    const failedResolution = await post(
      `/v1/ops/paper-reconciliation/records/${discrepancy.json().record.id}/resolve`,
      {
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "正式回执已模拟读回",
        correctionReferenceId: "ACC-SINV-CORR-001",
      },
    );
    expect(failedResolution.statusCode).toBe(503);
    expect(
      (await repo.listPaperReconciliationRecords({ tenantId, clinicId })).find(
        (record) => record.id === discrepancy.json().record.id,
      )?.status,
    ).toBe("DISCREPANCY_FLAGGED");

    audit.shouldFailOnAppend = false;
    expect(
      (
        await post(
          `/v1/ops/paper-reconciliation/records/${discrepancy.json().record.id}/resolve`,
          {
            dispositionAction: "FORMAL_CORRECTION_FILED",
            resolutionNote: "正式回执已模拟读回",
            correctionReferenceId: "ACC-SINV-CORR-001",
          },
        )
      ).statusCode,
    ).toBe(200);
    audit.shouldFailOnAppend = true;
    const failedSignOff = await post("/v1/ops/paper-reconciliation/sign-off", {
      signOffNote: "尝试在审计故障下会签",
    });
    expect(failedSignOff.statusCode).toBe(503);
    expect(
      (await repo.getReconciliationSummary({ tenantId, clinicId })).signOff,
    ).toBeNull();
  });

  it("denies a nurse from declaring a paper prescription corrected", async () => {
    const repo = new InMemoryStopWriteRepository();
    const doctorApp = buildTestServer(
      makeDoctor(),
      repo,
      undefined,
      verifiedFixture,
    ).app;
    await doctorApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "处方资质校验" },
    });
    await doctorApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: {},
    });
    const record = await doctorApp.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-RX",
        paperSerialNo: "PRX-NURSE-001",
        electronicReferenceId: "rx-missing-001",
        patientIdentifier: "SYN-PT-01",
        status: "DISCREPANCY_FLAGGED",
      },
    });
    expect(record.statusCode).toBe(201);
    const nurseApp = buildTestServer(
      makeNurse(),
      repo,
      undefined,
      verifiedFixture,
    ).app;
    const denied = await nurseApp.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${record.json().record.id}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "尝试代医生处置",
        correctionReferenceId: "MED-REQ-CORR-001",
      },
    });
    expect(denied.statusCode).toBe(403);
    expect(
      (await repo.listPaperReconciliationRecords({ tenantId, clinicId }))[0]
        ?.status,
    ).toBe("DISCREPANCY_FLAGGED");
  });

  it("denies ordinary paper writers from voiding charge records", async () => {
    const repo = new InMemoryStopWriteRepository();
    const doctorApp = buildTestServer(
      makeDoctor(),
      repo,
      undefined,
      verifiedFixture,
    ).app;
    await doctorApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "收费纸单权限演练" },
    });
    await doctorApp.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: {},
    });
    const created = await doctorApp.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-CHARGE",
        paperSerialNo: "PCHG-NURSE-001",
        electronicReferenceId: "charge-1",
        patientIdentifier: "SYN-PT-01",
        status: "DISCREPANCY_FLAGGED",
      },
    });
    expect(created.statusCode).toBe(201);
    const nurseApp = buildTestServer(
      makeNurse(),
      repo,
      undefined,
      verifiedFixture,
    ).app;
    const denied = await nurseApp.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${created.json().record.id}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "PAPER_VOIDED",
        resolutionNote: "纸单作废申请",
        adjudicationReason: "纸单原稿已经收回并由双人核对作废",
      },
    });
    expect(denied.statusCode).toBe(403);
    expect(
      (await repo.listPaperReconciliationRecords({ tenantId, clinicId }))[0]
        ?.status,
    ).toBe("DISCREPANCY_FLAGGED");
  });

  it("keeps the cycle stopped when matching local charge details lack formal source readback", async () => {
    const repo = new InMemoryStopWriteRepository();
    const mockBilling = {
      getCharge: async (_ctx: unknown, chargeId: string) => {
        if (chargeId === "chg-e2e-1") {
          return {
            id: "chg-e2e-1",
            patientId: "SYN-PT-01",
            status: "POSTED",
            postedChargeTotalMinor: 8500,
            currency: "CNY",
            providerReference: "ACC-SINV-2026-0001",
            lines: [
              {
                serviceItemId: "SRV-CONSULT",
                lineAmountMinor: 8500,
              },
            ],
          };
        }
        return null;
      },
    } as unknown as BillingProvider;
    const structuredVerifier = new DefaultAuthoritativeReconciliationVerifier({
      billingProvider: mockBilling,
    });

    const { app } = buildTestServer(
      makeDoctor(),
      repo,
      undefined,
      structuredVerifier,
    );

    // 1. 切入停写并转入只读模式
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: { reason: "演练：结构化纸单比对闭环" },
    });
    await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: {},
    });

    // 2. 录入金额不符的纸单 -> 标记差异
    const mismatched = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-CHARGE",
        paperSerialNo: "PCHG-DIFF-01",
        electronicReferenceId: "chg-e2e-1",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
        businessDetails: {
          items: [{ itemId: "SRV-CONSULT", quantity: 1, amountCents: 9900 }],
          totalAmountCents: 9900,
          settledAmountCents: 9900,
        },
      },
    });
    expect(mismatched.statusCode).toBe(201);
    expect(mismatched.json().record.status).toBe("DISCREPANCY_FLAGGED");
    expect(mismatched.json().record.discrepancyNote).toContain(
      "CHARGE_AMOUNT_MISMATCH",
    );

    // 3. 本地金额吻合，但正式来源回读未装配 -> 仍保持差异
    const matched = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-CHARGE",
        paperSerialNo: "PCHG-OK-01",
        electronicReferenceId: "chg-e2e-1",
        patientIdentifier: "SYN-PT-01",
        status: "MATCHED",
        businessDetails: {
          items: [{ itemId: "SRV-CONSULT", quantity: 1, amountCents: 8500 }],
          totalAmountCents: 8500,
          settledAmountCents: 8500,
        },
      },
    });
    expect(matched.statusCode).toBe(201);
    expect(matched.json().record.status).toBe("DISCREPANCY_FLAGGED");
    expect(matched.json().record.discrepancyNote).toContain(
      "FORMAL_SOURCE_READBACK_UNCONFIGURED",
    );
    expect(matched.json().record.officialReceiptId).toBeUndefined();

    // 4. 没有独立受控作废凭证时，文字理由不能自行关闭差异
    const resolved = await app.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${mismatched.json().record.id}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "PAPER_VOIDED",
        resolutionNote: "手写金额笔误现场作废，以第二张单据为准",
        adjudicationReason: "手写金额笔误现场作废，以第二张单据为准",
      },
    });
    expect(resolved.statusCode).toBe(422);
    expect(
      (await repo.listPaperReconciliationRecords({ tenantId, clinicId })).every(
        (record) => record.status === "DISCREPANCY_FLAGGED",
      ),
    ).toBe(true);

    // 5. 医生会签和解除停写均不得越过开放差异
    const signOff = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: { signOffNote: "全部纸单逐单比对无误，同意恢复系统" },
    });
    expect(signOff.statusCode).toBe(422);

    // 6. 解除停写仍被阻断
    const release = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: { releaseNote: "演练结束，正式放行恢复" },
    });
    expect(release.statusCode).toBe(422);
    expect((await repo.getState({ tenantId, clinicId }))?.mode).toBe(
      "READ_ONLY",
    );
  });
});
