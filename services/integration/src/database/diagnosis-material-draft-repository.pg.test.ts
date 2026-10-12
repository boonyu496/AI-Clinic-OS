import { afterAll, beforeAll, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  SqlTransactionCommitUnknownError,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresDiagnosisMaterialDraftRepository } from "./diagnosis-material-draft-repository.js";
import { DiagnosisMaterialDraftService } from "../application/diagnosis-material-draft-service.js";
import { buildApp } from "../app.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
let pool: Pool, db: PostgresSqlDatabase;
const schema = `aci0373_${randomUUID().replaceAll("-", "")}`;
beforeAll(async () => {
  const url = process.env.DIAGNOSIS_MATERIAL_TEST_DATABASE_URL;
  if (!url || !["127.0.0.1", "localhost"].includes(new URL(url).hostname))
    throw Error("Explicit isolated localhost PG required; no skipped evidence");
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
  db = new PostgresSqlDatabase(pool);
  await pool.query(
    await readFile(
      new URL(
        "../../migrations/0080_diagnosis_material_drafts.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
});
afterAll(async () => {
  await pool?.end();
});
const input = {
  kind: "PHYSICIAN_SUITABILITY",
  statement: "SYNTHETIC 内科适用性草稿",
  limitations: "尚需核验",
  evidenceLocation: "secure://synthetic/qualified-source",
  recheckAt: "2099-01-01T00:00:00.000Z",
};
function fixture(database: TransactionalSqlExecutor = db) {
  const suffix = randomUUID(),
    scope = {
      tenantId: `SYNTHETIC-t-${suffix}`,
      clinicId: `SYNTHETIC-c-${suffix}`,
    };
  const p: AuthenticatedPrincipal = {
    id: `SYNTHETIC-doctor-${suffix}`,
    roleAssignments: [{ ...scope, role: "DOCTOR", active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [
      {
        ...scope,
        type: "PHYSICIAN",
        active: true,
        practitionerReference: "PractitionerRole/SYNTHETIC-role",
      },
    ],
  };
  return {
    scope,
    p,
    service: new DiagnosisMaterialDraftService(
      new PostgresDiagnosisMaterialDraftRepository(database),
    ),
  };
}
it("persists actor/source pinned draft and audits sensitive reads on real PG", async () => {
  const f = fixture(),
    r = await f.service.submit(f.p, f.scope, "corr", "material-key-1", input);
  expect(r.draft).toMatchObject({
    actorId: f.p.id,
    scope: f.scope,
    state: "DRAFT_ONLY",
    usableForFormalDiagnosis: false,
    practitionerRoleReference: "PractitionerRole/SYNTHETIC-role",
  });
  expect((await f.service.context(f.p, f.scope, "corr")).drafts[0]?.id).toBe(
    r.draft.id,
  );
  const a = await pool.query(
    "SELECT action FROM diagnosis_material_draft_audit WHERE tenant_id=$1 ORDER BY recorded_at",
    [f.scope.tenantId],
  );
  expect(a.rows.map((x) => x.action)).toEqual(["SUBMITTED", "READ"]);
});
it("concurrent same-key submits replay one draft with the original actor", async () => {
  const f = fixture(),
    results = await Promise.all([
      f.service.submit(f.p, f.scope, "a", "material-key-1", input),
      f.service.submit(f.p, f.scope, "b", "material-key-1", input),
    ]);
  expect(new Set(results.map((r) => r.draft.id)).size).toBe(1);
  expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
});
it("same key rejects altered body or actor without a new draft", async () => {
  const f = fixture();
  await f.service.submit(f.p, f.scope, "a", "material-key-1", input);
  await expect(
    f.service.submit(f.p, f.scope, "b", "material-key-1", {
      ...input,
      statement: "changed",
    }),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_MATERIAL_KEY_CONFLICT" });
  await expect(
    f.service.submit(
      { ...f.p, id: "another" },
      f.scope,
      "b",
      "material-key-1",
      input,
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_MATERIAL_KEY_CONFLICT" });
});
it("isolates clinic/tenant/actor history even for a qualified peer", async () => {
  const f = fixture();
  await f.service.submit(f.p, f.scope, "a", "material-key-1", input);
  expect(
    (await f.service.context({ ...f.p, id: "another" }, f.scope, "b")).drafts,
  ).toEqual([]);
  await expect(
    f.service.context(f.p, { ...f.scope, clinicId: "other" }, "b"),
  ).rejects.toMatchObject({ statusCode: 403 });
  const other = fixture();
  expect(
    (await other.service.context(other.p, other.scope, "b")).drafts,
  ).toEqual([]);
});
it("audit outage rolls back draft and blocks sensitive reads", async () => {
  await pool.query(
    "ALTER TABLE diagnosis_material_draft_audit RENAME TO audit_unavailable",
  );
  try {
    const f = fixture();
    await expect(
      f.service.submit(f.p, f.scope, "a", "material-key-1", input),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_MATERIAL_UNAVAILABLE" });
    expect(
      (
        await pool.query(
          "SELECT id FROM diagnosis_material_drafts WHERE tenant_id=$1",
          [f.scope.tenantId],
        )
      ).rowCount,
    ).toBe(0);
    await expect(f.service.context(f.p, f.scope, "b")).rejects.toMatchObject({
      code: "DIAGNOSIS_MATERIAL_UNAVAILABLE",
    });
  } finally {
    await pool.query(
      "ALTER TABLE audit_unavailable RENAME TO diagnosis_material_draft_audit",
    );
  }
});
it("recovers unknown commit only through an audited exact original receipt", async () => {
  let written = false;
  const uncertain: TransactionalSqlExecutor = {
    query: (t, v) => db.query(t, v),
    transaction: async (work) => {
      if (written) throw Error("SYNTHETIC recovery unavailable");
      let inserting = false;
      const r = await db.transaction((sql) =>
        work({
          query: (t, v) => {
            if (t.includes("INSERT INTO diagnosis_material_drafts"))
              inserting = true;
            return sql.query(t, v);
          },
        }),
      );
      if (inserting) {
        written = true;
        throw new SqlTransactionCommitUnknownError();
      }
      return r;
    },
  };
  const f = fixture(uncertain);
  await expect(
    f.service.submit(f.p, f.scope, "a", "material-key-1", input),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_MATERIAL_OUTCOME_UNKNOWN" });
  const normal = new DiagnosisMaterialDraftService(
    new PostgresDiagnosisMaterialDraftRepository(db),
  );
  const recovered = await normal.submit(
    f.p,
    f.scope,
    "b",
    "material-key-1",
    input,
  );
  expect(recovered.replayed).toBe(true);
  expect((await normal.context(f.p, f.scope, "c")).drafts).toHaveLength(1);
});
it("unknown commit after only first transaction reconciles immediately without another draft", async () => {
  const uncertain: TransactionalSqlExecutor = {
    query: (t, v) => db.query(t, v),
    transaction: async (work) => {
      let inserting = false;
      const r = await db.transaction((sql) =>
        work({
          query: (t, v) => {
            if (t.includes("INSERT INTO diagnosis_material_drafts"))
              inserting = true;
            return sql.query(t, v);
          },
        }),
      );
      if (inserting) throw new SqlTransactionCommitUnknownError();
      return r;
    },
  };
  const f = fixture(uncertain),
    result = await f.service.submit(f.p, f.scope, "a", "material-key-1", input);
  expect(result.replayed).toBe(true);
});
it("database guards reject mutation/approval/delete and nonempty rollback", async () => {
  const f = fixture(),
    r = await f.service.submit(f.p, f.scope, "a", "material-key-1", input);
  await expect(
    pool.query(
      "UPDATE diagnosis_material_drafts SET state='APPROVED' WHERE id=$1",
      [r.draft.id],
    ),
  ).rejects.toThrow();
  await expect(
    pool.query("DELETE FROM diagnosis_material_drafts WHERE id=$1", [
      r.draft.id,
    ]),
  ).rejects.toThrow();
  await expect(
    pool.query(
      "DELETE FROM diagnosis_material_draft_audit WHERE tenant_id=$1",
      [f.scope.tenantId],
    ),
  ).rejects.toThrow();
  const rollbackClient = await pool.connect();
  try {
    await expect(
      rollbackClient.query(
        await readFile(
          new URL(
            "../../migrations/rollback/0080_diagnosis_material_drafts.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      ),
    ).rejects.toThrow();
    await rollbackClient.query("ROLLBACK");
  } finally {
    rollbackClient.release();
  }
  expect((await f.service.context(f.p, f.scope, "b")).drafts).toHaveLength(1);
});
it("runtime app wiring captures through actual HTTP boundary using PG", async () => {
  const f = fixture(),
    app = buildApp({
      principalResolver: { resolve: async () => f.p },
      diagnosisMaterialDraftRepository:
        new PostgresDiagnosisMaterialDraftRepository(db),
    });
  try {
    const headers = {
      "x-expected-tenant-id": f.scope.tenantId,
      "x-expected-clinic-id": f.scope.clinicId,
      "x-expected-actor-id": f.p.id,
      "x-tenant-id": f.scope.tenantId,
      "x-clinic-id": f.scope.clinicId,
      "idempotency-key": "material-key-1",
    };
    const r = await app.inject({
      method: "POST",
      url: "/v1/diagnosis-catalog/material-drafts",
      headers,
      payload: input,
    });
    expect(r.statusCode).toBe(200);
    const c = await app.inject({
      method: "GET",
      url: "/v1/diagnosis-catalog/material-drafts",
      headers,
    });
    expect(c.json().drafts[0]?.id).toBe(r.json().draft.id);
  } finally {
    await app.close();
  }
});
it("expired suggested date cannot prevent audited replay of an already saved draft", async () => {
  const f = fixture();
  const original = await f.service.submit(
    f.p,
    f.scope,
    "a",
    "material-key-1",
    input,
  );
  const afterDate = new DiagnosisMaterialDraftService(
    new PostgresDiagnosisMaterialDraftRepository(db),
    () => new Date("2100-01-01T00:00:00Z"),
  );
  const replay = await afterDate.submit(
    f.p,
    f.scope,
    "b",
    "material-key-1",
    input,
  );
  expect(replay.replayed).toBe(true);
  expect(replay.draft.id).toBe(original.draft.id);
});
it("empty-only rollback removes just the new isolated structures", async () => {
  const name = `aci0373_empty_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA ${name}`);
  const empty = new Pool({
    connectionString: process.env.DIAGNOSIS_MATERIAL_TEST_DATABASE_URL,
    options: `-c search_path=${name}`,
    max: 1,
  });
  try {
    await empty.query(
      await readFile(
        new URL(
          "../../migrations/0080_diagnosis_material_drafts.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    await empty.query(
      await readFile(
        new URL(
          "../../migrations/rollback/0080_diagnosis_material_drafts.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(
      (
        await empty.query(
          "SELECT tablename FROM pg_tables WHERE schemaname=$1",
          [name],
        )
      ).rows,
    ).toEqual([]);
  } finally {
    await empty.end();
  }
});
