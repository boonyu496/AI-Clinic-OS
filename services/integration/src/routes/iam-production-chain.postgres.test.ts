import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { PostgresSqlDatabase } from "../database/encounter-note-repository.js";
import { PostgresStaffIdentityLifecycleRepository } from "../database/staff-identity-lifecycle-repository.js";
import { PostgresIdentityDomainRepository } from "../database/identity-domain-repository.js";
import {
  fixture,
  now,
  closeIamScopeApps,
} from "../testing/iam-scope-chain-fixture.js";

// Isolated local synthetic database only; never use application DATABASE_URL.
const connectionString = process.env.IAM_SCOPE_TEST_DATABASE_URL;
if (connectionString) {
  const target = new URL(connectionString);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) ||
    !/^\/clinic_aci0284_[A-Za-z0-9_]+$/.test(target.pathname)
  ) {
    throw new Error(
      "IAM_SCOPE_TEST_DATABASE_URL must name an isolated local clinic_aci0284_* database",
    );
  }
}
const schema = "iam_scope_" + randomUUID().replaceAll("-", "");
const enabled = connectionString ? describe : describe.skip;
enabled("G1-01-B real PostgreSQL with synthetic signed OIDC", () => {
  const pool = new Pool({
    connectionString,
    options: "-c search_path=" + schema,
  });
  const database = new PostgresSqlDatabase(pool);
  const repository = new PostgresStaffIdentityLifecycleRepository(database);
  const identity = new PostgresIdentityDomainRepository(database);
  beforeAll(async () => {
    await pool.query('CREATE SCHEMA "' + schema + '"');
    for (const name of [
      "0007_create_authentication_audit_event.sql",
      "0019_create_staff_identity_lifecycle.sql",
      "0020_enforce_identity_child_scope.sql",
      "0033_staff_session_resume_token.sql",
    ]) {
      await pool.query(
        await readFile(
          new URL("../../migrations/" + name, import.meta.url),
          "utf8",
        ),
      );
    }
  });
  beforeEach(async () => {
    await pool.query(
      "TRUNCATE staff_mfa_totp, staff_session, staff_invitation, identity_qualification_projection, identity_role_assignment, identity_clinic_membership, identity_user, authentication_audit_event CASCADE",
    );
  });
  afterEach(closeIamScopeApps);
  afterAll(async () => {
    await closeIamScopeApps();
    await pool.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    await pool.end();
  });
  async function setup(role: "DOCTOR" | "CLINIC_ADMIN" = "CLINIC_ADMIN") {
    const userId = randomUUID(),
      memberId = randomUUID();
    await pool.query(
      "INSERT INTO identity_user (id,issuer,subject) VALUES ($1,$2,$3)",
      [userId, "https://iam-scope.example.test", "staff-1"],
    );
    await pool.query(
      "INSERT INTO identity_clinic_membership (id,user_id,tenant_id,clinic_id,effective_from) VALUES ($1,$2,'tenant-a','clinic-a',$3)",
      [memberId, userId, now],
    );
    await pool.query(
      "INSERT INTO identity_role_assignment (id,membership_id,tenant_id,clinic_id,role,effective_from) VALUES ($1,$2,'tenant-a','clinic-a',$3,$4)",
      [randomUUID(), memberId, role, now],
    );
    if (role === "DOCTOR")
      await pool.query(
        "INSERT INTO identity_qualification_projection (id,membership_id,tenant_id,clinic_id,qualification_type,practitioner_reference,effective_from) VALUES ($1,$2,'tenant-a','clinic-a','PHYSICIAN','PractitionerRole/synthetic-physician',$3)",
        [randomUUID(), memberId, now],
      );
    return { ...fixture(role, true, { repository, identity }), userId };
  }
  async function auditFault(event: string) {
    // Test-only database trigger: production code has no knowledge of the probe.
    await pool.query(`CREATE FUNCTION fail_selected_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.event_type = '${event}' THEN RAISE EXCEPTION 'synthetic audit fault'; END IF; RETURN NEW; END $$`);
    await pool.query(
      "CREATE TRIGGER selected_audit_fault BEFORE INSERT ON authentication_audit_event FOR EACH ROW EXECUTE FUNCTION fail_selected_audit()",
    );
  }
  async function removeFault() {
    await pool.query(
      "DROP TRIGGER selected_audit_fault ON authentication_audit_event",
    );
    await pool.query("DROP FUNCTION fail_selected_audit()");
  }
  for (const transport of ["bearer", "cookie"] as const) {
    it(
      "B-03 real session logout and original credential denial: " + transport,
      async () => {
        const f = await setup("DOCTOR");
        const s = await f.login();
        const headers =
          transport === "bearer"
            ? f.headers
            : {
                "x-tenant-id": "tenant-a",
                "x-clinic-id": "clinic-a",
                cookie: s.cookie,
              };
        expect(
          (
            await f.app.inject({
              method: "GET",
              url: "/v1/workspaces/doctor",
              headers,
            })
          ).statusCode,
        ).toBe(200);
        expect(
          (
            await f.app.inject({
              method: "POST",
              url: "/v1/staff-identity/sessions/current/revoke",
              headers,
            })
          ).statusCode,
        ).toBe(200);
        const blocked = await f.app.inject({
          method: "GET",
          url: "/v1/workspaces/doctor",
          headers,
        });
        expect(blocked.statusCode).toBe(401);
        expect(blocked.json().error.code).toBe("SESSION_REVOKED");
        expect(
          (
            await pool.query(
              "SELECT revoked_at FROM staff_session WHERE id=$1",
              [s.sessionId],
            )
          ).rows[0].revoked_at,
        ).not.toBeNull();
      },
    );
    it(
      "B-03 upstream database account deactivation blocks original " +
        transport,
      async () => {
        const f = await setup("DOCTOR");
        const s = await f.login();
        const headers =
          transport === "bearer"
            ? f.headers
            : {
                "x-tenant-id": "tenant-a",
                "x-clinic-id": "clinic-a",
                cookie: s.cookie,
              };
        expect(
          (
            await f.app.inject({
              method: "GET",
              url: "/v1/workspaces/doctor",
              headers,
            })
          ).statusCode,
        ).toBe(200);
        // Controlled identity source injection; not presented as an admin UI/API.
        await pool.query(
          "UPDATE identity_user SET status='DEACTIVATED' WHERE id=$1",
          [f.userId],
        );
        expect(
          (
            await f.app.inject({
              method: "GET",
              url: "/v1/workspaces/doctor",
              headers,
            })
          ).statusCode,
        ).toBe(401);
      },
    );
  }
  it("B-02 concurrent actual accepts consume once and return a typed conflict", async () => {
    const f = await setup();
    await f.login();
    const inv = await f.invite();
    const r = await Promise.all(
      [1, 2].map(() =>
        f.app.inject({
          method: "POST",
          url: "/v1/staff-identity/invitations/accept",
          headers: f.headers,
          payload: { token: inv.inviteToken },
        }),
      ),
    );
    expect(r.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM authentication_audit_event WHERE event_type='STAFF_INVITATION_ACCEPTED'",
        )
      ).rows[0].n,
    ).toBe(1);
  });
  it("B-02 real revoke blocks accept and cross-clinic revocation changes nothing", async () => {
    const f = await setup();
    await f.login();
    const inv = await f.invite();
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: "/v1/staff-identity/invitations/" + inv.invitationId + "/revoke",
          headers: { ...f.headers, "x-clinic-id": "clinic-b" },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await pool.query("SELECT status FROM staff_invitation WHERE id=$1", [
          inv.invitationId,
        ])
      ).rows[0].status,
    ).toBe("PENDING");
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: "/v1/staff-identity/invitations/" + inv.invitationId + "/revoke",
          headers: f.headers,
        })
      ).statusCode,
    ).toBe(200);
    const r = await f.app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations/accept",
      headers: f.headers,
      payload: { token: inv.inviteToken },
    });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("INVITATION_REVOKED");
  });
  for (const event of [
    "STAFF_INVITATION_ISSUED",
    "STAFF_INVITATION_ACCEPTED",
    "STAFF_INVITATION_REVOKED",
    "SESSION_REVOKED",
  ]) {
    it("B-06 actual PostgreSQL audit failure rolls back " + event, async () => {
      const f = await setup();
      const s = await f.login();
      const inv =
        event === "STAFF_INVITATION_ISSUED" || event === "SESSION_REVOKED"
          ? undefined
          : await f.invite();
      const url =
        event === "STAFF_INVITATION_ISSUED"
          ? "/v1/staff-identity/invitations"
          : event === "STAFF_INVITATION_ACCEPTED"
            ? "/v1/staff-identity/invitations/accept"
            : event === "STAFF_INVITATION_REVOKED"
              ? "/v1/staff-identity/invitations/" +
                inv!.invitationId +
                "/revoke"
              : "/v1/staff-identity/sessions/current/revoke";
      const payload =
        event === "STAFF_INVITATION_ISSUED"
          ? { email: "new@example.test", role: "NURSE" }
          : event === "STAFF_INVITATION_ACCEPTED"
            ? { token: inv!.inviteToken }
            : undefined;
      await auditFault(event);
      try {
        const r = await f.app.inject({
          method: "POST",
          url,
          headers: f.headers,
          ...(payload ? { payload } : {}),
        });
        expect(r.statusCode).toBe(503);
        expect(r.json().error.code).toBe("AUDIT_WRITE_FAILED");
        expect(
          (
            await pool.query(
              "SELECT count(*)::int AS n FROM authentication_audit_event WHERE event_type=$1",
              [event],
            )
          ).rows[0].n,
        ).toBe(0);
        if (inv)
          expect(
            (
              await pool.query(
                "SELECT status FROM staff_invitation WHERE id=$1",
                [inv.invitationId],
              )
            ).rows[0].status,
          ).toBe("PENDING");
        if (event === "STAFF_INVITATION_ISSUED")
          expect(
            (
              await pool.query(
                "SELECT count(*)::int AS n FROM staff_invitation",
              )
            ).rows[0].n,
          ).toBe(0);
        expect(
          (
            await pool.query(
              "SELECT revoked_at FROM staff_session WHERE id=$1",
              [s.sessionId],
            )
          ).rows[0].revoked_at,
        ).toBeNull();
      } finally {
        await removeFault();
      }
      expect(
        (
          await f.app.inject({
            method: "POST",
            url,
            headers: f.headers,
            ...(payload ? { payload } : {}),
          })
        ).statusCode,
      ).toBe(200);
    });
  }
});
