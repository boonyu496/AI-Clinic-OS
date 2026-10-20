import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { InMemoryPlatformDrugReferenceStore } from "../adapters/construction/in-memory-platform-drug-reference-store.js";
import { buildApp } from "../app.js";
import { platformDrugReferenceCatalog } from "../domain/platform-drug-reference-catalog.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";

const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function doctor(clinicId: string): PrincipalResolver {
  const scope = { tenantId: "ten-platform", clinicId };
  const principal: AuthenticatedPrincipal = {
    id: `doctor-${clinicId}`,
    roleAssignments: [{ role: "DOCTOR", ...scope, active: true }],
    clinicMemberships: [{ ...scope, active: true }],
    clinicalQualifications: [{ type: "PHYSICIAN", ...scope, active: true }],
  };
  return { resolve: vi.fn().mockResolvedValue(principal) };
}

describe("platform drug references", () => {
  it("stores 31 identities once and lets two clinics call the same row", async () => {
    const store = new InMemoryPlatformDrugReferenceStore();
    expect(store.list()).toHaveLength(31);
    expect(store.list().every((item) => !("dose" in item))).toBe(true);
    const referenceId = "DRAFT-81005944F111";
    const firstApp = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-a"),
      now: () => new Date("2026-10-20T15:10:00.000Z"),
    });
    const secondApp = buildApp({
      platformDrugReferenceStore: store,
      principalResolver: doctor("cli-b"),
      now: () => new Date("2026-10-20T15:11:00.000Z"),
    });
    apps.push(firstApp, secondApp);
    const first = await firstApp.inject({
      method: "POST",
      url: `/v1/platform-drug-references/${referenceId}/calls`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
      },
      payload: { practitionerId: "pract-a", encounterId: "enc-a" },
    });
    const second = await secondApp.inject({
      method: "POST",
      url: `/v1/platform-drug-references/${referenceId}/calls`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-b",
      },
      payload: { practitionerId: "pract-b", encounterId: "enc-b" },
    });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    const firstBody = first.json();
    const secondBody = second.json();
    expect(firstBody.data.reference.approvalNumber).toBe("国药准字H53020638");
    expect(secondBody.data.reference.referenceId).toBe(referenceId);
    expect(firstBody.data.read.clinicId).toBe("cli-a");
    expect(secondBody.data.read.encounterId).toBe("enc-b");
    expect(store.readCount()).toBe(2);
    expect(store.list()).toHaveLength(31);

    const saved = await firstApp.inject({
      method: "PUT",
      url: `/v1/platform-drug-references/${referenceId}/clinic-regimen`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-a",
      },
      payload: {
        indication: "本诊所适应证",
        dose: "本诊所剂量",
        route: "静脉注射",
      },
    });
    expect(saved.statusCode).toBe(200);
    const hidden = await secondApp.inject({
      method: "GET",
      url: `/v1/platform-drug-references/${referenceId}/clinic-regimen`,
      headers: {
        "x-tenant-id": "ten-platform",
        "x-clinic-id": "cli-b",
      },
    });
    expect(hidden.statusCode).toBe(404);
    expect(store.list().find((item) => item.referenceId === referenceId)).not.toHaveProperty(
      "dose",
    );
  });

  it("keeps the same 31 approval numbers in the database migration", () => {
    const sql = readFileSync(
      new URL("../../migrations/0081_platform_drug_reference.sql", import.meta.url),
      "utf8",
    );
    for (const item of platformDrugReferenceCatalog) {
      expect(sql).toContain(item.approvalNumber);
    }
    expect(sql).not.toContain("patient_id");
    expect(sql).not.toContain("stock_quantity");
  });
});
