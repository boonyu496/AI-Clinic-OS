import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  PostgresSqlDatabase,
  type SqlExecutor,
  type TransactionalSqlExecutor,
} from "./encounter-note-repository.js";
import { PostgresStaffIdentityLifecycleRepository } from "./staff-identity-lifecycle-repository.js";
import { PostgresIdentityDomainRepository } from "./identity-domain-repository.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithPostgres = testDatabaseUrl ? describe : describe.skip;

function failIdentityAuditWrites(
  database: TransactionalSqlExecutor,
): TransactionalSqlExecutor {
  return {
    query: (text, values) => database.query(text, values),
    transaction: (work) =>
      database.transaction((transaction) =>
        work({
          query: (text, values) => {
            if (text.includes("INSERT INTO authentication_audit_event")) {
              throw new Error("synthetic audit failure");
            }
            return transaction.query(text, values);
          },
        }),
      ),
  };
}

describe("PostgresStaffIdentityLifecycleRepository session timestamp contract", () => {
  it("persists one authoritative issue time for a TOTP-verified session", async () => {
    const issuedAt = new Date("2026-09-20T13:30:00.000Z");
    let sessionInsert: { text: string; values: readonly unknown[] } | undefined;
    const transaction: SqlExecutor = {
      async query<Row>(text: string, values: readonly unknown[]) {
        if (text.includes("INSERT INTO staff_session")) {
          sessionInsert = { text, values };
          if (!text.includes("issued_at")) {
            throw new Error("issued_at was not explicitly persisted");
          }
          return {
            rows: [
              {
                id: "session-1",
                tenant_id: "tenant-a",
                clinic_id: "clinic-a",
                subject_id: "doctor-1",
                identity_session_hash: "a".repeat(64),
                issued_at: values[6],
                expires_at: values[7],
                mfa_verified_at: values[8],
                revoked_at: null,
                revoked_reason: null,
                revoked_by: null,
              } as Row,
            ],
          };
        }
        return { rows: [] };
      },
    };
    const database: TransactionalSqlExecutor = {
      query: transaction.query,
      transaction: async (work) => work(transaction),
    };
    const repository = new PostgresStaffIdentityLifecycleRepository(database);

    const session = await repository.registerSession({
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      subjectId: "doctor-1",
      identitySessionHash: "a".repeat(64),
      issuedAt,
      expiresAt: new Date("2026-09-20T14:30:00.000Z"),
      mfaVerifiedAt: issuedAt,
      correlationId: "session-timestamp-contract",
    });

    expect(session.issuedAt).toEqual(issuedAt);
    expect(session.mfaVerifiedAt).toEqual(issuedAt);
    expect(sessionInsert?.values[6]).toBe(issuedAt.toISOString());
    expect(sessionInsert?.values[8]).toBe(issuedAt.toISOString());
  });
});

describeWithPostgres(
  "PostgresStaffIdentityLifecycleRepository integration",
  () => {
    const pool = new Pool({ connectionString: testDatabaseUrl });
    const database = new PostgresSqlDatabase(pool);

    beforeEach(async () => {
      await database.query(
        "TRUNCATE staff_mfa_totp, staff_session, staff_invitation, identity_qualification_projection, identity_role_assignment, identity_clinic_membership, identity_user, authentication_audit_event CASCADE",
        [],
      );
    });

    afterAll(async () => {
      await pool.end();
    });

    it("rolls back an invitation when its audit event cannot be written", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(
        failIdentityAuditWrites(database),
      );

      await expect(
        repository.issueInvitation({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          email: "nurse@example.test",
          role: "NURSE",
          invitationTokenHash: "a".repeat(64),
          invitedBy: "admin-1",
          expiresAt: new Date("2026-08-24T00:00:00.000Z"),
          correlationId: "audit-rollback-1",
        }),
      ).rejects.toMatchObject({ name: "StaffIdentityAuditWriteError" });

      await expect(
        repository.findInvitationByTokenHash({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          tokenHash: "a".repeat(64),
        }),
      ).resolves.toBeUndefined();
    });

    it("provisions a server-owned identity from a verified OIDC subject when an invitation is accepted", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(database);
      const invitation = await repository.issueInvitation({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        email: "doctor@example.test",
        role: "DOCTOR",
        invitationTokenHash: "b".repeat(64),
        invitedBy: "admin-1",
        expiresAt: new Date("2026-08-24T00:00:00.000Z"),
        correlationId: "invite-issue-2",
      });

      await expect(
        repository.findInvitationByTokenHash({
          tenantId: "tenant-a",
          clinicId: "clinic-b",
          tokenHash: "b".repeat(64),
        }),
      ).resolves.toBeUndefined();

      await repository.acceptInvitation({
        invitationId: invitation.id,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        issuer: "https://idp.example.test",
        subject: "new-doctor-subject",
        acceptedAt: new Date("2026-08-23T08:00:00.000Z"),
        correlationId: "invite-accept-2",
      });

      const identity = await new PostgresIdentityDomainRepository(
        database,
      ).findByVerifiedIdentity({
        issuer: "https://idp.example.test",
        subject: "new-doctor-subject",
        at: new Date("2026-08-23T08:00:01.000Z"),
      });

      expect(identity).toMatchObject({
        user: { status: "ACTIVE" },
        clinicMemberships: [
          { tenantId: "tenant-a", clinicId: "clinic-a", status: "ACTIVE" },
        ],
        roleAssignments: [
          {
            tenantId: "tenant-a",
            clinicId: "clinic-a",
            role: "DOCTOR",
            status: "ACTIVE",
          },
        ],
        qualificationProjections: [],
      });
    });

    it("keeps clinic snapshot reads scoped to exactly one tenant and clinic", async () => {
      const lifecycle = new PostgresStaffIdentityLifecycleRepository(database);
      const invitation = await lifecycle.issueInvitation({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        email: "admin@example.test",
        role: "CLINIC_ADMIN",
        invitationTokenHash: "d".repeat(64),
        invitedBy: "admin-0",
        expiresAt: new Date("2026-08-24T00:00:00.000Z"),
        correlationId: "scope-invite-1",
      });
      const accepted = await lifecycle.acceptInvitation({
        invitationId: invitation.id,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        issuer: "https://idp.example.test",
        subject: "multi-clinic-subject",
        acceptedAt: new Date("2026-08-23T08:00:00.000Z"),
        correlationId: "scope-accept-1",
      });
      await database.query(
        `INSERT INTO identity_clinic_membership (
           id, user_id, tenant_id, clinic_id, effective_from
         ) VALUES ($1, $2, 'tenant-a', 'clinic-b', $3)`,
        [
          "00000000-0000-4000-8000-0000000000b1",
          accepted.userId,
          "2026-08-23T08:00:00.000Z",
        ],
      );
      await database.query(
        `INSERT INTO identity_role_assignment (
           id, membership_id, tenant_id, clinic_id, role, effective_from
         ) VALUES ($1, $2, 'tenant-a', 'clinic-b', 'NURSE', $3)`,
        [
          "00000000-0000-4000-8000-0000000000b2",
          "00000000-0000-4000-8000-0000000000b1",
          "2026-08-23T08:00:00.000Z",
        ],
      );

      const snapshots = await new PostgresIdentityDomainRepository(
        database,
      ).findClinicSnapshots({
        scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
        at: new Date("2026-08-23T08:00:01.000Z"),
      });

      expect(snapshots).toHaveLength(1);
      expect(snapshots[0]?.clinicMemberships).toEqual([
        expect.objectContaining({ tenantId: "tenant-a", clinicId: "clinic-a" }),
      ]);
      expect(snapshots[0]?.roleAssignments).toEqual([
        expect.objectContaining({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          role: "CLINIC_ADMIN",
        }),
      ]);
    });

    it("rejects a role assignment whose scope differs from its membership", async () => {
      await database.query(
        `INSERT INTO identity_user (id, issuer, subject)
         VALUES ($1, $2, $3)`,
        [
          "00000000-0000-4000-8000-0000000000c1",
          "https://idp.example.test",
          "scope-constraint-user",
        ],
      );
      await database.query(
        `INSERT INTO identity_clinic_membership (
           id, user_id, tenant_id, clinic_id
         ) VALUES ($1, $2, 'tenant-a', 'clinic-a')`,
        [
          "00000000-0000-4000-8000-0000000000c2",
          "00000000-0000-4000-8000-0000000000c1",
        ],
      );

      await expect(
        database.query(
          `INSERT INTO identity_role_assignment (
             id, membership_id, tenant_id, clinic_id, role
           ) VALUES ($1, $2, 'tenant-a', 'clinic-b', 'NURSE')`,
          [
            "00000000-0000-4000-8000-0000000000c3",
            "00000000-0000-4000-8000-0000000000c2",
          ],
        ),
      ).rejects.toMatchObject({ code: "23503" });
    });

    it("rejects a qualification whose scope differs from its membership", async () => {
      await database.query(
        `INSERT INTO identity_user (id, issuer, subject)
         VALUES ($1, $2, $3)`,
        [
          "00000000-0000-4000-8000-0000000000d1",
          "https://idp.example.test",
          "qualification-scope-constraint-user",
        ],
      );
      await database.query(
        `INSERT INTO identity_clinic_membership (
           id, user_id, tenant_id, clinic_id
         ) VALUES ($1, $2, 'tenant-a', 'clinic-a')`,
        [
          "00000000-0000-4000-8000-0000000000d2",
          "00000000-0000-4000-8000-0000000000d1",
        ],
      );

      await expect(
        database.query(
          `INSERT INTO identity_qualification_projection (
             id, membership_id, tenant_id, clinic_id,
             qualification_type, practitioner_reference
           ) VALUES ($1, $2, 'tenant-a', 'clinic-b', 'PHYSICIAN', $3)`,
          [
            "00000000-0000-4000-8000-0000000000d3",
            "00000000-0000-4000-8000-0000000000d2",
            "Practitioner/synthetic-doctor",
          ],
        ),
      ).rejects.toMatchObject({ code: "23503" });
    });

    it("rolls back a pending TOTP enrollment when its audit event cannot be written", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(
        failIdentityAuditWrites(database),
      );

      await expect(
        repository.startTotpEnrollment({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
          sealedSecret: {
            ciphertext: Buffer.from("ciphertext"),
            iv: Buffer.alloc(12, 1),
            authTag: Buffer.alloc(16, 2),
          },
          correlationId: "totp-start-1",
        }),
      ).rejects.toMatchObject({ name: "StaffIdentityAuditWriteError" });

      await expect(
        repository.findPendingTotpEnrollment({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
        }),
      ).resolves.toBeUndefined();
    });

    it("rolls back session registration when its audit event cannot be written", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(
        failIdentityAuditWrites(database),
      );

      await expect(
        repository.registerSession({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
          identitySessionHash: "e".repeat(64),
          issuedAt: new Date("2026-08-23T08:00:00.000Z"),
          expiresAt: new Date("2026-08-23T12:00:00.000Z"),
          mfaVerifiedAt: null,
          correlationId: "session-register-rollback",
        }),
      ).rejects.toMatchObject({ name: "StaffIdentityAuditWriteError" });

      await expect(
        repository.findSessionByIdentitySessionHash({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          identitySessionHash: "e".repeat(64),
        }),
      ).resolves.toBeUndefined();
      const audits = await database.query<{ count: number }>(
        `SELECT COUNT(*)::integer AS count
         FROM authentication_audit_event WHERE correlation_id = $1`,
        ["session-register-rollback"],
      );
      expect(audits.rows[0]?.count).toBe(0);
    });

    it("rolls back session revocation when its audit event cannot be written", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(database);
      const session = await repository.registerSession({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        identitySessionHash: "f".repeat(64),
        issuedAt: new Date("2026-08-23T08:00:00.000Z"),
        expiresAt: new Date("2026-08-23T12:00:00.000Z"),
        mfaVerifiedAt: null,
        correlationId: "session-register-before-revoke-rollback",
      });
      const auditFailingRepository =
        new PostgresStaffIdentityLifecycleRepository(
          failIdentityAuditWrites(database),
        );

      await expect(
        auditFailingRepository.revokeSessionWithAudit({
          sessionId: session.id,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          revokedAt: new Date("2026-08-23T09:00:00.000Z"),
          reason: "ADMIN_REVOKED",
          revokedBy: "admin-1",
          correlationId: "session-revoke-rollback",
        }),
      ).rejects.toMatchObject({ name: "StaffIdentityAuditWriteError" });

      await expect(
        repository.findSessionById({
          id: session.id,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
        }),
      ).resolves.toMatchObject({ revokedAt: null, revokedReason: null });
      const audits = await database.query<{ count: number }>(
        `SELECT COUNT(*)::integer AS count
         FROM authentication_audit_event WHERE correlation_id = $1`,
        ["session-revoke-rollback"],
      );
      expect(audits.rows[0]?.count).toBe(0);
    });

    it("rolls back TOTP confirmation when its audit event cannot be written", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(database);
      const enrollment = await repository.startTotpEnrollment({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        sealedSecret: {
          ciphertext: Buffer.from("sealed-before-confirmation"),
          iv: Buffer.alloc(12, 7),
          authTag: Buffer.alloc(16, 8),
        },
        correlationId: "totp-start-before-confirm-rollback",
      });
      const auditFailingRepository =
        new PostgresStaffIdentityLifecycleRepository(
          failIdentityAuditWrites(database),
        );

      await expect(
        auditFailingRepository.confirmTotpEnrollmentWithAudit({
          enrollmentId: enrollment.id,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
          confirmedAt: new Date("2026-08-23T09:00:00.000Z"),
          correlationId: "totp-confirm-rollback",
        }),
      ).rejects.toMatchObject({ name: "StaffIdentityAuditWriteError" });

      await expect(
        repository.findPendingTotpEnrollment({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
        }),
      ).resolves.toMatchObject({
        id: enrollment.id,
        status: "PENDING_CONFIRMATION",
        confirmedAt: null,
      });
      await expect(
        repository.findConfirmedTotpEnrollment({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
        }),
      ).resolves.toBeUndefined();
      const audits = await database.query<{ count: number }>(
        `SELECT COUNT(*)::integer AS count
         FROM authentication_audit_event WHERE correlation_id = $1`,
        ["totp-confirm-rollback"],
      );
      expect(audits.rows[0]?.count).toBe(0);
    });

    it("registers and revokes an OIDC-bound session with append-only audit evidence", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(database);
      const session = await repository.registerSession({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        identitySessionHash: "c".repeat(64),
        issuedAt: new Date("2026-08-23T08:00:00.000Z"),
        expiresAt: new Date("2026-08-23T12:00:00.000Z"),
        mfaVerifiedAt: new Date("2026-08-23T08:00:00.000Z"),
        correlationId: "session-register-1",
      });

      await expect(
        repository.findSessionByIdentitySessionHash({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          identitySessionHash: "c".repeat(64),
        }),
      ).resolves.toMatchObject({
        id: session.id,
        mfaVerifiedAt: new Date("2026-08-23T08:00:00.000Z"),
        revokedAt: null,
      });
      await expect(
        repository.findSessionById({
          id: session.id,
          tenantId: "tenant-a",
          clinicId: "clinic-b",
        }),
      ).resolves.toBeUndefined();

      await repository.revokeSessionWithAudit({
        sessionId: session.id,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        revokedAt: new Date("2026-08-23T09:00:00.000Z"),
        reason: "ADMIN_REVOKED",
        revokedBy: "admin-1",
        correlationId: "session-revoke-1",
      });

      await expect(
        repository.findSessionById({
          id: session.id,
          tenantId: "tenant-a",
          clinicId: "clinic-a",
        }),
      ).resolves.toMatchObject({
        revokedReason: "ADMIN_REVOKED",
        revokedBy: "admin-1",
      });
      const audits = await database.query<{ event_type: string }>(
        `SELECT event_type FROM authentication_audit_event
         WHERE correlation_id IN ($1, $2) ORDER BY event_type`,
        ["session-register-1", "session-revoke-1"],
      );
      expect(audits.rows.map((row) => row.event_type)).toEqual([
        "SESSION_ISSUED",
        "SESSION_REVOKED",
      ]);
    });

    it("persists only sealed TOTP material and confirms the enrollment with audit evidence", async () => {
      const repository = new PostgresStaffIdentityLifecycleRepository(database);
      const enrollment = await repository.startTotpEnrollment({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        sealedSecret: {
          ciphertext: Buffer.from("sealed-ciphertext"),
          iv: Buffer.alloc(12, 3),
          authTag: Buffer.alloc(16, 4),
        },
        correlationId: "totp-start-2",
      });
      await repository.confirmTotpEnrollmentWithAudit({
        enrollmentId: enrollment.id,
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        confirmedAt: new Date("2026-08-23T09:00:00.000Z"),
        correlationId: "totp-confirm-2",
      });

      await expect(
        repository.findConfirmedTotpEnrollment({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
        }),
      ).resolves.toMatchObject({ status: "CONFIRMED" });
      await repository.startTotpEnrollment({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        subjectId: "doctor-1",
        sealedSecret: {
          ciphertext: Buffer.from("replacement-ciphertext"),
          iv: Buffer.alloc(12, 5),
          authTag: Buffer.alloc(16, 6),
        },
        correlationId: "totp-reenroll-2",
      });
      await expect(
        repository.findConfirmedTotpEnrollment({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
        }),
      ).resolves.toMatchObject({ id: enrollment.id, status: "CONFIRMED" });
      await expect(
        repository.findPendingTotpEnrollment({
          tenantId: "tenant-a",
          clinicId: "clinic-a",
          subjectId: "doctor-1",
        }),
      ).resolves.toMatchObject({ status: "PENDING_CONFIRMATION" });
      const stored = await database.query<{
        secret_ciphertext: Buffer;
        secret_iv: Buffer;
        secret_auth_tag: Buffer;
      }>(
        `SELECT secret_ciphertext, secret_iv, secret_auth_tag
         FROM staff_mfa_totp WHERE id = $1`,
        [enrollment.id],
      );
      expect(stored.rows[0]?.secret_ciphertext.toString()).toBe(
        "sealed-ciphertext",
      );
      expect(stored.rows[0]?.secret_iv).toHaveLength(12);
      expect(stored.rows[0]?.secret_auth_tag).toHaveLength(16);
      const audits = await database.query<{ event_type: string }>(
        `SELECT event_type FROM authentication_audit_event
         WHERE correlation_id IN ($1, $2) ORDER BY event_type`,
        ["totp-start-2", "totp-confirm-2"],
      );
      expect(audits.rows.map((row) => row.event_type)).toEqual([
        "MFA_TOTP_CONFIRMED",
        "MFA_TOTP_ENROLLMENT_STARTED",
      ]);
    });
  },
);
