import { afterAll, beforeAll, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  SqlTransactionCommitUnknownError,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresDiagnosisCatalogReleaseRepository } from "./diagnosis-catalog-release-repository.js";
import { DiagnosisCatalogReleaseService } from "../application/diagnosis-catalog-release-service.js";
import { buildNhc2022Preview } from "../adapters/diagnosis-code-catalog/nhc-2022-preview.js";
import type { DiagnosisCatalogPreview } from "../domain/diagnosis-catalog-preview.js";
import type { SourceUseReceipt } from "../domain/diagnosis-catalog-release.js";
import type {
  AuthenticatedPrincipal,
  ResourceScope,
} from "../domain/authorization.js";
import { buildApp } from "../app.js";
import { resolveClinicalWriteRuntime } from "../clinical-write-runtime.js";
import { DiagnosisCatalogFormalService } from "../application/diagnosis-catalog-formal-service.js";
import { formalFixture } from "../application/diagnosis-catalog-formal.test-fixtures.js";
import { hashCanonicalJson } from "../domain/canonical-json-hash.js";

// Explicit opt-in test cluster and stored public source; absence is an error for this suite.
let pool: Pool,
  database: PostgresSqlDatabase,
  raw: Buffer,
  preview: DiagnosisCatalogPreview;
const schema = `aci0367_${randomUUID().replaceAll("-", "")}`;
beforeAll(async () => {
  const url = process.env.DIAGNOSIS_CATALOG_TEST_DATABASE_URL;
  const source = process.env.DIAGNOSIS_CATALOG_TEST_WORKBOOK_PATH;
  if (
    !url ||
    !source ||
    !["127.0.0.1", "localhost"].includes(new URL(url).hostname)
  )
    throw new Error(
      "Explicit isolated localhost test DB and pinned workbook path required",
    );
  const admin = new Pool({ connectionString: url });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
  } finally {
    await admin.end();
  }
  pool = new Pool({
    connectionString: url,
    options: `-c search_path=${schema}`,
    max: 8,
  });
  database = new PostgresSqlDatabase(pool);
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0079_scoped_diagnosis_catalog_staging.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  raw = await readFile(source);
  preview = buildNhc2022Preview(raw);
}, 30000);
afterAll(async () => {
  await pool?.end();
}); // Preserve the isolated audit schema for inspection.
function fixture() {
  const scope = {
    tenantId: "fixture-tenant",
    clinicId: `clinic-${randomUUID()}`,
  };
  const principal: AuthenticatedPrincipal = {
    id: "fixture-doctor",
    roleAssignments: [{ ...scope, role: "DOCTOR", active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ ...scope, type: "PHYSICIAN", active: true }],
  };
  const repository = resolveClinicalWriteRuntime({
    database,
  })!.diagnosisCatalogReleaseRepository;
  const service = new DiagnosisCatalogReleaseService(repository);
  const stage = (key = "import-key-1") =>
    service.stage(principal, scope, "fixture-corr", key, raw);
  return { scope, principal, repository, service, stage };
}
function receipt(scope: ResourceScope): SourceUseReceipt {
  return {
    id: randomUUID(),
    scope,
    sourceSha256: preview.source.sourceSha256,
    previewSha256: preview.contentSha256,
    datasetVersion: preview.source.datasetVersion,
    decision: "APPROVED",
    intendedUse: "INTERNAL_DIAGNOSIS_CODING",
    reviewedBy: "SYNTHETIC_TEST_RIGHTS_OWNER",
    reviewedAt: new Date(Date.now() - 60000).toISOString(),
    validUntil: new Date(Date.now() + 3600000).toISOString(),
    evidence: {
      uri: "secure://SYNTHETIC_FIXTURE_ONLY/not-real-authorization",
      sha256: "a".repeat(64),
    },
  };
}
const review = {
  decision: "APPROVE",
  reason: "SYNTHETIC SOFTWARE TEST ONLY",
  expectedVersion: 1,
} as const;
it("ACI0369 reads actual stored use receipt and binds formal search/selection to immutable approved PG release", async () => {
  const f = fixture(),
    test = formalFixture(),
    uses = { read: async () => receiptValue };
  const receiptValue = receipt(f.scope);
  const staged = await f.stage();
  const reviewed = await new DiagnosisCatalogReleaseService(
    f.repository,
    uses,
  ).review(
    f.principal,
    f.scope,
    "fixture-review-0369",
    "review-key-0369",
    staged.release.id,
    review,
  );
  const stored = await f.repository.read(
    {
      id: f.principal.id,
      role: "DOCTOR",
      scope: f.scope,
      correlationId: "fixture-read-0369",
    },
    staged.release.id,
  );
  expect(stored.sourceUseReceipt).toEqual(receiptValue);
  const profile = { ...test.profile, ...f.scope };
  const principal = {
    ...f.principal,
    clinicalQualifications: [
      {
        ...f.scope,
        type: "PHYSICIAN" as const,
        active: true,
        practitionerReference: "PractitionerRole/SYNTHETIC-role",
      },
    ],
  };
  const cosign = {
    ...test.cosign,
    scope: f.scope,
    releaseId: staged.release.id,
    releaseVersion: reviewed.release.version,
    reviewedBy: principal.id,
    reviewedAt: new Date(
      Math.max(Date.now(), Date.parse(reviewed.release.reviewedAt!)) + 1000,
    ).toISOString(),
    sourceUseReceiptSha256: hashCanonicalJson(receiptValue),
  };
  test.profiles.find.mockResolvedValue(profile);
  const service = new DiagnosisCatalogFormalService(
    f.repository,
    uses,
    { read: async () => cosign },
    test.profiles,
    () => new Date(cosign.reviewedAt),
  );
  const result = await service.search(
    principal,
    f.scope,
    "fixture-formal-search-0369",
    staged.release.id,
    test.row.mainCode,
  );
  const selected = result.entries.find((e) => e.code === test.row.mainCode)!;
  expect(selected.catalogSelection).toMatchObject({
    releaseId: staged.release.id,
    releaseVersion: 2,
    sourceRow: test.row.sourceRow,
    cosignId: cosign.id,
  });
  await expect(
    service.assertSelection(
      principal,
      f.scope,
      "fixture-formal-confirm-0369",
      selected.catalogSelection,
      [
        {
          system: selected.system,
          code: selected.code,
          display: selected.display,
        },
      ],
      "PractitionerRole/SYNTHETIC-role",
    ),
  ).resolves.toBeUndefined();
  const audits = await pool.query(
    "SELECT action FROM scoped_diagnosis_catalog_audit WHERE tenant_id=$1 AND clinic_id=$2 AND release_id=$3",
    [f.scope.tenantId, f.scope.clinicId, staged.release.id],
  );
  expect(audits.rows.filter((e) => e.action === "READ_PREVIEW")).toHaveLength(
    4,
  );
}, 30000);
it("stages every source row and preserves raw codes, version and warnings", async () => {
  const f = fixture();
  const staged = await f.stage();
  const actual = await f.repository.read(
    {
      id: f.principal.id,
      role: "DOCTOR",
      scope: f.scope,
      correlationId: "fixture-read",
    },
    staged.release.id,
  );
  expect(actual.preview).toEqual(preview);
  expect(actual.preview.entries).toHaveLength(35867);
  expect(
    actual.preview.entries.find((e) => e.sourceRow === 1594)?.mainCode,
  ).toBe(preview.entries.find((e) => e.sourceRow === 1594)?.mainCode);
  expect(actual.release).toMatchObject({
    status: "STAGED",
    reviewStatus: "DRAFT",
    usableForFormalDiagnosis: false,
  });
});
it("serializes concurrent same keys, distinguishes changed payload/actor and another key", async () => {
  const f = fixture();
  const result = await Promise.all([f.stage(), f.stage()]);
  expect(result[0].release.id).toBe(result[1].release.id);
  expect(result.filter((r) => r.replayed)).toHaveLength(1);
  await expect(
    f.service.stage(
      f.principal,
      f.scope,
      "changed-corr",
      "import-key-1",
      Buffer.from("changed"),
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_IDEMPOTENCY_CONFLICT" });
  await expect(
    f.service.stage(
      { ...f.principal, id: "other-doctor" },
      f.scope,
      "changed-corr",
      "import-key-1",
      raw,
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_IDEMPOTENCY_CONFLICT" });
  await expect(f.stage("import-key-2")).rejects.toMatchObject({
    code: "DIAGNOSIS_SOURCE_ALREADY_STAGED",
  });
  const rows = await pool.query(
    "SELECT * FROM scoped_diagnosis_catalog_audit WHERE tenant_id=$1 AND clinic_id=$2",
    [f.scope.tenantId, f.scope.clinicId],
  );
  expect(rows.rows).toHaveLength(1);
  expect(rows.rows[0].actor_role).toBe("DOCTOR");
});
it("separates the same source and key across clinics and hides guessed IDs", async () => {
  const a = fixture(),
    b = fixture();
  const result = await Promise.all([a.stage(), b.stage()]);
  expect(result[0].release.id).not.toBe(result[1].release.id);
  const actor = {
    id: b.principal.id,
    role: "DOCTOR" as const,
    scope: b.scope,
    correlationId: "fixture-corr",
  };
  await expect(
    b.repository.read(actor, result[0].release.id),
  ).rejects.toMatchObject({ statusCode: 404 });
  await expect(
    a.repository.read(
      { ...actor, scope: { ...a.scope, tenantId: "other-tenant" } },
      result[0].release.id,
    ),
  ).rejects.toMatchObject({ statusCode: 404 });
  expect(
    (await b.service.list(b.principal, b.scope, "fixture-corr")).map(
      (r) => r.id,
    ),
  ).toEqual([result[1].release.id]);
  await expect(
    a.service.list(a.principal, b.scope, "fixture-corr"),
  ).rejects.toMatchObject({ statusCode: 403 });
});
it("blocks approval until exact scoped source-use evidence exists", async () => {
  const f = fixture(),
    staged = await f.stage();
  await expect(
    f.service.review(
      f.principal,
      f.scope,
      "fixture-corr",
      "review-key-1",
      staged.release.id,
      review,
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_SOURCE_USE_REQUIRED" });
  for (const patch of [
    { scope: { ...f.scope, clinicId: "wrong" } },
    { previewSha256: "b".repeat(64) },
    { validUntil: new Date(0).toISOString() },
  ]) {
    const service = new DiagnosisCatalogReleaseService(f.repository, {
      read: async () => ({ ...receipt(f.scope), ...patch }),
    });
    await expect(
      service.review(
        f.principal,
        f.scope,
        "fixture-corr",
        "review-key-1",
        staged.release.id,
        review,
      ),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_SOURCE_USE_REQUIRED" });
  }
});
it("records an explicit qualified review while keeping STAGED and replays the original result", async () => {
  const f = fixture(),
    staged = await f.stage(),
    sourceUse = receipt(f.scope);
  const service = new DiagnosisCatalogReleaseService(f.repository, {
    read: async () => sourceUse,
  });
  const approved = await service.review(
    f.principal,
    f.scope,
    "fixture-corr",
    "review-key-1",
    staged.release.id,
    review,
  );
  expect(approved.release).toMatchObject({
    status: "STAGED",
    reviewStatus: "APPROVED",
    version: 2,
    reviewedBy: f.principal.id,
    usableForFormalDiagnosis: false,
  });
  // Historical operation receipts remain replayable after evidence expires, without granting current use.
  sourceUse.validUntil = new Date(0).toISOString();
  expect(
    (
      await service.review(
        f.principal,
        f.scope,
        "new-corr",
        "review-key-1",
        staged.release.id,
        review,
      )
    ).replayed,
  ).toBe(true);
  expect((await f.stage()).release.reviewStatus).toBe("DRAFT");
  await expect(
    service.review(
      f.principal,
      f.scope,
      "fixture-corr",
      "review-key-2",
      staged.release.id,
      { ...review, decision: "REJECT" },
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_REVIEW_CONFLICT" });
  await expect(
    pool.query(
      "UPDATE scoped_diagnosis_catalog_releases SET status='ACTIVE' WHERE tenant_id=$1 AND clinic_id=$2",
      [f.scope.tenantId, f.scope.clinicId],
    ),
  ).rejects.toThrow();
  await expect(
    pool.query(
      "DELETE FROM scoped_diagnosis_catalog_releases WHERE tenant_id=$1 AND clinic_id=$2",
      [f.scope.tenantId, f.scope.clinicId],
    ),
  ).rejects.toThrow();
  await expect(
    pool.query(
      "UPDATE scoped_diagnosis_catalog_audit SET actor_id='changed' WHERE tenant_id=$1 AND clinic_id=$2",
      [f.scope.tenantId, f.scope.clinicId],
    ),
  ).rejects.toThrow();
});
it("allows explicit rejection without granting rights, and denies unqualified/admin review", async () => {
  const f = fixture(),
    staged = await f.stage();
  for (const principal of [
    { ...f.principal, clinicalQualifications: [] },
    {
      ...f.principal,
      roleAssignments: [
        { ...f.scope, role: "CLINIC_ADMIN" as const, active: true },
      ],
    },
  ])
    await expect(
      f.service.review(
        principal,
        f.scope,
        "fixture-corr",
        "review-key-1",
        staged.release.id,
        { ...review, decision: "REJECT" },
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  const result = await f.service.review(
    f.principal,
    f.scope,
    "fixture-corr",
    "review-key-1",
    staged.release.id,
    { ...review, decision: "REJECT" },
  );
  expect(result.release.reviewStatus).toBe("REJECTED");
});
it("rolls back stage/review and withholds reads when required audit fails", async () => {
  const stagedFixture = fixture(),
    staged = await stagedFixture.stage(),
    newFixture = fixture();
  await pool.query(`CREATE FUNCTION test_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FIXTURE_AUDIT_FAILURE'; END $$;
    CREATE TRIGGER test_audit_failure BEFORE INSERT ON scoped_diagnosis_catalog_audit FOR EACH ROW EXECUTE FUNCTION test_audit_failure()`);
  try {
    await expect(newFixture.stage()).rejects.toMatchObject({
      code: "DIAGNOSIS_CATALOG_UNAVAILABLE",
    });
    await expect(
      stagedFixture.service.list(
        stagedFixture.principal,
        stagedFixture.scope,
        "fixture-corr",
      ),
    ).rejects.toMatchObject({ statusCode: 503 });
    await expect(
      stagedFixture.repository.review(
        {
          id: stagedFixture.principal.id,
          role: "DOCTOR",
          scope: stagedFixture.scope,
          correlationId: "fixture-corr",
          key: "review-key-1",
          fingerprint: "b".repeat(64),
        },
        staged.release.id,
        review,
        receipt(stagedFixture.scope),
      ),
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(
      (
        await pool.query(
          "SELECT review_status FROM scoped_diagnosis_catalog_releases WHERE tenant_id=$1 AND clinic_id=$2",
          [stagedFixture.scope.tenantId, stagedFixture.scope.clinicId],
        )
      ).rows[0].review_status,
    ).toBe("DRAFT");
    expect(
      (
        await pool.query(
          "SELECT id FROM scoped_diagnosis_catalog_releases WHERE tenant_id=$1 AND clinic_id=$2",
          [newFixture.scope.tenantId, newFixture.scope.clinicId],
        )
      ).rows,
    ).toHaveLength(0);
  } finally {
    await pool.query(
      "DROP TRIGGER test_audit_failure ON scoped_diagnosis_catalog_audit; DROP FUNCTION test_audit_failure()",
    );
  }
});
it("reconciles an unknown commit after real PG success using the original receipt", async () => {
  const f = fixture();
  const uncertain: TransactionalSqlExecutor = {
    query: (text, values) => database.query(text, values),
    transaction: async (work) => {
      await database.transaction(work);
      throw new SqlTransactionCommitUnknownError();
    },
  };
  const service = new DiagnosisCatalogReleaseService(
    new PostgresDiagnosisCatalogReleaseRepository(uncertain),
  );
  const result = await service.stage(
    f.principal,
    f.scope,
    "fixture-corr",
    "import-key-1",
    raw,
  );
  expect(result.replayed).toBe(true);
  expect(result.release.sourceRows).toBe(35867);
  expect(
    await f.service.list(f.principal, f.scope, "fixture-corr"),
  ).toHaveLength(1);
});
it("returns outcome unknown without a receipt and preserves the key for safe retry", async () => {
  const f = fixture();
  const uncertain: TransactionalSqlExecutor = {
    query: (text, values) => database.query(text, values),
    transaction: (work) =>
      database.transaction(async (sql) => {
        await work(sql);
        throw new SqlTransactionCommitUnknownError();
      }),
  };
  const service = new DiagnosisCatalogReleaseService(
    new PostgresDiagnosisCatalogReleaseRepository(uncertain),
  );
  await expect(
    service.stage(f.principal, f.scope, "fixture-corr", "import-key-1", raw),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_COMMIT_OUTCOME_UNKNOWN" });
  expect(
    await f.service.list(f.principal, f.scope, "fixture-corr"),
  ).toHaveLength(0);
  expect((await f.stage()).replayed).toBe(false);
});
it("runs actual app stage/search/review routes against PG with qualified scope", async () => {
  const f = fixture();
  const app = buildApp({
    principalResolver: { resolve: async () => f.principal },
    diagnosisCatalogReleaseRepository: f.repository,
    diagnosisSourceUseReceiptProvider: { read: async () => receipt(f.scope) },
  });
  const headers = {
    "x-tenant-id": f.scope.tenantId,
    "x-clinic-id": f.scope.clinicId,
    "idempotency-key": "import-key-1",
  };
  try {
    const staged = await app.inject({
      method: "POST",
      url: "/v1/diagnosis-catalog/releases",
      headers,
      payload: { workbookBase64: raw.toString("base64") },
    });
    expect(staged.statusCode).toBe(200);
    const id = staged.json().release.id;
    const search = await app.inject({
      method: "GET",
      url: `/v1/diagnosis-catalog/releases/${id}/preview?q=${encodeURIComponent(preview.entries[0]!.mainCode)}`,
      headers,
    });
    expect(search.statusCode).toBe(200);
    expect(search.json().usableForFormalDiagnosis).toBe(false);
    const approved = await app.inject({
      method: "POST",
      url: `/v1/diagnosis-catalog/releases/${id}/review`,
      headers: { ...headers, "idempotency-key": "review-key-1" },
      payload: review,
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().release.reviewStatus).toBe("APPROVED");
    expect(approved.json().release.usableForFormalDiagnosis).toBe(false);
  } finally {
    await app.close();
  }
});
