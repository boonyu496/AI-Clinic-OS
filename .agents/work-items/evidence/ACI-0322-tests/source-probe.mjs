// Read-only code audit. All writes below are to newly-created in-memory test maps.
// No sockets, platform clients, database, real clinician, patient, or provider.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

const root = path.resolve(process.argv[2]);
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const { evaluateKnowledgeSourceCatalog } = await load(
  "services/integration/src/domain/knowledge-source-catalog.ts",
);
const { reviewKnowledgeRelease, publishKnowledgeRelease } = await load(
  "services/integration/src/domain/knowledge-review.ts",
);
const { parseWesternLicensedAllowlist, evaluateWesternLicensedImportGate } =
  await load("services/integration/src/domain/knowledge-western-ingestion.ts");
const { mapPublishedIdentityToChunk } = await load(
  "services/integration/src/domain/knowledge-retrieval.ts",
);
const { InMemoryKnowledgeReferenceCatalogRepository } = await load(
  "services/integration/src/adapters/construction/in-memory-knowledge-reference-catalog-repository.ts",
);
const { buildApp } = await load("services/integration/src/app.ts");
const now = new Date("2026-10-08T12:00:00Z");
const checks = [];
const record = (id, expected, actual, pass) =>
  checks.push({ id, expected, actual, verdict: pass ? "PASS" : "FAIL" });
const scope = { tenantId: "ten_a", clinicId: "cli_a" };
const source = {
  id: "aci0322-source",
  ...scope,
  knowledgeDomain: "KB-DRUG-OFFICIAL",
  sourceKind: "OFFICIAL",
  title: "ACI0322_SYNTHETIC_METADATA_ONLY",
  publisher: "ACI0322_TEST_ONLY",
  version: "test-v1",
  publicationDate: "2026-10-08",
  effectiveDate: "2026-10-08",
  expiryDate: null,
  applicability: "TEST_ONLY_NO_CLINICAL_USE",
  licenseKind: "SYNTHETIC_TEST_ONLY",
  sourceUrl: null,
  archiveReference: "synthetic-probe",
  chapter: null,
  pageOrParagraph: null,
  reviewer: null,
  documentStatus: "PUBLISHED",
  checksum: null,
  isPatientRecord: false,
};
const view = evaluateKnowledgeSourceCatalog([source], now);
record(
  "F01_official_synthetic_missing_original_hash",
  "insufficient/conflict abstention",
  view.state,
  view.state !== "ready",
);
const unlicensed = evaluateKnowledgeSourceCatalog(
  [{ ...source, licenseKind: "NOT_LICENSED_FOR_REDISTRIBUTION" }],
  now,
);
record(
  "C01_unlicensed_catalog",
  "stale",
  unlicensed.state,
  unlicensed.state === "stale",
);
const parsed = parseWesternLicensedAllowlist(
  JSON.parse(
    fs.readFileSync(
      path.join(
        root,
        "tools/knowledge-ingestion/fixtures/wp21-licensed-import-allowlist.json",
      ),
      "utf8",
    ),
  ),
);
if (!parsed.ok) throw new Error("Committed allowlist cannot parse");
const licensed = evaluateWesternLicensedImportGate({
  ...scope,
  actorId: "importer@host",
  payload: {
    datasetId: "clinic-licensed-western",
    sourceKind: "INTERNAL",
    licenseKind: "FIRST_PARTY_LICENSED",
    generatedBy:
      "tools/knowledge-ingestion/fixtures/wp21-licensed-import-allowlist.json",
    isPatientRecord: false,
    sourceUrl: "https://example.invalid/pack",
    versionLabel: "test-v1",
    extractSha256: "b".repeat(64),
    allowedUse: "TEST_ONLY",
    items: [],
  },
  allowlist: parsed.allowlist,
});
record(
  "C02_missing_license_pack",
  "KNOWLEDGE_LICENSE_PACK_REQUIRED",
  licensed.code,
  !licensed.ok && licensed.code === "KNOWLEDGE_LICENSE_PACK_REQUIRED",
);

const release = {
  id: randomUUID(),
  ...scope,
  datasetId: "aci0322-legacy-mismatch",
  sourceKind: "OFFICIAL",
  title: "ACI0322_SYNTHETIC_LEGACY_FIXTURE",
  publisher: "ACI0322_TEST_ONLY",
  versionLabel: "test-v1",
  licenseKind: "SYNTHETIC_TEST_ONLY",
  contentSha256: "",
  rowCount: 1,
  status: "STAGED",
  reviewStatus: "DRAFT",
  importedBy: "importer@host",
  importedAt: now.toISOString(),
  reviewedBy: null,
  reviewedAt: null,
  isPatientRecord: false,
};
const common = {
  ...scope,
  actorId: "reviewer@host",
  actorRole: "DOCTOR",
  correlationId: "aci0322-probe",
};
const reviewed = reviewKnowledgeRelease({
  ...common,
  release,
  identityRows: [
    { kind: "drug", code: "ACI0322-SYN", displayName: "TEST_ONLY" },
  ],
  decision: "APPROVE",
  auditId: randomUUID(),
  reviewedAt: now.toISOString(),
});
const published = reviewed.ok
  ? publishKnowledgeRelease({
      ...common,
      release: reviewed.release,
      auditId: randomUUID(),
      publishedAt: now.toISOString(),
      existingActive: [],
    })
  : reviewed;
const validHashReviewed = reviewKnowledgeRelease({
  ...common,
  release: { ...release, contentSha256: "a".repeat(64) },
  identityRows: [
    { kind: "drug", code: "ACI0322-SYN", displayName: "TEST_ONLY" },
  ],
  decision: "APPROVE",
  auditId: randomUUID(),
  reviewedAt: now.toISOString(),
});
const validHashPublished = validHashReviewed.ok
  ? publishKnowledgeRelease({
      ...common,
      release: validHashReviewed.release,
      auditId: randomUUID(),
      publishedAt: now.toISOString(),
      existingActive: [],
    })
  : validHashReviewed;
record(
  "F02_release_provenance_publish",
  "reject mismatched origin/license; merged payload hash is not an original-file receipt",
  {
    emptyHash: published.ok ? published.release.status : published.code,
    validMergedHash: validHashPublished.ok
      ? validHashPublished.release.status
      : validHashPublished.code,
  },
  !published.ok && !validHashPublished.ok,
);
const chunk = mapPublishedIdentityToChunk({
  ...scope,
  releaseId: release.id,
  sourceKind: release.sourceKind,
  title: release.title,
  versionLabel: release.versionLabel,
  publisher: release.publisher,
  contentSha256: "",
  identity: {
    kind: "drug",
    code: "ACI0322-SYN",
    displayName: "TEST_ONLY",
    reviewStatus: "APPROVED",
  },
});
record(
  "F03_legacy_identity_official_projection",
  "no official evidence for unverified legacy origin",
  chunk.knowledgeDomain,
  chunk.knowledgeDomain !== "KB-DRUG-OFFICIAL",
);

// Actual Fastify routes with the construction repository: official identity is not a leaflet license.
const repository = new InMemoryKnowledgeReferenceCatalogRepository();
const rid = randomUUID(),
  iid = randomUUID();
await repository.saveStagedRelease({
  release: {
    ...release,
    id: rid,
    datasetId: "nedl-2026-identity",
    licenseKind: "OFFICIAL_PUBLIC_NOTICE",
    contentSha256: "a".repeat(64),
    sourceUrl: "https://example.invalid/identity-only",
    sourceRevision: null,
  },
  drugs: [
    {
      id: randomUUID(),
      ...scope,
      releaseId: rid,
      nedlCode: "ACI0322-SYN-IDENTITY",
      genericName: "ACI0322_TEST_ONLY",
      drugType: "WESTERN",
      dosageForm: "片剂",
      strength: "1mg",
      manufacturer: null,
      approvalNumber: null,
      dataSource: "NEDL_2026",
      reviewStatus: "DRAFT",
      pinyin: null,
    },
  ],
  audit: {
    id: randomUUID(),
    ...scope,
    eventType: "KNOWLEDGE_RELEASE_IMPORTED",
    releaseId: rid,
    actorId: "importer@host",
    actorRole: "KNOWLEDGE_FIXTURE_IMPORTER",
    correlationId: "aci0322-probe",
    datasetId: "nedl-2026-identity",
    contentSha256: "a".repeat(64),
    rowCount: 1,
    failureCode: null,
    recordedAt: now.toISOString(),
  },
});
let actor = "doctor-a";
const principalResolver = {
  resolve: async () => ({
    id: actor,
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  }),
};
const app = buildApp({
  knowledgeReferenceCatalogRepository: repository,
  principalResolver,
  now: () => now,
});
const headers = {
  "x-tenant-id": scope.tenantId,
  "x-clinic-id": scope.clinicId,
  "x-correlation-id": "aci0322-probe",
};
const call = async (method, url, payload) =>
  app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
try {
  const imported = await call(
    "POST",
    `/v1/knowledge/releases/${rid}/drug-instructions`,
    {
      auditId: randomUUID(),
      instructions: [
        {
          id: iid,
          drugCode: "ACI0322-TEST",
          genericName: "ACI0322_TEST_ONLY",
          indications: [{ text: "SYNTHETIC_MARKER_NOT_MEDICAL_FACT" }],
          contraindications: [],
          adultDosage: {
            doseAmount: "1",
            doseUnit: "mg",
            route: "oral",
            frequency: "once",
          },
          sourceName: "ACI0322_UNLICENSED_SYNTHETIC_MARKER",
          versionLabel: "test-v1",
        },
      ],
    },
  );
  actor = "doctor-b";
  const instructionReviewed = await call(
    "POST",
    `/v1/knowledge/releases/${rid}/drug-instructions/review`,
    { instructionId: iid, reviewStatus: "APPROVED", auditId: randomUUID() },
  );
  const releaseReviewed = await call(
    "POST",
    `/v1/knowledge/releases/${rid}/review`,
    { decision: "APPROVE", auditId: randomUUID() },
  );
  const activated = await call(
    "POST",
    `/v1/knowledge/releases/${rid}/publish`,
    { auditId: randomUUID() },
  );
  const readback = await call(
    "GET",
    "/v1/knowledge/drugs/ACI0322-TEST/instruction",
  );
  record(
    "F04_identity_to_leaflet_http",
    "official identity cannot authorize clinical leaflet without licensed original and product mapping",
    {
      import: imported.statusCode,
      instructionReview: instructionReviewed.statusCode,
      releaseReview: releaseReviewed.statusCode,
      publish: activated.statusCode,
      readback: readback.statusCode,
    },
    readback.statusCode !== 200,
  );
} finally {
  await app.close();
}
const result = {
  work_item_id: "ACI-0322",
  classification: "NO_PATIENT_DATA",
  evidence_grade:
    "ACTUAL_DOMAIN_AND_FASTIFY_INJECT_WITH_IN_MEMORY_ONLY_NOT_DB_PROVIDER_OR_RUNTIME",
  result: checks.some((c) => c.verdict === "FAIL")
    ? "SOURCE_BOUNDARY_FINDINGS"
    : "ALL_SOURCE_GUARDS_HOLD",
  checks,
  persisted_external_writes: 0,
  runtime_currentness_verified: false,
  code_repaired: false,
};
console.log(JSON.stringify(result, null, 2));
process.exitCode = checks.some((c) => c.verdict === "FAIL") ? 1 : 0;
