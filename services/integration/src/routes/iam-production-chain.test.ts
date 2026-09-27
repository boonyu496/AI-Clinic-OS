import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { evaluateAuthorization } from "../domain/authorization.js";
import {
  fixture,
  now,
  closeIamScopeApps,
} from "../testing/iam-scope-chain-fixture.js";
afterEach(closeIamScopeApps);

describe("G1-01-B production adapter HTTP chain (synthetic persistence and discovery)", () => {
  it("B-03 actual administrator revocation blocks subsequent protected requests", async () => {
    const f = fixture("CLINIC_ADMIN");
    const s = await f.login();
    const r = await f.app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions/" + s.sessionId + "/revoke",
      headers: f.headers,
    });
    expect(r.statusCode).toBe(200);
    const denied = await f.app.inject({
      method: "GET",
      url: "/v1/workspaces/clinic-admin",
      headers: f.headers,
    });
    expect(denied.statusCode).toBe(401);
    expect(denied.json().error.code).toBe("SESSION_REVOKED");
  });
  for (const role of [
    "DOCTOR",
    "NURSE",
    "CLINIC_ADMIN",
    "PLATFORM_ADMIN",
  ] as const) {
    it(
      "B-04 real verified principal obeys sign and dispense authority: " + role,
      async () => {
        const f = fixture(role);
        await f.login();
        const principal = await f.principalResolver.resolve({
          headers: f.headers,
          id: "authority-contract",
        });
        expect(
          evaluateAuthorization({
            principal,
            resourceScope: f.scope,
            action: "FORMAL_PRESCRIPTION_SIGN",
          }).outcome,
        ).toBe(role === "DOCTOR" ? "ALLOW" : "DENY");
        expect(
          evaluateAuthorization({
            principal,
            resourceScope: f.scope,
            action: "DISPENSE_VERIFY",
          }).outcome,
        ).toBe(["DOCTOR", "NURSE"].includes(role) ? "ALLOW" : "DENY");
      },
    );
  }
  it("B-04 verified doctor without PHYSICIAN cannot sign", async () => {
    const f = fixture("DOCTOR", false);
    await f.login();
    const principal = await f.principalResolver.resolve({
      headers: f.headers,
      id: "no-qualification",
    });
    expect(
      evaluateAuthorization({
        principal,
        resourceScope: f.scope,
        action: "FORMAL_PRESCRIPTION_SIGN",
      }),
    ).toEqual({ outcome: "DENY", reason: "CLINICAL_QUALIFICATION_REQUIRED" });
  });
  it("B-01 forged caller role cannot change server-owned nurse identity", async () => {
    const f = fixture("NURSE");
    await f.login();
    const r = await f.app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers: { ...f.headers, "x-role": "DOCTOR" },
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });
  for (const role of [
    "DOCTOR",
    "NURSE",
    "CLINIC_ADMIN",
    "PLATFORM_ADMIN",
  ] as const) {
    it(
      "B-01 exact workspace matrix after verified login: " + role,
      async () => {
        const f = fixture(role);
        await f.login();
        for (const workspace of [
          "doctor",
          "nurse",
          "clinic-admin",
          "platform-admin",
        ]) {
          const r = await f.app.inject({
            method: "GET",
            url: "/v1/workspaces/" + workspace,
            headers: f.headers,
          });
          expect(r.statusCode).toBe(
            workspace === role.toLowerCase().replace("_", "-") ? 200 : 403,
          );
        }
        expect(f.authenticationAudit).toHaveBeenCalled();
      },
    );
  }
  it("B-01 physician qualification and forged role cannot authorize doctor shell", async () => {
    const f = fixture("DOCTOR", false);
    await f.login();
    const r = await f.app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers: { ...f.headers, "x-role": "DOCTOR" },
    });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe("WORKSPACE_ACCESS_FORBIDDEN");
  });
  for (const transport of ["bearer", "cookie"] as const) {
    it(
      "B-03 actual self logout blocks same " +
        transport +
        " on protected workspace",
      async () => {
        const f = fixture();
        const session = await f.login();
        const headers =
          transport === "bearer"
            ? f.headers
            : {
                "x-tenant-id": "tenant-a",
                "x-clinic-id": "clinic-a",
                cookie: session.cookie,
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
        expect(f.lifecycle).toContain("SESSION_REVOKED");
      },
    );
    it(
      "B-03 fresh identity read blocks deactivated account with same " +
        transport,
      async () => {
        const f = fixture();
        const session = await f.login();
        const headers =
          transport === "bearer"
            ? f.headers
            : {
                "x-tenant-id": "tenant-a",
                "x-clinic-id": "clinic-a",
                cookie: session.cookie,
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
        f.disable(); // Controlled upstream identity-state injection, not a new admin API.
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
  it("B-03 session is blocked exactly at authoritative expiry", async () => {
    const f = fixture();
    const s = await f.login();
    const row = f.sessions.get(s.sessionId)!;
    row.expiresAt = new Date(now.getTime() + 60_000);
    f.setTime(row.expiresAt);
    const r = await f.app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers: f.headers,
    });
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe("SESSION_EXPIRED");
  });
  for (const field of ["x-tenant-id", "x-clinic-id"] as const) {
    it(
      "B-05 wrong " + field + " cannot reuse bearer or cookie session",
      async () => {
        const f = fixture();
        const s = await f.login();
        for (const h of [
          f.headers,
          {
            "x-tenant-id": "tenant-a",
            "x-clinic-id": "clinic-a",
            cookie: s.cookie,
          },
        ]) {
          expect(
            (
              await f.app.inject({
                method: "GET",
                url: "/v1/workspaces/doctor",
                headers: { ...h, [field]: "other-scope" },
              })
            ).statusCode,
          ).toBe(401);
        }
      },
    );
  }
  it("B-02 accepts invitation once; repeat and concurrent requests cannot consume twice", async () => {
    const f = fixture("CLINIC_ADMIN");
    await f.login();
    const inv = await f.invite();
    const responses = await Promise.all(
      [1, 2].map(() =>
        f.app.inject({
          method: "POST",
          url: "/v1/staff-identity/invitations/accept",
          headers: f.headers,
          payload: { token: inv.inviteToken },
        }),
      ),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(
      f.lifecycle.filter((e) => e === "STAFF_INVITATION_ACCEPTED"),
    ).toHaveLength(1);
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: "/v1/staff-identity/invitations/accept",
          headers: f.headers,
          payload: { token: inv.inviteToken },
        })
      ).statusCode,
    ).toBe(409);
  });
  it("B-02 invitation expires at 72h exactly while verified identity remains valid", async () => {
    const f = fixture("CLINIC_ADMIN");
    await f.login();
    const inv = await f.invite();
    expect(new Date(inv.expiresAt).getTime() - now.getTime()).toBe(
      72 * 3600_000,
    );
    f.setTime(new Date(inv.expiresAt));
    const r = await f.app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations/accept",
      headers: f.refreshHeaders(),
      payload: { token: inv.inviteToken },
    });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("INVITATION_EXPIRED");
  });
  it("B-02 actual invitation revocation prevents acceptance and repeated revocation", async () => {
    const f = fixture("CLINIC_ADMIN");
    await f.login();
    const inv = await f.invite();
    const url =
      "/v1/staff-identity/invitations/" + inv.invitationId + "/revoke";
    expect(
      (await f.app.inject({ method: "POST", url, headers: f.headers }))
        .statusCode,
    ).toBe(200);
    const r = await f.app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations/accept",
      headers: f.headers,
      payload: { token: inv.inviteToken },
    });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe("INVITATION_REVOKED");
    expect(
      (await f.app.inject({ method: "POST", url, headers: f.headers }))
        .statusCode,
    ).toBe(409);
  });
  for (const field of ["x-tenant-id", "x-clinic-id"] as const) {
    it(
      "B-02 cross-scope acceptance returns no invitation: " + field,
      async () => {
        const f = fixture("CLINIC_ADMIN");
        await f.login();
        const inv = await f.invite();
        const r = await f.app.inject({
          method: "POST",
          url: "/v1/staff-identity/invitations/accept",
          headers: { ...f.headers, [field]: "other-scope" },
          payload: { token: inv.inviteToken },
        });
        expect(r.statusCode).toBe(404);
        expect(f.invitations.get(inv.invitationId)!.status).toBe("PENDING");
      },
    );
  }
  for (const role of ["DOCTOR", "NURSE", "PLATFORM_ADMIN"] as const) {
    it("B-02 non-admin cannot revoke invitation: " + role, async () => {
      const f = fixture(role);
      await f.login();
      const r = await f.app.inject({
        method: "POST",
        url: "/v1/staff-identity/invitations/" + randomUUID() + "/revoke",
        headers: f.headers,
      });
      expect(r.statusCode).toBe(403);
      expect(f.reached).not.toContain("STAFF_INVITATION_REVOKED");
    });
  }
  it("B-02 public registration and tokenless acceptance cannot create identities", async () => {
    const f = fixture("CLINIC_ADMIN");
    const r = await f.app.inject({
      method: "POST",
      url: "/v1/staff-identity/register",
      payload: { email: "new@example.test", role: "DOCTOR" },
    });
    expect(r.statusCode).toBe(404);
    expect(
      (
        await f.app.inject({
          method: "POST",
          url: "/v1/staff-identity/invitations/accept",
          headers: f.headers,
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    expect(f.lifecycle).toHaveLength(0);
  });
  it("B-02 revoked inviter cannot issue another invitation", async () => {
    const f = fixture("CLINIC_ADMIN");
    await f.login();
    await f.app.inject({
      method: "POST",
      url: "/v1/staff-identity/sessions/current/revoke",
      headers: f.headers,
    });
    const r = await f.app.inject({
      method: "POST",
      url: "/v1/staff-identity/invitations",
      headers: f.headers,
      payload: { email: "new@example.test", role: "NURSE" },
    });
    expect(r.statusCode).toBe(401);
    expect(f.invitations.size).toBe(0);
  });
  for (const event of [
    "STAFF_INVITATION_ISSUED",
    "STAFF_INVITATION_ACCEPTED",
    "STAFF_INVITATION_REVOKED",
    "SESSION_REVOKED",
  ]) {
    it(
      "B-06 reached lifecycle audit failure preserves state: " + event,
      async () => {
        const f = fixture("CLINIC_ADMIN");
        const s = await f.login();
        const inv =
          event === "STAFF_INVITATION_ISSUED" || event === "SESSION_REVOKED"
            ? undefined
            : await f.invite();
        f.failAudit(event);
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
        const r = await f.app.inject({
          method: "POST",
          url,
          headers: f.headers,
          ...(payload ? { payload } : {}),
        });
        expect(r.statusCode).toBe(503);
        expect(r.json().error.code).toBe("AUDIT_WRITE_FAILED");
        expect(f.reached).toContain(event);
        expect(f.lifecycle).not.toContain(event);
        if (inv)
          expect(f.invitations.get(inv.invitationId)!.status).toBe("PENDING");
        if (event === "STAFF_INVITATION_ISSUED")
          expect(f.invitations.size).toBe(0);
        expect(f.sessions.get(s.sessionId)!.revokedAt).toBeNull();
        f.failAudit();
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
      },
    );
  }
  it("B-06 authentication audit failure returns 503 before protected data", async () => {
    const f = fixture();
    await f.login();
    f.failAuthentication();
    const r = await f.app.inject({
      method: "GET",
      url: "/v1/workspaces/doctor",
      headers: f.headers,
    });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("AUDIT_WRITE_FAILED");
    expect(r.json().data).toBeUndefined();
  });
  it("B-05 production policy rejects unknown actions", async () => {
    const decision = evaluateAuthorization({
      principal: {
        id: "user",
        roleAssignments: [],
        clinicMemberships: [],
        clinicalQualifications: [],
      },
      action: "UNKNOWN_ACTION_VARIANT",
      resourceScope: { tenantId: "tenant-a", clinicId: "clinic-a" },
    });
    expect(decision).toEqual({
      outcome: "DENY",
      reason: "ACTION_NOT_SUPPORTED",
    });
  });
});
