import { describe, expect, it } from "vitest";
import type { SqlExecutor } from "./encounter-note-repository.js";
import { PostgresIdentityDomainRepository } from "./identity-domain-repository.js";
import { principalFromIdentitySnapshot } from "../adapters/construction/identity-domain-principal-resolver.js";
import { evaluateAuthorization } from "../domain/authorization.js";

function repository(displayName: unknown): PostgresIdentityDomainRepository {
  const database: SqlExecutor = {
    async query<Row>(text: string) {
      return {
        rows: text.includes("FROM identity_user")
          ? ([
              {
                id: "staff-a",
                issuer: "https://verified.example.test",
                subject: "subject-a",
                status: "ACTIVE",
                identity_version: 1,
                display_name: displayName,
              },
            ] as Row[])
          : [],
      };
    },
  };
  return new PostgresIdentityDomainRepository(database);
}

describe("identity database display projection", () => {
  it.each(["张医生", "  已审核医师  "])(
    "preserves the reviewed database name %s",
    async (name) => {
      const repo = repository(name);
      expect(
        await repo.findUserByVerifiedIdentity({
          issuer: "https://verified.example.test",
          subject: "subject-a",
        }),
      ).toMatchObject({ displayName: name.trim() });
      expect(await repo.findByUserId({ userId: "staff-a" })).toMatchObject({
        user: { displayName: name.trim() },
      });
    },
  );

  it.each([undefined, null, "", "   ", 42, { name: "自报姓名" }])(
    "does not manufacture a name from %j",
    async (name) => {
      const snapshot = await repository(name).findByUserId({
        userId: "staff-a",
      });
      expect(snapshot?.user).not.toHaveProperty("displayName");
    },
  );

  it("a reviewed name grants no membership, role, or physician qualification", async () => {
    const snapshot = await repository("审核姓名").findByUserId({
      userId: "staff-a",
    });
    const principal = principalFromIdentitySnapshot(snapshot, new Date());
    expect(principal?.displayName).toBe("审核姓名");
    expect(principal?.clinicalQualifications).toEqual([]);
    expect(
      evaluateAuthorization({
        principal: principal!,
        action: "DOCTOR_WORKSPACE_READ",
        resourceScope: { tenantId: "tenant-a", clinicId: "clinic-a" },
      }).outcome,
    ).toBe("DENY");
  });
});
