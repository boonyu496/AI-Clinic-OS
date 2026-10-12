import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import type { ResourceScope } from "../../domain/authorization.js";
import type { SourceUseReceiptProvider } from "../../ports/diagnosis-catalog-release-repository.js";
import { sourceUseReceiptSchema } from "../../domain/diagnosis-catalog-release.js";
import { AppError } from "../../errors.js";

/** Server-managed file, pinned to raw bytes. Request bodies cannot grant source rights. */
export class FileSourceUseReceiptProvider implements SourceUseReceiptProvider {
  constructor(
    private readonly path: string,
    private readonly expectedSha256: string,
  ) {}
  async read(scope: ResourceScope, sourceSha256: string): Promise<unknown> {
    try {
      if (!/^[a-f0-9]{64}$/.test(this.expectedSha256)) throw new Error("pin");
      const handle = await open(this.path, "r");
      let raw: Buffer;
      try {
        const buffer = Buffer.alloc(65537);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        if (bytesRead > 65536) throw new Error("size");
        raw = buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
      if (
        createHash("sha256").update(raw).digest("hex") !== this.expectedSha256
      )
        throw new Error("hash");
      const receipt = sourceUseReceiptSchema.parse(
        JSON.parse(raw.toString("utf8")),
      );
      if (
        receipt.scope.tenantId !== scope.tenantId ||
        receipt.scope.clinicId !== scope.clinicId ||
        receipt.sourceSha256 !== sourceSha256
      )
        return undefined;
      return receipt;
    } catch {
      throw new AppError(
        503,
        "DIAGNOSIS_SOURCE_USE_UNAVAILABLE",
        "目录使用依据不可核验，请联系资料负责人。",
        false,
      );
    }
  }
}
