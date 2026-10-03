import { describe, expect, it } from "vitest";
import {
  publishKnowledgeRelease,
  reviewKnowledgeRelease,
  revokeKnowledgeRelease,
  type KnowledgeReviewReleaseRecord,
} from "./knowledge-review.js";

const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const AUDIT_ID = "bbbbbbbb-2222-4222-8222-222222222222";

function stagedDraft(): KnowledgeReviewReleaseRecord {
  return {
    id: RELEASE_ID,
    tenantId: "ten_a",
    clinicId: "cli_a",
    datasetId: "nedl-2026-synthetic",
    sourceKind: "SYNTHETIC_TEST_ONLY",
    title: "合成西药夹具",
    publisher: "synthetic",
    versionLabel: "wp21-v1",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    contentSha256: "a".repeat(64),
    rowCount: 1,
    status: "STAGED",
    reviewStatus: "DRAFT",
    importedBy: "importer@host",
    importedAt: "2026-09-17T00:00:00.000Z",
    reviewedBy: null,
    reviewedAt: null,
    isPatientRecord: false,
  };
}

describe("reviewKnowledgeRelease", () => {
  it("approves a staged DRAFT without publishing", () => {
    const result = reviewKnowledgeRelease({
      release: stagedDraft(),
      identityRows: [
        { kind: "drug", code: "SYN-001", displayName: "合成示范西药" },
      ],
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp23",
      auditId: AUDIT_ID,
      reviewedAt: "2026-09-17T12:00:00.000Z",
      decision: "APPROVE",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.reviewStatus).toBe("APPROVED");
    expect(result.release.status).toBe("STAGED");
    expect(result.release.reviewedBy).toBe("doctor-1");
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_APPROVED");
  });

  it("rejects a staged DRAFT without publishing and records REJECTED", () => {
    const result = reviewKnowledgeRelease({
      release: stagedDraft(),
      identityRows: [
        { kind: "drug", code: "SYN-001", displayName: "合成示范西药" },
      ],
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp23",
      auditId: AUDIT_ID,
      reviewedAt: "2026-09-17T12:00:00.000Z",
      decision: "REJECT",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.reviewStatus).toBe("REJECTED");
    expect(result.release.status).toBe("STAGED");
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_REJECTED");
    expect(result.audit.failureCode).toBeNull();
  });

  it("rejects the importer as reviewer and keeps DRAFT", () => {
    const result = reviewKnowledgeRelease({
      release: stagedDraft(),
      identityRows: [
        { kind: "drug", code: "SYN-001", displayName: "合成示范西药" },
      ],
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "DOCTOR",
      correlationId: "corr-wp23",
      auditId: AUDIT_ID,
      reviewedAt: "2026-09-17T12:00:00.000Z",
      decision: "APPROVE",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_REVIEW_NOT_AUTHORIZED");
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_REVIEW_FAILED");
  });

  it("lets the clinic-authored author review as a second explicit action", () => {
    const result = reviewKnowledgeRelease({
      release: {
        ...stagedDraft(),
        datasetId: "clinic.formula.CLINIC-COLD",
        sourceKind: "INTERNAL",
        licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
        importedBy: "doctor-1",
      },
      identityRows: [
        { kind: "formula", code: "CLINIC-COLD", displayName: "本诊所感冒方" },
      ],
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp42",
      auditId: AUDIT_ID,
      reviewedAt: "2026-09-18T05:44:00.000Z",
      decision: "APPROVE",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.reviewStatus).toBe("APPROVED");
    expect(result.release.status).toBe("STAGED");
  });

  it("refuses to review another clinic's release", () => {
    const result = reviewKnowledgeRelease({
      release: stagedDraft(),
      identityRows: [
        { kind: "drug", code: "SYN-001", displayName: "合成示范西药" },
      ],
      tenantId: "ten_a",
      clinicId: "cli_b",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp23",
      auditId: AUDIT_ID,
      reviewedAt: "2026-09-17T12:00:00.000Z",
      decision: "APPROVE",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_CROSS_SCOPE_REFERENCE");
  });
});

describe("publishKnowledgeRelease", () => {
  it("activates only after APPROVED and keeps clinic scope", () => {
    const approved = {
      ...stagedDraft(),
      reviewStatus: "APPROVED" as const,
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-17T12:00:00.000Z",
    };
    const result = publishKnowledgeRelease({
      release: approved,
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp23",
      auditId: AUDIT_ID,
      publishedAt: "2026-09-17T12:05:00.000Z",
      existingActive: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.status).toBe("ACTIVE");
    expect(result.release.reviewStatus).toBe("APPROVED");
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_ACTIVATED");
  });

  it("refuses to publish a DRAFT in one step", () => {
    const result = publishKnowledgeRelease({
      release: stagedDraft(),
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp23",
      auditId: AUDIT_ID,
      publishedAt: "2026-09-17T12:05:00.000Z",
      existingActive: [],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED");
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_ACTIVATE_FAILED");
  });

  it("lets a clinic-authored author publish only after a separate APPROVE", () => {
    const authored = {
      ...stagedDraft(),
      datasetId: "clinic.formula.CLINIC-COLD",
      sourceKind: "INTERNAL",
      licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
      importedBy: "doctor-1",
    };
    const skipped = publishKnowledgeRelease({
      release: authored,
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp42",
      auditId: AUDIT_ID,
      publishedAt: "2026-09-18T05:45:00.000Z",
      existingActive: [],
    });
    expect(skipped.ok).toBe(false);
    if (skipped.ok) return;
    expect(skipped.code).toBe("KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED");

    const published = publishKnowledgeRelease({
      release: {
        ...authored,
        reviewStatus: "APPROVED",
        reviewedBy: "doctor-1",
        reviewedAt: "2026-09-18T05:44:00.000Z",
      },
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-wp42",
      auditId: AUDIT_ID,
      publishedAt: "2026-09-18T05:45:00.000Z",
      existingActive: [],
    });
    expect(published.ok).toBe(true);
    if (!published.ok) return;
    expect(published.release.status).toBe("ACTIVE");
  });
});

describe("revokeKnowledgeRelease", () => {
  function licensedActive(): KnowledgeReviewReleaseRecord {
    return {
      id: RELEASE_ID,
      tenantId: "ten_a",
      clinicId: "cli_a",
      datasetId: "clinic-licensed-western",
      sourceKind: "INTERNAL",
      title: "许可路径软件探针",
      publisher: "clinic-licensed",
      versionLabel: "pack-v1",
      licenseKind: "FIRST_PARTY_LICENSED",
      contentSha256: "b".repeat(64),
      rowCount: 1,
      status: "ACTIVE",
      reviewStatus: "APPROVED",
      importedBy: "importer@host",
      importedAt: "2026-09-19T00:00:00.000Z",
      reviewedBy: "doctor-1",
      reviewedAt: "2026-09-19T00:05:00.000Z",
      isPatientRecord: false,
    };
  }

  it("revokes ACTIVE+APPROVED to REVOKED and records KNOWLEDGE_RELEASE_REVOKED", () => {
    const result = revokeKnowledgeRelease({
      release: licensedActive(),
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242",
      auditId: AUDIT_ID,
      revokedAt: "2026-09-19T06:30:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.status).toBe("REVOKED");
    expect(result.release.reviewStatus).toBe("APPROVED");
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_REVOKED");
  });

  it("rejects the importer as revoker for third-party licensed batches", () => {
    const result = revokeKnowledgeRelease({
      release: licensedActive(),
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "importer@host",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242",
      auditId: AUDIT_ID,
      revokedAt: "2026-09-19T06:30:00.000Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED");
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_REVOKE_FAILED");
  });

  it("refuses to revoke a STAGED draft", () => {
    const result = revokeKnowledgeRelease({
      release: stagedDraft(),
      tenantId: "ten_a",
      clinicId: "cli_a",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      correlationId: "corr-aci-0242",
      auditId: AUDIT_ID,
      revokedAt: "2026-09-19T06:30:00.000Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("KNOWLEDGE_REVIEW_STATE_INVALID");
  });
});
