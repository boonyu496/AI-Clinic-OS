import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { Pool } from "pg";
import { importWesternKnowledgeMergedFile } from "../domain/knowledge-western-import-entry.js";
import { PostgresSqlDatabase } from "./encounter-note-repository.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "./knowledge-reference-catalog-repository.js";

export interface StageWesternKnowledgeCliArgs {
  payload: string;
  tenantId: string;
  clinicId: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  importedAt: string;
}

function readFlag(argv: string[], name: string): string {
  const index = argv.indexOf(name);
  if (index < 0 || !argv[index + 1]) {
    throw new Error(`缺少 ${name}`);
  }
  return argv[index + 1]!;
}

export function parseStageWesternKnowledgeArgs(
  argv: string[],
): StageWesternKnowledgeCliArgs {
  if (
    argv.includes("--live-nmpa") ||
    argv.includes("--live-nedl-pdf") ||
    argv.includes("--clone-yuanyanyao")
  ) {
    throw new Error("KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED");
  }
  return {
    payload: readFlag(argv, "--payload"),
    tenantId: readFlag(argv, "--tenant-id"),
    clinicId: readFlag(argv, "--clinic-id"),
    actorId: readFlag(argv, "--actor-id"),
    actorRole: readFlag(argv, "--actor-role"),
    correlationId: readFlag(argv, "--correlation-id"),
    releaseId: readFlag(argv, "--release-id"),
    auditId: readFlag(argv, "--audit-id"),
    importedAt: new Date().toISOString(),
  };
}

export async function stageWesternKnowledgeFromCli(
  args: StageWesternKnowledgeCliArgs,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ ok: boolean; message: string }> {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    return {
      ok: false,
      message: "KNOWLEDGE_ROW_INVALID: DATABASE_URL is required to persist.",
    };
  }
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const repository = new PostgresKnowledgeReferenceCatalogRepository(
      new PostgresSqlDatabase(pool),
    );
    const result = await importWesternKnowledgeMergedFile({
      tenantId: args.tenantId,
      clinicId: args.clinicId,
      actorId: args.actorId,
      actorRole: args.actorRole,
      correlationId: args.correlationId,
      releaseId: args.releaseId,
      auditId: args.auditId,
      importedAt: args.importedAt,
      payloadPath: args.payload,
      readFile: (payloadPath) => readFile(payloadPath, "utf8"),
      repository,
    });
    if (!result.ok) {
      return { ok: false, message: `${result.code}: ${result.message}` };
    }
    return {
      ok: true,
      message: `staged release=${result.release.id} reviewStatus=DRAFT status=STAGED rows=${result.drugs.length}`,
    };
  } finally {
    await pool.end();
  }
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  try {
    const result = await stageWesternKnowledgeFromCli(
      parseStageWesternKnowledgeArgs(argv),
    );
    if (!result.ok) {
      console.error(result.message);
      return 2;
    }
    console.log(result.message);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
}

const invoked = process.argv[1]
  ? import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  : false;
if (invoked) {
  void main().then((code) => {
    process.exit(code);
  });
}
