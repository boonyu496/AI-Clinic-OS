import { expect, it, vi } from "vitest";
import { DiagnosisMaterialDraftService } from "./diagnosis-material-draft-service.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
const scope = { tenantId: "SYNTHETIC-tenant", clinicId: "SYNTHETIC-clinic" };
const principal: AuthenticatedPrincipal = {
  id: "SYNTHETIC-doctor",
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
const input = {
  kind: "PHYSICIAN_SUITABILITY",
  statement: "合成测试内科",
  limitations: "无",
  evidenceLocation: "secure://synthetic/evidence",
  recheckAt: "2099-01-01T00:00:00.000Z",
};
function fixture() {
  const repo = {
    findOperation: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue([]),
    submit: vi.fn().mockResolvedValue({
      draft: { state: "DRAFT_ONLY", usableForFormalDiagnosis: false },
      replayed: false,
    }),
  };
  return { repo, service: new DiagnosisMaterialDraftService(repo) };
}
it("derives actor/source from trusted scope and never creates an approval", async () => {
  const f = fixture();
  const result = await f.service.submit(
    principal,
    scope,
    "corr",
    "material-key-1",
    input,
  );
  expect(result.draft.state).toBe("DRAFT_ONLY");
  expect(f.repo.submit).toHaveBeenCalledWith(
    expect.objectContaining({
      id: principal.id,
      scope,
      practitionerRoleReference: "PractitionerRole/SYNTHETIC-role",
    }),
    input,
  );
});
it.each(["tenantId", "clinicId"] as const)(
  "denies cross %s before I/O",
  async (field) => {
    const f = fixture();
    await expect(
      f.service.submit(
        principal,
        { ...scope, [field]: "other" },
        "corr",
        "material-key-1",
        input,
      ),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_MATERIAL_FORBIDDEN" });
    expect(f.repo.submit).not.toHaveBeenCalled();
  },
);
it.each([
  "admin",
  "nurse",
  "noQualification",
  "wrongScopeRole",
  "invalidRoleReference",
])("cannot delegate physician material to %s", async (mode) => {
  const f = fixture(),
    p = structuredClone(principal);
  if (mode === "admin")
    p.roleAssignments = [{ ...scope, role: "CLINIC_ADMIN", active: true }];
  if (mode === "nurse")
    p.roleAssignments = [{ ...scope, role: "NURSE", active: true }];
  if (mode === "noQualification") p.clinicalQualifications = [];
  if (mode === "wrongScopeRole")
    p.clinicalQualifications = [
      { ...p.clinicalQualifications[0]!, clinicId: "other" },
    ];
  if (mode === "invalidRoleReference")
    p.clinicalQualifications = [
      {
        ...p.clinicalQualifications[0]!,
        practitionerReference: "Practitioner/other",
      },
    ];
  await expect(
    f.service.submit(p, scope, "corr", "material-key-1", input),
  ).rejects.toMatchObject({ statusCode: 403 });
  expect(f.repo.submit).not.toHaveBeenCalled();
});
it.each([
  "actorId",
  "tenantId",
  "state",
  "sourceSha256",
  "usableForFormalDiagnosis",
])("rejects request authority field %s", async (field) => {
  const f = fixture();
  await expect(
    f.service.submit(principal, scope, "corr", "material-key-1", {
      ...input,
      [field]: "APPROVED",
    }),
  ).rejects.toThrow();
  expect(f.repo.submit).not.toHaveBeenCalled();
});
it("admin can capture other draft materials but receives no physician permission", async () => {
  const f = fixture(),
    p = {
      ...principal,
      roleAssignments: [
        { ...scope, role: "CLINIC_ADMIN" as const, active: true },
      ],
      clinicalQualifications: [],
    };
  const c = await f.service.context(p, scope, "corr");
  expect(c.allowedKinds).toEqual(["QUALIFICATION", "SOURCE_USE"]);
  expect(c.usableForFormalDiagnosis).toBe(false);
  await f.service.submit(p, scope, "corr", "material-key-1", {
    ...input,
    kind: "SOURCE_USE",
  });
  expect(f.repo.submit).toHaveBeenCalledOnce();
});
it("rejects elapsed recheck date and empty evidence before storing anything", async () => {
  const f = fixture();
  await expect(
    f.service.submit(principal, scope, "corr", "material-key-1", {
      ...input,
      recheckAt: "2000-01-01T00:00:00.000Z",
    }),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_MATERIAL_RECHECK_REQUIRED" });
  await expect(
    f.service.submit(principal, scope, "corr", "material-key-1", {
      ...input,
      evidenceLocation: " ",
    }),
  ).rejects.toThrow();
  expect(f.repo.submit).not.toHaveBeenCalled();
});
