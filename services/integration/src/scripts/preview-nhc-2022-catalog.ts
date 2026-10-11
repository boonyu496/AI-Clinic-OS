import {
  openSync,
  closeSync,
  fstatSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { buildNhc2022Preview } from "../adapters/diagnosis-code-catalog/nhc-2022-preview.js";
import { validateDiagnosisCatalogPreview } from "../domain/diagnosis-catalog-preview.js";

// No database, activation option, clinical client or provider is connected here.
try {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      output: { type: "string" },
    },
    strict: true,
  });
  if (!values.input || !values.output)
    throw new Error("DIAGNOSIS_ARGUMENTS_INVALID");
  const fd = openSync(values.input, "r");
  let raw: Buffer;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
      throw new Error("DIAGNOSIS_SOURCE_TOO_LARGE");
    raw = readFileSync(fd);
  } finally {
    closeSync(fd);
  }
  const preview = buildNhc2022Preview(raw);
  const validation = validateDiagnosisCatalogPreview(preview);
  if (!validation.ok) throw new Error(validation.code);
  // Exclusive create protects the previous version, source and symlink targets.
  writeFileSync(values.output, JSON.stringify(preview) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  process.stdout.write(
    JSON.stringify({
      result: "DRAFT_PREVIEW",
      rows: preview.entries.length,
      contentSha256: preview.contentSha256,
      usableForFormalDiagnosis: false,
    }) + "\n",
  );
} catch (error) {
  const message = error instanceof Error ? error.message : "";
  const code =
    (error as NodeJS.ErrnoException)?.code === "EEXIST"
      ? "DIAGNOSIS_OUTPUT_EXISTS"
      : /^DIAGNOSIS_[A-Z_]+$/.test(message)
        ? message
        : "DIAGNOSIS_PREVIEW_FAILED";
  process.stderr.write(JSON.stringify({ error: code }) + "\n");
  process.exitCode = 1;
}
