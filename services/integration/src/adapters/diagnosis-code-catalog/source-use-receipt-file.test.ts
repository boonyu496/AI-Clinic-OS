import { afterEach, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileSourceUseReceiptProvider } from "./source-use-receipt-file.js";
const dirs: string[] = [];
const scope = { tenantId: "tenant-a", clinicId: "clinic-a" };
const receipt = {
  id: randomUUID(),
  scope,
  sourceSha256: "a".repeat(64),
  previewSha256: "b".repeat(64),
  datasetVersion: "fixture-version",
  decision: "APPROVED",
  intendedUse: "INTERNAL_DIAGNOSIS_CODING",
  reviewedBy: "rights-owner",
  reviewedAt: "2026-10-10T10:00:00Z",
  validUntil: "2027-10-10T10:00:00Z",
  evidence: { uri: "secure://fixture/receipt", sha256: "c".repeat(64) },
};
async function setup(raw: string, pin?: string) {
  const dir = await mkdtemp(join(tmpdir(), "aci0367-source-use-"));
  dirs.push(dir);
  const path = join(dir, "receipt.json");
  await writeFile(path, raw);
  return new FileSourceUseReceiptProvider(
    path,
    pin ?? createHash("sha256").update(raw).digest("hex"),
  );
}
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true });
});
it("reads pinned server evidence, rejects another clinic/source", async () => {
  const provider = await setup(JSON.stringify(receipt));
  expect(await provider.read(scope, receipt.sourceSha256)).toEqual(receipt);
  expect(
    await provider.read({ ...scope, clinicId: "other" }, receipt.sourceSha256),
  ).toBeUndefined();
  expect(await provider.read(scope, "d".repeat(64))).toBeUndefined();
});
it.each(["wrong-pin", "oversize", "bad-json", "extra-property"])(
  "fails closed for %s without revealing file data",
  async (mode) => {
    const provider = await setup(
      mode === "oversize"
        ? "x".repeat(65537)
        : mode === "bad-json"
          ? "broken"
          : JSON.stringify({
              ...receipt,
              ...(mode === "extra-property" ? { qualified: true } : {}),
            }),
      mode === "wrong-pin" ? "e".repeat(64) : undefined,
    );
    await expect(
      provider.read(scope, receipt.sourceSha256),
    ).rejects.toMatchObject({
      code: "DIAGNOSIS_SOURCE_USE_UNAVAILABLE",
      statusCode: 503,
    });
  },
);
