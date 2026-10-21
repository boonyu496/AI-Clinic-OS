import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { InMemoryPlatformDrugReferenceStore } from "../adapters/construction/in-memory-platform-drug-reference-store.js";
import { buildApp } from "../app.js";
import { platformDrugReferenceCatalog } from "../domain/platform-drug-reference-catalog.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import { AppError } from "../errors.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];
const ROLE = "PractitionerRole/doctor-platform";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function doctor(
  clinicId: string,
  practitionerReference = ROLE,
): PrincipalResolver {
  const scope = { tenantId: "ten-platform", clinicId };
  const principal: AuthenticatedPrincipal = {
    id: `doctor-${clinicId}`,
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [
      {
        type: "PHYSICIAN",
        ...scope,
        active: true,
        practitionerReference,
      },
    ],
  };
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

function gateway(ok = true): ClinicalGateway {
  return {
    checkReady: vi.fn(),
    searchPatientCandidates: vi.fn(),
    getPatientCandidate: vi.fn(),
    registerPatient: vi.fn(),
    startEncounter: vi.fn(),
    getEncounter: vi.fn().mockImplementation(async (_ctx, encounterId) => {
      if (!ok) {
        throw new AppError(
          404,
          "ENCOUNTER_NOT_FOUND",
          "就诊不存在或不在范围。",
          false,
        );
      }
      return {
        id: encounterId,
        patientId: "patient-1",
        status: "in-progress",
        startedAt: "2026-10-20T15:00:00.000Z",
      };
    }),
    getDoctorWorkspace: vi.fn(),
  } as unknown as ClinicalGateway;
}

describe("platform drug references", () => {
  it("stores 31 identities once and lets two clinics call the same row", async () => {
    const store = new InMemoryPlatformDrugReferenceStore();
    expect(await store.list()).toHaveLength(31);
    expect((await store.list()).every((item) => !("dose" in item))).toBe(true);
    expect(
      (await store.list()).every(
        (item) =>
          item.publicationStatus === "DRAFT" && item.instructionText === null,
      ),
    ).toBe(true);
    const referenceId = "DRAFT-81005944F111";
    const firstApp = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(),
      now: () => new Date("2026-10-20T15:10:00.000Z"),
    });
    const secondApp = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-b"),
      clinicalGateway: gateway(),
      now: () => new Date("2026-10-20T15:11:00.000Z"),
    });
    apps.push(firstApp, secondApp);
    const first = await firstApp.inject({
      method: "POST",
      url: `/v1/platform-drug-references/${referenceId}/calls`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
        "idempotency-key": "call-cli-a-001",
      },
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    const second = await secondApp.inject({
      method: "POST",
      url: `/v1/platform-drug-references/${referenceId}/calls`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-b",
        "idempotency-key": "call-cli-b-001",
      },
      payload: { practitionerId: ROLE, encounterId: "enc-b" },
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    const firstBody = first.json();
    const secondBody = second.json();
    expect(firstBody.data.reference.approvalNumber).toBe("国药准字H53020638");
    expect(secondBody.data.reference.referenceId).toBe(referenceId);
    expect(firstBody.data.read.clinicId).toBe("cli-a");
    expect(secondBody.data.read.encounterId).toBe("enc-b");
    expect(firstBody.data.clinicallyUsable).toBe(false);
    expect(firstBody.data.clinicalInstructionText).toBeNull();
    expect(store.readCount()).toBe(2);
    expect(await store.list()).toHaveLength(31);

    const saved = await firstApp.inject({
      method: "PUT",
      url: `/v1/platform-drug-references/${referenceId}/clinic-regimen`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
        "idempotency-key": "overlay-cli-a-001",
      },
      payload: {
        indication: "本诊所适应证",
        dose: "本诊所剂量",
        route: "静脉注射",
      },
    });
    expect(saved.statusCode).toBe(200);
    const hidden = await secondApp.inject({
      method: "GET",
      url: `/v1/platform-drug-references/${referenceId}/clinic-regimen`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-b",
        "idempotency-key": "overlay-read-cli-b-001",
      },
    });
    expect(hidden.statusCode).toBe(404);
    expect(
      (await store.list()).find((item) => item.referenceId === referenceId),
    ).not.toHaveProperty("dose");
  });

  it("keeps the same 31 approval numbers in the database migration", () => {
    const sql = readFileSync(
      new URL(
        "../../migrations/0081_platform_drug_reference.sql",
        import.meta.url,
      ),
      "utf8",
    );
    for (const item of platformDrugReferenceCatalog) {
      expect(sql).toContain(item.approvalNumber);
    }
    expect(sql).not.toContain("patient_id");
    expect(sql).not.toContain("stock_quantity");
    const additive = readFileSync(
      new URL(
        "../../migrations/0082_platform_drug_reference_audit.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(additive).toContain("platform_drug_reference_audit");
    expect(additive).toContain("instruction_text");
    expect(additive).not.toContain("UPDATE platform_drug_reference SET");
  });

  it("returns 503 when durable store is not configured", async () => {
    const app = buildApp({
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/platform-drug-references",
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
      },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe(
      "PLATFORM_REFERENCE_STORE_UNCONFIGURED",
    );
  });

  it("rejects spoofed practitionerId and missing clinical gateway", async () => {
    const store = new InMemoryPlatformDrugReferenceStore();
    const app = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(),
    });
    apps.push(app);
    const spoofed = await app.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/calls",
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
        "idempotency-key": "spoof-00123456",
      },
      payload: {
        practitionerId: "PractitionerRole/other-doctor",
        encounterId: "enc-a",
      },
    });
    expect(spoofed.statusCode).toBe(403);
    expect(spoofed.json().error.code).toBe(
      "PLATFORM_REFERENCE_PRACTITIONER_MISMATCH",
    );

    const noGateway = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
    });
    apps.push(noGateway);
    const missingGateway = await noGateway.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/calls",
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
        "idempotency-key": "nogw-00123456",
      },
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    expect(missingGateway.statusCode).toBe(503);
    expect(missingGateway.json().error.code).toBe(
      "PLATFORM_REFERENCE_CLINICAL_UNCONFIGURED",
    );
  });

  it("rejects out-of-scope encounter, clinic publish, and audit failure", async () => {
    const store = new InMemoryPlatformDrugReferenceStore();
    const badEncounterApp = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(false),
    });
    apps.push(badEncounterApp);
    const badEncounter = await badEncounterApp.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/calls",
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
        "idempotency-key": "badenc-001234",
      },
      payload: { practitionerId: ROLE, encounterId: "enc-missing" },
    });
    expect(badEncounter.statusCode).toBe(404);

    const publishApp = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(true),
    });
    apps.push(publishApp);
    const publish = await publishApp.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/publish",
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
      },
    });
    expect(publish.statusCode).toBe(403);
    expect(publish.json().error.code).toBe(
      "PLATFORM_PUBLISH_FORBIDDEN_FOR_CLINIC",
    );

    store.setAuditFailure(true);
    const auditApp = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(true),
    });
    apps.push(auditApp);
    const auditOnly = await auditApp.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/calls",
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
        "idempotency-key": "auditfail-0002",
      },
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    expect(auditOnly.statusCode).toBe(503);
    expect(auditOnly.json().error.code).toBe(
      "PLATFORM_REFERENCE_AUDIT_UNAVAILABLE",
    );
  });

  it("withholds draft instructionText from ordinary list JSON", async () => {
    const store = new InMemoryPlatformDrugReferenceStore([
      {
        referenceId: "DRAFT-E5FC93C49CED",
        approvalNumber: "国药准字Z51020005",
        genericName: "肤痒颗粒（济良方）",
        dosageForm: "颗粒剂",
        strength: "9g*6袋",
        manufacturer: "四川鑫达康药业有限公司",
        contentSha256: null,
        instructionText: "UNLICENSED_DRAFT_BODY_PROBE",
        publicationStatus: "DRAFT",
        licenseStatus: "MISSING",
        reviewStatus: "UNREVIEWED",
      },
    ]);
    const app = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(),
    });
    apps.push(app);
    const response = await app.inject({
      method: "GET",
      url: "/v1/platform-drug-references",
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain("UNLICENSED_DRAFT_BODY_PROBE");
    expect(response.json().data.references[0].clinicallyUsable).toBe(false);
    expect(
      response.json().data.references[0].clinicalInstructionText,
    ).toBeNull();
    expect(response.json().data.references[0]).not.toHaveProperty(
      "instructionText",
    );
  });

  it("replays identical operation ids and conflicts on changed payload", async () => {
    const store = new InMemoryPlatformDrugReferenceStore();
    const app = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(),
      now: () => new Date("2026-10-20T15:10:00.000Z"),
    });
    apps.push(app);
    const headers = {
      "x-tenant-id": "ten-platform",
      "x-clinic-id": "cli-a",
      "idempotency-key": "replay-key-0001",
    };
    const first = await app.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/calls",
      headers,
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    const replay = await app.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/calls",
      headers,
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    expect(first.statusCode).toBe(200);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.replayed).toBe(true);
    expect(store.readCount()).toBe(1);

    const conflict = await app.inject({
      method: "POST",
      url: "/v1/platform-drug-references/DRAFT-81005944F111/calls",
      headers,
      payload: { practitionerId: ROLE, encounterId: "enc-b" },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe(
      "PLATFORM_REFERENCE_OPERATION_CONFLICT",
    );
  });

  function clinicalCallFixture(wrongHash = false) {
    const store = new InMemoryPlatformDrugReferenceStore();
    const identity = platformDrugReferenceCatalog[0]!;
    const body = "ROUTE_HTTP_CONTENT_NOT_MEDICAL_GUIDANCE";
    store.registerVersion(identity.referenceId, {
      ...identity,
      knowledgeScope: "PLATFORM",
      sourceKind: "PRODUCT_INSTRUCTION",
      versionLabel: "route-http-v1",
      instructionText: body,
      contentSha256: createHash("sha256")
        .update(wrongHash ? "DIFFERENT BYTES" : body, "utf8")
        .digest("hex"),
      licenseStatus: "AUTHORIZED",
      licenseKind: "FIRST_PARTY_LICENSED",
      licenseScope: "PLATFORM_SHARED",
      licenseReference: "fixture://license/route-http",
      validUntil: "2026-10-20T15:11:00.000Z",
      publicationStatus: "ACTIVE",
      reviewStatus: "APPROVED",
      sourceUri: "https://example.invalid/label/route-http",
      sourceLocator: "fixture page 1",
      importedBy: "importer",
      reviewedBy: "independent-reviewer",
      reviewedAt: "2026-10-01T00:00:00.000Z",
    });
    return { store, referenceId: identity.referenceId, body };
  }

  it("F11: HTTP withholds body when UTF8 bytes disagree with contentSha256", async () => {
    const fixture = clinicalCallFixture(true);
    const app = buildApp({
      platformDrugReferenceStore: fixture.store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(),
      now: () => new Date("2026-10-20T15:10:00.000Z"),
    });
    apps.push(app);
    const response = await app.inject({
      method: "POST",
      url: `/v1/platform-drug-references/${fixture.referenceId}/calls`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
        "idempotency-key": "f11-hash-mismatch-key",
      },
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    expect(response.statusCode).toBe(200);
    const data = response.json().data;
    expect(data.clinicallyUsable).toBe(false);
    expect(data.reference.clinicallyUsable).toBe(false);
    expect(data.clinicalInstructionText).toBeNull();
    expect(JSON.stringify(data)).not.toContain(fixture.body);
  });

  it("F12: same-key replay after expiry projects at current time and keeps original readAt", async () => {
    const fixture = clinicalCallFixture(false);
    let now = "2026-10-20T15:10:00.000Z";
    const app = buildApp({
      platformDrugReferenceStore: fixture.store,
      principalResolver: doctor("cli-a"),
      clinicalGateway: gateway(),
      now: () => new Date(now),
    });
    apps.push(app);
    const headers = {
      "x-tenant-id": "ten-platform",
      "x-clinic-id": "cli-a",
      "idempotency-key": "f12-expiry-replay-key",
    };
    const first = await app.inject({
      method: "POST",
      url: `/v1/platform-drug-references/${fixture.referenceId}/calls`,
      headers,
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().data.clinicallyUsable).toBe(true);
    expect(first.json().data.reference.instructionText).toBe(fixture.body);

    now = "2026-10-20T15:12:00.000Z";
    const replay = await app.inject({
      method: "POST",
      url: `/v1/platform-drug-references/${fixture.referenceId}/calls`,
      headers,
      payload: { practitionerId: ROLE, encounterId: "enc-a" },
    });
    expect(replay.statusCode).toBe(200);
    const data = replay.json().data;
    expect(data.replayed).toBe(true);
    expect(data.clinicallyUsable).toBe(false);
    expect(data.read.readAt).toBe(first.json().data.read.readAt);
    expect(data.reference.clinicallyUsable).toBe(false);
    expect(data.clinicalInstructionText).toBeNull();
    expect(JSON.stringify(data)).not.toContain(fixture.body);
  });
});
