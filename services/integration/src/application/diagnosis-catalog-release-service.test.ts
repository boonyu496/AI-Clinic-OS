import { expect, it, vi } from "vitest";
import { DiagnosisCatalogReleaseService } from "./diagnosis-catalog-release-service.js";
import type { DiagnosisCatalogReleaseRepository } from "../ports/diagnosis-catalog-release-repository.js";
import type { AuthenticatedPrincipal } from "../domain/authorization.js";
const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const principal: AuthenticatedPrincipal = {
  id: "doctor-a",
  roleAssignments: [{ ...scope, role: "DOCTOR", active: true }],
  clinicMemberships: [{ ...scope, active: true }],
  clinicalQualifications: [{ ...scope, type: "PHYSICIAN", active: true }],
};
function setup() {
  const repository: DiagnosisCatalogReleaseRepository = {
    findOperation: vi.fn().mockResolvedValue(undefined),
    stage: vi.fn(),
    list: vi.fn().mockResolvedValue([]),
    read: vi.fn(),
    review: vi.fn(),
  };
  return {
    repository,
    service: new DiagnosisCatalogReleaseService(repository),
  };
}
it.each(["tenantId", "clinicId"] as const)(
  "denies direct application cross-%s before repository access",
  async (field) => {
    const { service, repository } = setup();
    await expect(
      service.list(principal, { ...scope, [field]: "other" }, "corr-a"),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(repository.list).not.toHaveBeenCalled();
  },
);
it("denies a claimed doctor without scoped qualification or membership", async () => {
  const { service, repository } = setup();
  for (const invalid of [
    { ...principal, clinicalQualifications: [] },
    { ...principal, clinicMemberships: [] },
  ])
    await expect(service.list(invalid, scope, "corr-a")).rejects.toMatchObject({
      statusCode: 403,
    });
  expect(repository.list).not.toHaveBeenCalled();
});
it("rejects unpinned bytes and never stages a fabricated workbook", async () => {
  const { service, repository } = setup();
  await expect(
    service.stage(
      principal,
      scope,
      "corr-a",
      "import-key-1",
      Buffer.from("fake"),
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_SOURCE_INVALID" });
  expect(repository.stage).not.toHaveBeenCalled();
});
it("requires human review body and refuses client-supplied evidence", async () => {
  const { service, repository } = setup();
  await expect(
    service.review(
      principal,
      scope,
      "corr-a",
      "review-key-1",
      "90ee57cf-0342-42da-97ed-dd175d10d05c",
      {
        decision: "APPROVE",
        reason: "review",
        expectedVersion: 1,
        sourceUseReceipt: { decision: "APPROVED" },
      },
    ),
  ).rejects.toThrow();
  expect(repository.review).not.toHaveBeenCalled();
});
