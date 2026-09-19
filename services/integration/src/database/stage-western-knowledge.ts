import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { Pool } from "pg";
import {
  importWesternKnowledgeMergedFile,
  isOfficialWesternIdentityPayload,
  parseWesternKnowledgePayload,
  resolveWesternKnowledgeImportAuthority,
  resolveWesternOfficialIdentityImportAuthority,
} from "../domain/knowledge-western-import-entry.js";
import {
  isKnowledgeCatalogUuid,
  isKnowledgeWriteOutcomeUnknownError,
  parseWesternLicensedAllowlist,
  westernKnowledgeLicensedGeneratedBy,
} from "../domain/knowledge-western-ingestion.js";
import type { KnowledgeReferenceCatalogRepository } from "../ports/knowledge-reference-catalog-repository.js";
import { PostgresSqlDatabase } from "./encounter-note-repository.js";
import { PostgresKnowledgeReferenceCatalogRepository } from "./knowledge-reference-catalog-repository.js";

export interface StageWesternKnowledgeCliArgs {
  payload: string;
  correlationId: string;
  releaseId: string;
  auditId: string;
  importedAt: string;
  claimedTenantId?: string;
  claimedClinicId?: string;
  claimedActorId?: string;
}

function readFlag(argv: string[], name: string): string {
  const index = argv.indexOf(name);
  if (index < 0 || !argv[index + 1]) {
    throw new Error(`缺少 ${name}`);
  }
  return argv[index + 1]!;
}

function optionalFlag(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  if (index < 0) return undefined;
  if (!argv[index + 1]) {
    throw new Error(`缺少 ${name}`);
  }
  return argv[index + 1];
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
  if (argv.includes("--actor-role")) {
    throw new Error("KNOWLEDGE_ACTOR_NOT_AUTHORIZED: 命令行角色不得作为授权。");
  }
  const releaseId = readFlag(argv, "--release-id");
  const auditId = readFlag(argv, "--audit-id");
  if (!isKnowledgeCatalogUuid(releaseId) || !isKnowledgeCatalogUuid(auditId)) {
    throw new Error(
      "KNOWLEDGE_ROW_INVALID: releaseId 与 auditId 必须是 UUID。",
    );
  }
  const claimedTenantId = optionalFlag(argv, "--tenant-id");
  const claimedClinicId = optionalFlag(argv, "--clinic-id");
  const claimedActorId = optionalFlag(argv, "--actor-id");
  return {
    payload: readFlag(argv, "--payload"),
    correlationId: readFlag(argv, "--correlation-id"),
    releaseId,
    auditId,
    importedAt: new Date().toISOString(),
    ...(claimedTenantId ? { claimedTenantId } : {}),
    ...(claimedClinicId ? { claimedClinicId } : {}),
    ...(claimedActorId ? { claimedActorId } : {}),
  };
}

export async function stageWesternKnowledgeFromCli(
  args: StageWesternKnowledgeCliArgs,
  env: NodeJS.ProcessEnv = process.env,
  dependencies: {
    repository?: KnowledgeReferenceCatalogRepository;
    readFile?: (payloadPath: string) => Promise<string>;
  } = {},
): Promise<{ ok: boolean; message: string }> {
  const readPayload =
    dependencies.readFile ?? ((payloadPath) => readFile(payloadPath, "utf8"));
  let officialPayload = false;
  let licensedPayload = false;
  try {
    const raw = JSON.parse(await readPayload(args.payload)) as Record<
      string,
      unknown
    >;
    const parsed = parseWesternKnowledgePayload(raw);
    officialPayload = isOfficialWesternIdentityPayload(parsed);
    licensedPayload =
      parsed.generatedBy === westernKnowledgeLicensedGeneratedBy;
  } catch {
    officialPayload = false;
    licensedPayload = false;
  }
  const claimed = {
    ...(args.claimedTenantId ? { claimedTenantId: args.claimedTenantId } : {}),
    ...(args.claimedClinicId ? { claimedClinicId: args.claimedClinicId } : {}),
    ...(args.claimedActorId ? { claimedActorId: args.claimedActorId } : {}),
  };
  const authority = officialPayload
    ? resolveWesternOfficialIdentityImportAuthority({ env, ...claimed })
    : resolveWesternKnowledgeImportAuthority({ env, ...claimed });
  if (!authority.ok) {
    return { ok: false, message: `${authority.code}: ${authority.message}` };
  }
  let repository = dependencies.repository;
  let pool: Pool | undefined;
  if (!repository) {
    const databaseUrl = env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      return {
        ok: false,
        message: "KNOWLEDGE_ROW_INVALID: DATABASE_URL is required to persist.",
      };
    }
    pool = new Pool({ connectionString: databaseUrl });
    repository = new PostgresKnowledgeReferenceCatalogRepository(
      new PostgresSqlDatabase(pool),
    );
  }
  try {
    let licensedAllowlist;
    if (licensedPayload) {
      const allowlistPath =
        env.KNOWLEDGE_WP21_LICENSED_ALLOWLIST_PATH?.trim() ||
        path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          "../../../../tools/knowledge-ingestion/fixtures/wp21-licensed-import-allowlist.json",
        );
      const parsedAllowlist = parseWesternLicensedAllowlist(
        JSON.parse(await readFile(allowlistPath, "utf8")) as unknown,
      );
      if (!parsedAllowlist.ok) {
        return {
          ok: false,
          message: `${parsedAllowlist.code}: ${parsedAllowlist.message}`,
        };
      }
      licensedAllowlist = parsedAllowlist.allowlist;
    }
    const result = await importWesternKnowledgeMergedFile({
      tenantId: authority.tenantId,
      clinicId: authority.clinicId,
      actorId: authority.actorId,
      actorRole: authority.actorRole,
      correlationId: args.correlationId,
      releaseId: args.releaseId,
      auditId: args.auditId,
      importedAt: args.importedAt,
      payloadPath: args.payload,
      readFile: readPayload,
      repository,
      ...(licensedAllowlist ? { licensedAllowlist } : {}),
    });
    if (!result.ok) {
      if (result.code === "KNOWLEDGE_WRITE_OUTCOME_UNKNOWN") {
        return {
          ok: false,
          message: `${result.code}: ${result.message} 请用原 releaseId=${args.releaseId} auditId=${args.auditId} 核对，不要换新键盲重试。`,
        };
      }
      return { ok: false, message: `${result.code}: ${result.message}` };
    }
    return {
      ok: true,
      message: `staged release=${result.release.id} reviewStatus=DRAFT status=STAGED rows=${result.drugs.length}`,
    };
  } catch (error) {
    if (isKnowledgeWriteOutcomeUnknownError(error)) {
      return {
        ok: false,
        message: `KNOWLEDGE_WRITE_OUTCOME_UNKNOWN: ${error.message} 请用原 releaseId=${args.releaseId} auditId=${args.auditId} 核对，不要换新键盲重试。`,
      };
    }
    throw error;
  } finally {
    await pool?.end();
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
    process.stdout.write(`${result.message}\n`);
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
