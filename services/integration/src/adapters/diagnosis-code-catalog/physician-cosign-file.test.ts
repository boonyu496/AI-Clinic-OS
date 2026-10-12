import { createHash } from "node:crypto";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { FilePhysicianCatalogCosignProvider } from "./physician-cosign-file.js";
import {
  formalFixture,
  scope,
} from "../../application/diagnosis-catalog-formal.test-fixtures.js";

it.each([
  "valid",
  "wrongScope",
  "wrongRelease",
  "wrongPin",
  "modified",
  "oversized",
])("checks server-held raw cosign bytes: %s", async (mode) => {
  const f = formalFixture(),
    dir = await mkdtemp(join(tmpdir(), "aci0369-cosign-")),
    file = join(dir, "SYNTHETIC-NOT-AUTHORIZATION.json");
  const raw = JSON.stringify(
      mode === "oversized"
        ? { ...f.cosign, extra: "x".repeat(65536) }
        : f.cosign,
    ),
    pin = createHash("sha256").update(raw).digest("hex");
  try {
    await writeFile(file, raw);
    const provider = new FilePhysicianCatalogCosignProvider(
      file,
      mode === "wrongPin" ? "a".repeat(64) : pin,
    );
    if (mode === "modified")
      await writeFile(
        file,
        JSON.stringify({ ...f.cosign, reviewedBy: "changed" }),
      );
    const result = provider.read(
      mode === "wrongScope" ? { ...scope, clinicId: "other" } : scope,
      mode === "wrongRelease"
        ? "c7c8d134-66ec-4b23-937a-09828f9b0f5b"
        : f.release.id,
    );
    if (["wrongPin", "modified", "oversized"].includes(mode))
      await expect(result).rejects.toMatchObject({
        code: "DIAGNOSIS_PHYSICIAN_COSIGN_UNAVAILABLE",
      });
    else
      await expect(result).resolves.toEqual(
        mode === "valid" ? f.cosign : undefined,
      );
  } finally {
    await unlink(file);
    await rmdir(dir);
  }
});
