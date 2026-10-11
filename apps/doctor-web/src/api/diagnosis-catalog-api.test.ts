import { afterEach, expect, it, vi } from "vitest";
import {
  confirmEncounterCondition,
  listDiagnosisCatalogVersions,
  searchFormalDiagnosisCatalog,
} from "./clinic-api";
import { NHC_DIAGNOSIS_SYSTEM } from "./diagnosis-catalog-contract";
const release = {
  id: "c0f0852e-23a5-4ae8-b27e-97628f6747d2",
  version: 2,
  datasetVersion: "SYNTHETIC-2022",
  sourceSha256: "a".repeat(64),
  previewSha256: "b".repeat(64),
  reviewStatus: "APPROVED" as const,
  status: "STAGED",
  usableForFormalDiagnosis: false,
};
const selection = {
  releaseId: release.id,
  releaseVersion: release.version,
  sourceSha256: release.sourceSha256,
  previewSha256: release.previewSha256,
  datasetVersion: release.datasetVersion,
  medicalProfileVersion: 3,
  sourceRow: 120,
  cosignId: "66b7a460-4a85-4029-87ea-5cb56610ff5c",
};
const code = [
  { system: NHC_DIAGNOSIS_SYSTEM, code: "K04.000", display: "合成测试诊断" },
];
const result = () => ({
  entries: [{ ...code[0], catalogSelection: { ...selection } }],
  releaseId: release.id,
  datasetVersion: release.datasetVersion,
  validUntil: "2099-01-01T00:00:00Z",
  usableForFormalDiagnosis: true,
});
const item = () => ({
  id: "fixture-condition",
  version: "7",
  encounterId: "enc-synthetic",
  clinicalStatus: "active",
  verificationStatus: "confirmed",
  code: code.map((c) => ({ ...c, version: selection.datasetVersion })),
  catalogSelection: { ...selection },
});
function respond(value: unknown) {
  const fetchMock = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify(value), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
afterEach(() => vi.unstubAllGlobals());
it("reads scoped versions and uses only formal-codes with the exact query", async () => {
  respond({ releases: [release], usableForFormalDiagnosis: false });
  expect(await listDiagnosisCatalogVersions()).toEqual([release]);
  const fetchMock = respond(result());
  expect(await searchFormalDiagnosisCatalog(release, "合成 & K04")).toEqual(
    result(),
  );
  expect(fetchMock.mock.calls[0]?.[0]).toContain(
    "/formal-codes?q=%E5%90%88%E6%88%90+%26+K04",
  );
});
it.each([
  null,
  { releases: [], usableForFormalDiagnosis: true },
  {
    releases: [{ ...release, sourceSha256: "invalid" }],
    usableForFormalDiagnosis: false,
  },
])("rejects malformed version responses %j", async (payload) => {
  respond(payload);
  await expect(listDiagnosisCatalogVersions()).rejects.toMatchObject({
    code: "DIAGNOSIS_CATALOG_RESPONSE_UNVERIFIED",
  });
});
it.each([
  "releaseVersion",
  "sourceSha256",
  "previewSha256",
  "datasetVersion",
  "missingSelection",
  "extraSelection",
  "preview",
])("rejects %s in formal search response", async (field) => {
  const data = result();
  if (field === "missingSelection")
    delete (data.entries[0] as Partial<(typeof data.entries)[0]>)
      .catalogSelection;
  else if (field === "extraSelection")
    Object.assign(data.entries[0]!.catalogSelection, { approved: true });
  else if (field === "preview") data.usableForFormalDiagnosis = false;
  else
    Object.assign(data.entries[0]!.catalogSelection, {
      [field]: field === "releaseVersion" ? 4 : "wrong",
    });
  respond(data);
  await expect(
    searchFormalDiagnosisCatalog(release, "K04"),
  ).rejects.toMatchObject({ code: "DIAGNOSIS_CATALOG_RESPONSE_UNVERIFIED" });
});
it("posts full exact selection with the original operation key and verifies same-version readback", async () => {
  const fetchMock = respond({ data: { item: item() } });
  await expect(
    confirmEncounterCondition(
      "enc-synthetic",
      { code, catalogSelection: selection },
      "original-synthetic-key",
    ),
  ).resolves.toMatchObject({ id: "fixture-condition" });
  const init = fetchMock.mock.calls[0]![1];
  expect(JSON.parse(init.body)).toMatchObject({
    code,
    catalogSelection: selection,
  });
  expect(init.headers["Idempotency-Key"]).toBe("original-synthetic-key");
});
it.each([
  "sourceRow",
  "cosignId",
  "releaseVersion",
  "sourceSha256",
  "medicalProfileVersion",
  "missing",
  "codingVersion",
  "display",
])("does not call a %s response a successful confirmation", async (field) => {
  const data = item();
  if (field === "missing")
    delete (data as Partial<typeof data>).catalogSelection;
  else if (field === "codingVersion") data.code[0]!.version = "wrong";
  else if (field === "display") data.code[0]!.display = "wrong";
  else
    Object.assign(data.catalogSelection, {
      [field]: [
        "sourceRow",
        "releaseVersion",
        "medicalProfileVersion",
      ].includes(field)
        ? 999
        : "wrong",
    });
  respond({ data: { item: data } });
  await expect(
    confirmEncounterCondition(
      "enc-synthetic",
      { code, catalogSelection: selection },
      "original-synthetic-key",
    ),
  ).rejects.toMatchObject({
    code: "CLINICAL_CONFIRMATION_RESPONSE_UNVERIFIED",
  });
});
