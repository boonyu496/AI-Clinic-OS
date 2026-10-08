import { describe, expect, it } from "vitest";
import {
  reviewKnowledgeRelease,
  publishKnowledgeRelease,
  type KnowledgeReviewReleaseRecord,
} from "./knowledge-review.js";
import { mapPublishedIdentityToChunk } from "./knowledge-retrieval.js";
import {
  hasValidKnowledgeReleaseSource,
  canUseDrugInstructionSource,
  type KnowledgeReleaseProvenance,
} from "./knowledge-provenance.js";

const staged: KnowledgeReviewReleaseRecord = {
  id: "03270000-0000-4327-8327-000000000001",
  tenantId: "ten_a",
  clinicId: "cli_a",
  datasetId: "nedl-2026-identity",
  sourceKind: "OFFICIAL",
  licenseKind: "SYNTHETIC_TEST_ONLY",
  title: "TEST ONLY",
  publisher: "TEST ONLY",
  versionLabel: "test-v1",
  contentSha256: "a".repeat(64),
  rowCount: 1,
  status: "STAGED",
  reviewStatus: "DRAFT",
  importedBy: "importer",
  importedAt: "2026-10-08T00:00:00Z",
  reviewedBy: null,
  reviewedAt: null,
  isPatientRecord: false,
};
const command = {
  tenantId: "ten_a",
  clinicId: "cli_a",
  actorId: "doctor",
  actorRole: "DOCTOR",
  correlationId: "aci0327-test",
  auditId: "03270000-0000-4327-8327-000000000002",
};

describe("ACI-0327 source boundary regressions", () => {
  it.each(["", "a".repeat(64)])(
    "F02 rejects OFFICIAL + synthetic license even with payload hash %s",
    (hash) => {
      const release = { ...staged, contentSha256: hash };
      expect(
        reviewKnowledgeRelease({
          ...command,
          release,
          identityRows: [{ kind: "drug", code: "TEST", displayName: "TEST" }],
          reviewedAt: "2026-10-08T01:00:00Z",
          decision: "APPROVE",
        }).ok,
      ).toBe(false);
      expect(
        publishKnowledgeRelease({
          ...command,
          release: {
            ...release,
            reviewStatus: "APPROVED",
            reviewedBy: "doctor",
            reviewedAt: "2026-10-08T01:00:00Z",
          },
          publishedAt: "2026-10-08T02:00:00Z",
          existingActive: [],
        }).ok,
      ).toBe(false);
    },
  );
  it("F03 never projects a legacy official label without provenance into official evidence", () => {
    const chunk = mapPublishedIdentityToChunk({
      ...staged,
      releaseId: staged.id,
      identity: {
        kind: "drug",
        code: "TEST",
        displayName: "TEST",
        reviewStatus: "APPROVED",
      },
    });
    expect(chunk.knowledgeDomain).not.toBe("KB-DRUG-OFFICIAL");
  });
  it("rejects empty merged hash even for a correctly labelled synthetic release", () => {
    expect(
      reviewKnowledgeRelease({
        ...command,
        release: {
          ...staged,
          sourceKind: "SYNTHETIC_TEST_ONLY",
          contentSha256: "",
        },
        identityRows: [{ kind: "drug", code: "TEST", displayName: "TEST" }],
        reviewedAt: "2026-10-08T01:00:00Z",
        decision: "APPROVE",
      }).ok,
    ).toBe(false);
  });
});

const officialProof: KnowledgeReleaseProvenance = {
  purpose: "IDENTITY_ONLY",
  sourceFileSha256: "b".repeat(64),
  sourceUrl: "https://official.example/test-only",
  versionLabel: "test-v1",
  licenseReference: "TEST ONLY NOTICE RECEIPT",
  allowedUse: "clinic-scoped-identity-fields",
};
const official = {
  ...staged,
  licenseKind: "OFFICIAL_PUBLIC_NOTICE",
  sourceProvenance: officialProof,
  reviewedBy: "doctor",
  reviewedAt: "2026-10-08T01:00:00Z",
};
describe("ACI-0327 valid and incomplete source receipts", () => {
  const now = new Date("2026-10-08T02:00:00Z");
  it("qualified official identity remains publishable L0 but never licenses a leaflet", () => {
    expect(hasValidKnowledgeReleaseSource(official, now, true)).toBe(true);
    expect(
      publishKnowledgeRelease({
        ...command,
        release: { ...official, reviewStatus: "APPROVED" },
        publishedAt: now.toISOString(),
        existingActive: [],
      }).ok,
    ).toBe(true);
    expect(canUseDrugInstructionSource(official, now)).toBe(false);
    const chunk = mapPublishedIdentityToChunk({
      ...official,
      releaseId: official.id,
      identity: {
        kind: "drug",
        code: "TEST",
        displayName: "TEST",
        reviewStatus: "APPROVED",
      },
    });
    expect(chunk.knowledgeDomain).toBe("KB-DRUG-OFFICIAL");
    expect(chunk.sourcePurpose).toBe("IDENTITY_ONLY");
    expect(chunk.sourceFileSha256).toBe(officialProof.sourceFileSha256);
  });
  it.each([
    { sourceFileSha256: "" },
    { sourceFileSha256: "payload hash" },
    { licenseReference: "" },
    { sourceUrl: "unverified:TEST" },
    { versionLabel: "wrong" },
    { purpose: "STRUCTURED_DRUG_INSTRUCTION" },
    { allowedUse: "anything" },
    { expiryDate: "2026-10-08T02:00:00Z" },
    { expiryDate: "invalid-date" },
  ])("abstains on invalid source receipt %j", (patch) => {
    const source = {
      ...official,
      sourceProvenance: {
        ...officialProof,
        ...patch,
      } as KnowledgeReleaseProvenance,
    };
    expect(hasValidKnowledgeReleaseSource(source, now, true)).toBe(false);
  });
  it.each([
    { reviewedBy: null },
    { reviewedAt: null },
    { reviewedBy: "importer" },
    { reviewedAt: "2026-10-09T00:00:00Z" },
  ])("rejects incomplete, self or future review %j", (patch) => {
    expect(
      hasValidKnowledgeReleaseSource({ ...official, ...patch }, now, true),
    ).toBe(false);
  });
  it("a merged payload digest does not substitute for the source receipt", () => {
    expect(
      hasValidKnowledgeReleaseSource(
        { ...official, sourceProvenance: null },
        now,
      ),
    ).toBe(false);
  });
});
