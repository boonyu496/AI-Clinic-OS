import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { DefaultAuthorizationService } from "./domain/default-authorization-service.js";
import type { AuthenticatedPrincipal } from "./domain/authorization.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";
import { InMemoryStopWriteRepository } from "./adapters/stop-write/in-memory-stop-write-repository.js";
import { InMemoryStopWriteAuditRepository } from "./adapters/stop-write/in-memory-stop-write-audit-repository.js";

describe("RB-STOP-WRITE Emergency Stop-Write and Paper Continuity Rehearsal Drill", () => {
  const tenantId = "ten_default";
  const clinicId = "cli_default";

  const doctorPrincipal: AuthenticatedPrincipal = {
    id: "doc-101",
    displayName: "王主治医生",
    roleAssignments: [{ tenantId, clinicId, role: "DOCTOR", active: true }],
    clinicMemberships: [{ tenantId, clinicId, active: true }],
    clinicalQualifications: [
      { tenantId, clinicId, type: "PHYSICIAN", active: true },
    ],
  };

  const nursePrincipal: AuthenticatedPrincipal = {
    id: "nur-202",
    displayName: "赵责任护士",
    roleAssignments: [{ tenantId, clinicId, role: "NURSE", active: true }],
    clinicMemberships: [{ tenantId, clinicId, active: true }],
    clinicalQualifications: [
      { tenantId, clinicId, type: "REGISTERED_NURSE", active: true },
    ],
  };

  let currentPrincipal = doctorPrincipal;

  const principalResolver: PrincipalResolver = {
    resolve: async () => currentPrincipal,
  };

  const defaultHeaders = {
    "x-tenant-id": tenantId,
    "x-clinic-id": clinicId,
  };

  it("executes the complete stop-write, 423 fail-closed block, paper reconciliation, and release drill", async () => {
    const stopWriteLatchRepository = new InMemoryStopWriteRepository();
    const stopWriteAuditRepository = new InMemoryStopWriteAuditRepository();
    const authorizationService = new DefaultAuthorizationService();

    const app = buildApp({
      stopWriteLatchRepository,
      stopWriteAuditRepository,
      principalResolver,
      authorizationService,
      authoritativeReconciliationVerifier: {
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
      },
    });

    currentPrincipal = doctorPrincipal;

    // -------------------------------------------------------------
    // Phase 1: Normal ACTIVE Operation
    // -------------------------------------------------------------
    const initialStatus = await app.inject({
      method: "GET",
      url: "/v1/ops/stop-write/status",
      headers: defaultHeaders,
    });
    expect(initialStatus.statusCode).toBe(200);
    expect(initialStatus.json().state.mode).toBe("ACTIVE");

    // -------------------------------------------------------------
    // Phase 2: Emergency / Drill Trigger (RB-STOP-WRITE Latched)
    // -------------------------------------------------------------
    const latchRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/latch",
      headers: defaultHeaders,
      payload: {
        reason: "演练：突发网络中断与光纤切断，启动纸质连续性应急预案",
      },
    });
    expect(latchRes.statusCode).toBe(200);
    expect(latchRes.json().state.mode).toBe("STOP_WRITE");

    // Verify audit record written
    expect(stopWriteAuditRepository.entries.length).toBe(1);
    expect(stopWriteAuditRepository.entries[0]?.action).toBe(
      "STOP_WRITE_LATCHED",
    );

    // -------------------------------------------------------------
    // Phase 3: Fail-Closed Write Interception (HTTP 423)
    // -------------------------------------------------------------
    // Attempting business write (e.g. encounters, notes, billing, dispensing)
    // must be strictly rejected with HTTP 423 RB_STOP_WRITE_LATCHED
    const blockedWriteRes = await app.inject({
      method: "POST",
      url: "/v1/clinical-notes",
      headers: {
        ...defaultHeaders,
        "idempotency-key": "test-key-001",
      },
      payload: {
        encounterId: "enc-001",
        patientId: "pt-001",
        subjective: "患者突发腹痛",
      },
    });
    expect(blockedWriteRes.statusCode).toBe(423);
    const blockedJson = blockedWriteRes.json();
    expect(blockedJson.error.code).toBe("RB_STOP_WRITE_LATCHED");
    expect(blockedJson.error.message).toContain("docs/18-PAPER-CONTINUITY.md");

    // Read-only query endpoints remain available
    const statusQuery = await app.inject({
      method: "GET",
      url: "/v1/ops/stop-write/status",
      headers: defaultHeaders,
    });
    expect(statusQuery.statusCode).toBe(200);
    expect(statusQuery.json().state.mode).toBe("STOP_WRITE");

    // -------------------------------------------------------------
    // Phase 4: Recovery into READ_ONLY Catch-up Mode
    // -------------------------------------------------------------
    const toReadOnlyRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/transition-to-read-only",
      headers: defaultHeaders,
      payload: {
        note: "主干网络已切换至应急热点，进入只读补录对账阶段",
      },
    });
    expect(toReadOnlyRes.statusCode).toBe(200);
    expect(toReadOnlyRes.json().state.mode).toBe("READ_ONLY");

    // Normal business writes are STILL blocked with HTTP 423 RB_READ_ONLY_RECONCILING
    const stillBlockedWrite = await app.inject({
      method: "POST",
      url: "/v1/clinical-notes",
      headers: {
        ...defaultHeaders,
        "idempotency-key": "test-key-002",
      },
      payload: {
        encounterId: "enc-002",
      },
    });
    expect(stillBlockedWrite.statusCode).toBe(423);
    expect(stillBlockedWrite.json().error.code).toBe(
      "RB_READ_ONLY_RECONCILING",
    );

    // -------------------------------------------------------------
    // Phase 5: Paper Continuity Records Backlog Catch-up
    // -------------------------------------------------------------
    // Nurse赵 records the 5 types of paper slips generated during the outage
    currentPrincipal = nursePrincipal;

    // 1. PAPER-VISIT
    const paperVisit = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-VISIT",
        paperSerialNo: "PVISIT-20260929-001",
        electronicReferenceId: "enc-synth-001",
        patientIdentifier: "SYNTH-PAT-001",
        status: "MATCHED",
      },
    });
    expect(paperVisit.statusCode).toBe(201);

    // 2. PAPER-RX
    const paperRx = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-RX",
        paperSerialNo: "PRX-20260929-001",
        electronicReferenceId: "rx-synth-001",
        patientIdentifier: "SYNTH-PAT-001",
        status: "MATCHED",
      },
    });
    expect(paperRx.statusCode).toBe(201);

    // 3. PAPER-DISPENSE
    const paperDispense = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-DISPENSE",
        paperSerialNo: "PDISP-20260929-001",
        electronicReferenceId: "disp-synth-001",
        patientIdentifier: "SYNTH-PAT-001",
        status: "MATCHED",
      },
    });
    expect(paperDispense.statusCode).toBe(201);

    // 4. PAPER-CHARGE (First recorded with a discrepancy)
    const paperChargeDiscrepancy = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-CHARGE",
        paperSerialNo: "PCHG-20260929-001",
        electronicReferenceId: "inv-synth-001",
        patientIdentifier: "SYNTH-PAT-001",
        status: "DISCREPANCY_FLAGGED",
        discrepancyNote: "纸质手工票据实收现金50元，对应ERP计费草稿项为60元",
      },
    });
    expect(paperChargeDiscrepancy.statusCode).toBe(201);

    // -------------------------------------------------------------
    // Phase 6: Red-Line Check (RB-NO-SILENT-OVERWRITE)
    // -------------------------------------------------------------
    currentPrincipal = doctorPrincipal;

    // Doctor attempts sign-off with unresolved discrepancy -> REJECTED (422)
    const blockedSignOff = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: {
        signOffNote: "主治医生尝试在存在差额时强行签字",
      },
    });
    expect(blockedSignOff.statusCode).toBe(422);
    expect(blockedSignOff.json().error.code).toBe("UNRESOLVED_DISCREPANCIES");

    // Attempting release while discrepancies exist -> REJECTED (422)
    const blockedRelease = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: {
        releaseNote: "尝试强行解除",
      },
    });
    expect(blockedRelease.statusCode).toBe(422);

    // A second self-reported RESOLVED slip cannot erase the original discrepancy.
    const selfReportedResolution = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-CHARGE",
        paperSerialNo: "PCHG-20260929-001-RESOLVED",
        electronicReferenceId: "inv-synth-001",
        patientIdentifier: "SYNTH-PAT-001",
        status: "RESOLVED",
        discrepancyNote:
          "经核查10元差额为退役军人合规优惠减免，已补录减免凭证并平账",
      },
    });
    expect(selfReportedResolution.statusCode).toBe(422);
    const summaryCheck = await app.inject({
      method: "GET",
      url: "/v1/ops/paper-reconciliation/summary",
      headers: defaultHeaders,
    });
    expect(summaryCheck.statusCode).toBe(200);
    expect(summaryCheck.json().summary.discrepancyCount).toBe(1);

    // Resolve the original discrepancy only after the simulated formal receipt
    // is independently read back. The real server has no such adapter yet.
    const resolved = await app.inject({
      method: "POST",
      url: `/v1/ops/paper-reconciliation/records/${paperChargeDiscrepancy.json().record.id}/resolve`,
      headers: defaultHeaders,
      payload: {
        dispositionAction: "FORMAL_CORRECTION_FILED",
        resolutionNote: "已核对正式收费更正回执",
        correctionReferenceId: "ACC-SINV-CORR-001",
      },
    });
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json().record.officialReceiptId).toContain(
      "synthetic-correction:",
    );

    const paperReconcile = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/records",
      headers: defaultHeaders,
      payload: {
        paperDocType: "PAPER-RECONCILE",
        paperSerialNo: "PRECON-20260929-001",
        electronicReferenceId: "recon-synth-001",
        patientIdentifier: "SYNTH-PAT-001",
        status: "MATCHED",
      },
    });
    expect(paperReconcile.statusCode).toBe(201);

    // Phase 7: sign off and release this same batch.
    const validSignOff = await app.inject({
      method: "POST",
      url: "/v1/ops/paper-reconciliation/sign-off",
      headers: defaultHeaders,
      payload: {
        signOffNote:
          "主治医生王主治逐项核对 5 份纸质单据与电子草稿一致，无账实差异，签字确认",
      },
    });
    expect(validSignOff.statusCode).toBe(200);
    const summary = validSignOff.json().summary;
    expect(summary.totalRecords).toBe(5);
    expect(summary.byDocType["PAPER-VISIT"]).toBe(1);
    expect(summary.byDocType["PAPER-RX"]).toBe(1);
    expect(summary.byDocType["PAPER-CHARGE"]).toBe(1);
    expect(summary.byDocType["PAPER-DISPENSE"]).toBe(1);
    expect(summary.byDocType["PAPER-RECONCILE"]).toBe(1);
    expect(summary.canReleaseLatch).toBe(true);
    expect(summary.signOff.summaryHash).toBeDefined();

    // 5. Release Latch back to ACTIVE
    const releaseRes = await app.inject({
      method: "POST",
      url: "/v1/ops/stop-write/release",
      headers: defaultHeaders,
      payload: {
        releaseNote:
          "演练圆满完成，纸质补录与医生对账全部闭环，解除锁定恢复常规写入",
      },
    });
    expect(releaseRes.statusCode).toBe(200);
    expect(releaseRes.json().state.mode).toBe("ACTIVE");

    // 6. Check final state is ACTIVE
    const finalState = await app.inject({
      method: "GET",
      url: "/v1/ops/stop-write/status",
      headers: defaultHeaders,
    });
    expect(finalState.statusCode).toBe(200);
    expect(finalState.json().state.mode).toBe("ACTIVE");

    // 7. Verify complete audit trail
    const actions = stopWriteAuditRepository.entries.map((e) => e.action);
    expect(actions).toContain("STOP_WRITE_LATCHED");
    expect(actions).toContain("STOP_WRITE_TRANSITIONED_TO_READ_ONLY");
    expect(actions).toContain("PAPER_RECONCILIATION_RECORDED");
    expect(actions).toContain("PAPER_RECONCILIATION_SIGNED_OFF");
    expect(actions).toContain("STOP_WRITE_RELEASED");
  });
});
