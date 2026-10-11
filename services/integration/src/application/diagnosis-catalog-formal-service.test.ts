import { expect, it } from "vitest";
import {
  formalFixture,
  scope,
  principal,
  preview,
} from "./diagnosis-catalog-formal.test-fixtures.js";

it.each(["differentRole", "future", "expired"])(
  "blocks %s cosign at both search and selection admission",
  async (mode) => {
    const f = formalFixture();
    f.cosigns.read.mockResolvedValue({
      ...f.cosign,
      ...(mode === "differentRole"
        ? { practitionerRoleReference: "PractitionerRole/SYNTHETIC-other" }
        : mode === "future"
          ? { reviewedAt: new Date(f.now.getTime() + 60000).toISOString() }
          : { validUntil: f.now.toISOString() }),
    });
    await expect(
      f.service.search(principal, scope, "fixture-corr", f.release.id, "K04"),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED" });
    await expect(
      f.service.assertSelection(
        principal,
        scope,
        "fixture-corr",
        f.selection,
        f.code,
        "PractitionerRole/SYNTHETIC-role",
      ),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED" });
  },
);

it("returns a legal official row unchanged with the exact selection later confirmed", async () => {
  const f = formalFixture(),
    result = await f.service.search(
      principal,
      scope,
      "fixture-search",
      f.release.id,
      f.row.mainCode,
    );
  expect(result.entries).toContainEqual({
    ...f.code[0],
    catalogSelection: f.selection,
  });
  expect(result.usableForFormalDiagnosis).toBe(true);
  await expect(
    f.service.assertSelection(
      principal,
      scope,
      "fixture-confirm",
      f.selection,
      f.code,
      "PractitionerRole/SYNTHETIC-role",
    ),
  ).resolves.toBeUndefined();
});
it.each(["tenantId", "clinicId"] as const)(
  "rejects cross-%s before reading",
  async (field) => {
    const f = formalFixture();
    await expect(
      f.service.search(
        principal,
        { ...scope, [field]: "other" },
        "fixture-corr",
        f.release.id,
        "K04",
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(f.repository.read).not.toHaveBeenCalled();
  },
);
it.each([
  "clinicalQualifications",
  "clinicMemberships",
  "roleAssignments",
] as const)("denies missing %s", async (field) => {
  const f = formalFixture();
  await expect(
    f.service.search(
      { ...principal, [field]: [] },
      scope,
      "fixture-corr",
      f.release.id,
      "K04",
    ),
  ).rejects.toMatchObject({ statusCode: 403 });
  expect(f.repository.read).not.toHaveBeenCalled();
});
it.each(["DRAFT", "REJECTED"] as const)("does not admit %s", async (status) => {
  const f = formalFixture();
  f.release.reviewStatus = status;
  await expect(
    f.service.search(principal, scope, "fixture-corr", f.release.id, "K04"),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_CATALOG_NOT_ADMITTED" });
});
it.each(["missing", "expired", "different", "savedMissing"])(
  "blocks %s source-use evidence",
  async (mode) => {
    const f = formalFixture();
    f.uses.read.mockResolvedValue(
      mode === "missing"
        ? undefined
        : mode === "expired"
          ? { ...f.sourceUse, validUntil: "2000-01-01T00:00:00.000Z" }
          : mode === "different"
            ? { ...f.sourceUse, reviewedBy: "another" }
            : f.sourceUse,
    );
    if (mode === "savedMissing")
      f.repository.read = async () => ({
        release: f.release,
        preview,
        sourceUseReceipt: null,
      });
    await expect(
      f.service.search(principal, scope, "fixture-corr", f.release.id, "K04"),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_SOURCE_USE_REQUIRED" });
  },
);
it.each(["missing", "expired", "version"])(
  "blocks %s physician cosign",
  async (mode) => {
    const f = formalFixture();
    f.cosigns.read.mockResolvedValue(
      mode === "missing"
        ? undefined
        : mode === "expired"
          ? { ...f.cosign, validUntil: "2000-01-01T00:00:00.000Z" }
          : { ...f.cosign, releaseVersion: 1 },
    );
    await expect(
      f.service.search(principal, scope, "fixture-corr", f.release.id, "K04"),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED" });
  },
);
it("rejects profile changes after search", async () => {
  const f = formalFixture();
  await f.service.search(
    principal,
    scope,
    "fixture-search",
    f.release.id,
    "K04",
  );
  f.profiles.find.mockResolvedValue({ ...f.profile, version: 4 });
  await expect(
    f.service.assertSelection(
      principal,
      scope,
      "fixture-confirm",
      f.selection,
      f.code,
      "PractitionerRole/SYNTHETIC-role",
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED" });
});
it("rejects an unconfigured clinic and synthetic system despite a cosign", async () => {
  const f = formalFixture();
  f.profiles.find.mockResolvedValue(null as never);
  await expect(
    f.service.search(principal, scope, "fixture-corr", f.release.id, "K04"),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_PROFILE_REQUIRED" });
});
it("does not split compound/additional coding into a formal candidate", async () => {
  const f = formalFixture(),
    row = preview.entries.find(
      (e) => e.mainCode.includes("+") || e.mainCode.includes("*"),
    )!;
  await expect(
    f.service.assertSelection(
      principal,
      scope,
      "fixture-corr",
      { ...f.selection, sourceRow: row.sourceRow },
      [{ system: preview.system, code: row.mainCode, display: row.display }],
      "PractitionerRole/SYNTHETIC-role",
    ),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_CATALOG_SELECTION_CONFLICT" });
});
it("requires all raw code/display/row/version fields to match and no mixed legacy coding", async () => {
  const f = formalFixture();
  for (const codes of [
    [{ ...f.code[0]!, display: "edited" }],
    [{ ...f.code[0]!, code: "K04.0" }],
    [...f.code, { system: "http://hl7.org/fhir/sid/icd-10", code: "I10" }],
  ])
    await expect(
      f.service.assertSelection(
        principal,
        scope,
        "fixture-corr",
        f.selection,
        codes,
        "PractitionerRole/SYNTHETIC-role",
      ),
    ).rejects.toMatchObject({ code: "DIAGNOSIS_CATALOG_SELECTION_CONFLICT" });
});

it("rejects altered pinned preview content before offering formal codes", async () => {
  const f = formalFixture(),
    changed = structuredClone(preview);
  changed.entries[0]!.display = "SYNTHETIC altered";
  f.repository.read = async () => ({
    release: f.release,
    preview: changed,
    sourceUseReceipt: f.sourceUse,
  });
  await expect(
    f.service.search(principal, scope, "fixture-corr", f.release.id, "K04"),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_CATALOG_NOT_ADMITTED" });
});
it("fails closed on a pending clinic-profile change", async () => {
  const f = formalFixture();
  f.profiles.findPendingWrite.mockResolvedValue({ status: "OUTCOME_UNKNOWN" });
  await expect(
    f.service.search(principal, scope, "fixture-corr", f.release.id, "K04"),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_PROFILE_CONFLICT" });
});
