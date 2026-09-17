import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { z } from "zod";
import { ingestDiagnosisCodeWorkbook } from "../application/diagnosis-code-catalog-application.js";
import { PostgresDiagnosisCodeCatalogRepository } from "../database/diagnosis-code-catalog-repository.js";
import { PostgresSqlDatabase } from "../database/encounter-note-repository.js";

const args = process.argv.slice(2);
function flag(name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  return args[index + 1];
}

const filePath = flag("--file");
if (!filePath) {
  throw new Error(
    "Usage: tsx src/scripts/import-nhc-icd10-clinical-workbook.ts --file <xlsx> [--activate] [--version-label 2.0-2022-summary]",
  );
}

const environment = z
  .object({ DATABASE_URL: z.string().url() })
  .parse({
    DATABASE_URL: flag("--database-url") ?? process.env.DATABASE_URL,
  });

const workbook = await readFile(filePath);
const pool = new Pool({ connectionString: environment.DATABASE_URL });
const repository = new PostgresDiagnosisCodeCatalogRepository(
  new PostgresSqlDatabase(pool),
);
const correlationId = randomUUID();
try {
  const release = await ingestDiagnosisCodeWorkbook({
    repository,
    workbook,
    sourceFilename: path.basename(filePath),
    actorId: "cursor@host",
    correlationId,
    versionLabel: flag("--version-label") ?? "2.0-2022-summary",
  });
  process.stdout.write(
    JSON.stringify(
      {
        imported: {
          id: release.id,
          status: release.status,
          rowCount: release.rowCount,
          contentSha256: release.contentSha256,
          versionLabel: release.versionLabel,
        },
      },
      null,
      2,
    ) + "\n",
  );
  if (args.includes("--activate")) {
    const activated = await repository.activate({
      releaseId: release.id,
      actorId: "cursor@host",
      at: new Date().toISOString(),
      correlationId,
    });
    process.stdout.write(
      JSON.stringify(
        {
          activated: {
            id: activated.id,
            status: activated.status,
            rowCount: activated.rowCount,
          },
        },
        null,
        2,
      ) + "\n",
    );
  }
} finally {
  await pool.end();
}
