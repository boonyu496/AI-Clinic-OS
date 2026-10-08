import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Pool, type PoolClient } from "pg";
import { PostgresIdentityDomainRepository } from "./identity-domain-repository.js";
import type { SqlExecutor } from "./encounter-note-repository.js";
import { IdentityDomainPrincipalResolver } from "../adapters/construction/identity-domain-principal-resolver.js";
import { CookieResumePrincipalResolver } from "../adapters/construction/cookie-resume-principal-resolver.js";
import {
  issueStaffSessionResumeToken,
  STAFF_SESSION_COOKIE_NAME,
} from "../domain/staff-session-cookie.js";
import { evaluateAuthorization } from "../domain/authorization.js";
import { AppError } from "../errors.js";
import { buildApp } from "../app.js";
import type { StaffIdentityLifecycleRepository } from "../ports/staff-identity-lifecycle-repository.js";
import {
  syntheticIdentityClock,
  syntheticVerifiedIdentity,
  SyntheticVerifiedIdentityResolver,
} from "../testing/synthetic-identity-fixtures.js";

const databaseUrl = process.env.ACI0319_TEST_DATABASE_URL;
const withPostgres = databaseUrl ? describe : describe.skip;
const userId = "00000000-0000-4000-8000-000000000019";
const membershipId = "00000000-0000-4000-8000-000000000020";
const scope = { tenantId: "controlled-tenant", clinicId: "controlled-clinic" };

withPostgres(
  "W07 real PostgreSQL display projection and session contracts",
  () => {
    let pool: Pool;
    let client: PoolClient;
    let repository: PostgresIdentityDomainRepository;
    const migration = async (name: string) =>
      readFile(new URL(`../../migrations/${name}`, import.meta.url), "utf8");
    const upgrade = () =>
      migration("0077_identity_user_reviewed_display_name.sql");
    beforeAll(async () => {
      pool = new Pool({ connectionString: databaseUrl });
      client = await pool.connect();
      const database: SqlExecutor = {
        query: async <Row>(text, values) => ({
          rows: (await client.query(text, [...values])).rows as Row[],
        }),
      };
      repository = new PostgresIdentityDomainRepository(database);
    });
    beforeEach(async () => {
      // The schema and all fixture writes are isolated in this transaction.
      await client.query("BEGIN");
      const schema = `aci0319_${randomUUID().replaceAll("-", "")}`;
      await client.query(`CREATE SCHEMA ${schema}`);
      await client.query(`SET LOCAL search_path TO ${schema}`);
      await client.query(
        await migration("0019_create_staff_identity_lifecycle.sql"),
      );
      await client.query(
        "INSERT INTO identity_user(id,issuer,subject) VALUES($1,$2,$3)",
        [userId, "https://synthetic-idp.example.test", "synthetic-subject-1"],
      );
      await client.query(
        "INSERT INTO identity_clinic_membership(id,user_id,tenant_id,clinic_id,effective_from) VALUES($1,$2,$3,$4,$5)",
        [
          membershipId,
          userId,
          scope.tenantId,
          scope.clinicId,
          "2026-08-20T00:00:00Z",
        ],
      );
      await client.query(
        "INSERT INTO identity_role_assignment(id,membership_id,tenant_id,clinic_id,role,effective_from) VALUES($1,$2,$3,$4,'DOCTOR',$5)",
        [
          "00000000-0000-4000-8000-000000000021",
          membershipId,
          scope.tenantId,
          scope.clinicId,
          "2026-08-20T00:00:00Z",
        ],
      );
      await client.query(
        "INSERT INTO identity_qualification_projection(id,membership_id,tenant_id,clinic_id,status,qualification_type,practitioner_reference,effective_from) VALUES($1,$2,$3,$4,'ACTIVE','PHYSICIAN','PractitionerRole/controlled-doctor',$5)",
        [
          "00000000-0000-4000-8000-000000000022",
          membershipId,
          scope.tenantId,
          scope.clinicId,
          "2026-08-20T00:00:00Z",
        ],
      );
    });
    // Always undo only this test transaction, including on failures.
    afterAll(async () => {
      if (client) {
        await client.query("ROLLBACK");
        client.release();
      }
      if (pool) await pool.end();
    });

    it("upgrades a fresh schema with null names and preserves rows on replay", async () => {
      try {
        await client.query(await upgrade());
        expect(
          (
            await repository.findByUserId({
              userId,
              at: syntheticIdentityClock,
            })
          )?.user,
        ).not.toHaveProperty("displayName");
        await client.query(
          "UPDATE identity_user SET display_name=$1 WHERE id=$2",
          ["受控已审核医师", userId],
        );
        await client.query(await upgrade());
        expect(
          (
            await repository.findByUserId({
              userId,
              at: syntheticIdentityClock,
            })
          )?.user.displayName,
        ).toBe("受控已审核医师");
        // Application rollback means ignoring the additive column, never dropping legacy names.
        expect(
          (
            await client.query(
              "SELECT display_name FROM identity_user WHERE id=$1",
              [userId],
            )
          ).rows[0].display_name,
        ).toBe("受控已审核医师");
      } finally {
        await client.query("ROLLBACK");
      }
    });

    it("preserves an existing legacy display_name column and reviewed value", async () => {
      try {
        await client.query(
          "ALTER TABLE identity_user ADD COLUMN display_name VARCHAR(128)",
        );
        await client.query(
          "UPDATE identity_user SET display_name=$1 WHERE id=$2",
          ["历史审核姓名", userId],
        );
        await client.query(await upgrade());
        expect(
          await repository.findUserByVerifiedIdentity({
            issuer: "https://synthetic-idp.example.test",
            subject: "synthetic-subject-1",
          }),
        ).toMatchObject({ displayName: "历史审核姓名" });
        expect(
          await repository.findUserByVerifiedIdentity({
            issuer: "https://other.example.test",
            subject: "synthetic-subject-1",
          }),
        ).toBeUndefined();
        expect(
          await repository.findClinicSnapshots({
            scope: { tenantId: "other-tenant", clinicId: scope.clinicId },
            at: syntheticIdentityClock,
          }),
        ).toEqual([]);
      } finally {
        await client.query("ROLLBACK");
      }
    });

    it("carries the database name to protected OIDC and resumed session while denying foreign clinic", async () => {
      let app: ReturnType<typeof buildApp> | undefined;
      try {
        await client.query(await upgrade());
        await client.query(
          "UPDATE identity_user SET display_name=$1 WHERE id=$2",
          ["受控医师", userId],
        );
        const oidc = new IdentityDomainPrincipalResolver(
          new SyntheticVerifiedIdentityResolver(syntheticVerifiedIdentity()),
          repository,
          () => syntheticIdentityClock,
        );
        const verified = await oidc.resolve({
          headers: { "x-display-name": "伪造医生" },
        });
        expect(verified).toMatchObject({
          id: userId,
          displayName: "受控医师",
          clinicalQualifications: [
            { practitionerReference: "PractitionerRole/controlled-doctor" },
          ],
        });
        const token = issueStaffSessionResumeToken();
        const session = {
          id: "controlled-session",
          ...scope,
          subjectId: userId,
          identitySessionHash: "a".repeat(64),
          issuedAt: new Date("2026-08-20T23:00:00Z"),
          expiresAt: new Date("2026-08-21T12:00:00Z"),
          mfaVerifiedAt: null,
          revokedAt: null,
          revokedReason: null,
          revokedBy: null,
        };
        const staff = {
          findSessionByResumeTokenHash: vi.fn(async ({ resumeTokenHash }) =>
            resumeTokenHash === token.tokenHash ? session : undefined,
          ),
        } as unknown as StaffIdentityLifecycleRepository;
        const resumed = new CookieResumePrincipalResolver(
          {
            resolve: async () => {
              throw new AppError(
                401,
                "AUTHENTICATION_REQUIRED",
                "需要有效身份认证。",
              );
            },
          },
          staff,
          repository,
          { mfaEnforcementEnabled: false, clock: () => syntheticIdentityClock },
        );
        const headers = {
          "x-tenant-id": scope.tenantId,
          "x-clinic-id": scope.clinicId,
          cookie: `${STAFF_SESSION_COOKIE_NAME}=${token.token}`,
        };
        app = buildApp({
          principalResolver: resumed,
          staffIdentityRepository: staff,
          now: () => syntheticIdentityClock,
        });
        const response = await app.inject({
          method: "GET",
          url: "/v1/staff-identity/sessions/current",
          headers,
        });
        expect(response.statusCode).toBe(200);
        expect(response.json().data).toMatchObject({
          workspaceRole: "DOCTOR",
          operatorDisplayName: "受控医师",
          ...scope,
        });
        await expect(
          resumed.resolve({
            headers: { ...headers, "x-clinic-id": "foreign-clinic" },
          }),
        ).rejects.toMatchObject({ code: "SESSION_SCOPE_MISMATCH" });
        await client.query(
          "UPDATE identity_qualification_projection SET status='REVOKED'",
        );
        const unqualified = await oidc.resolve({});
        expect(
          evaluateAuthorization({
            principal: unqualified,
            action: "DOCTOR_WORKSPACE_READ",
            resourceScope: scope,
          }).outcome,
        ).toBe("DENY");
        await client.query("UPDATE identity_user SET status='SUSPENDED'");
        await expect(oidc.resolve({})).rejects.toMatchObject({
          code: "AUTHENTICATION_REQUIRED",
        });
      } finally {
        if (app) await app.close();
        await client.query("ROLLBACK");
      }
    });
  },
);
