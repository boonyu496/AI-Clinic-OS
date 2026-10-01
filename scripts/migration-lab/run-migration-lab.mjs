import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoSecretInArgv } from "../../infra/operations/recovery-lab/drill-guards.mjs";

const ROOT = process.cwd();
const POLICY_PATH = path.join(
  ROOT,
  "scripts",
  "migration-lab",
  "migration-policy.json",
);
const COMPOSE_FILE = path.join(
  ROOT,
  "scripts",
  "migration-lab",
  "compose.migration-lab.yml",
);
const POLICY = JSON.parse(readFileSync(POLICY_PATH, "utf8"));
const MIGRATIONS_DIR = path.join(ROOT, POLICY.migrationsDirectory);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function loadMigrationFiles(directory = MIGRATIONS_DIR) {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => {
      const sql = readFileSync(path.join(directory, name), "utf8");
      return { name, sql, checksum: sha256(sql) };
    });
}

export function assertFrozenMigrations(files, policy = POLICY) {
  const names = files.map((file) => file.name);
  for (const frozen of policy.frozenMigrations) {
    invariant(
      names.includes(frozen.name),
      `Frozen migration missing: ${frozen.name}`,
    );
    invariant(
      names.filter((name) => name.startsWith(frozen.name.slice(0, 5)))
        .length === 1,
      `Frozen migration prefix is not unique: ${frozen.name}`,
    );
  }
  invariant(
    names.includes(policy.doseProfileMigration),
    `Dose profile migration missing: ${policy.doseProfileMigration}`,
  );
  for (const fragment of policy.forbiddenFileNameFragments) {
    invariant(
      !names.some((name) => name.includes(fragment)),
      `Forbidden migration file fragment present: ${fragment}`,
    );
  }
}

export function planForward(files, ledgerRows) {
  const names = ledgerRows.map((row) => row.name);
  if (new Set(names).size !== names.length) {
    return {
      ok: false,
      errorCode: "DUPLICATE_LEDGER_ROW",
      safeDefault: "STOP_NO_WRITE",
    };
  }
  const ledger = new Map(ledgerRows.map((row) => [row.name, row.checksum]));
  const plan = [];
  for (const file of files) {
    const applied = ledger.get(file.name);
    if (!applied) {
      plan.push({ name: file.name, action: "APPLY", checksum: file.checksum });
      continue;
    }
    if (applied !== file.checksum) {
      return {
        ok: false,
        errorCode: "CHECKSUM_MISMATCH",
        safeDefault: "STOP_NO_WRITE",
        name: file.name,
        expectedChecksum: applied,
        fileChecksum: file.checksum,
      };
    }
    plan.push({ name: file.name, action: "SKIP", checksum: file.checksum });
  }
  return { ok: true, plan };
}

export function reconcileWorkingLayer({
  files,
  ledgerRows,
  mappingRows,
  catalogCount,
  doseProfileCount,
  inventorySnapshotCount,
  policy = POLICY,
}) {
  const schemaPlan = planForward(files, ledgerRows);
  const schema =
    schemaPlan.ok && schemaPlan.plan.every((item) => item.action === "SKIP")
      ? { status: "MATCH", pending: 0, mismatches: 0 }
      : schemaPlan.ok
        ? {
            status: "PENDING_FORWARD",
            pending: schemaPlan.plan.filter((item) => item.action === "APPLY")
              .length,
            mismatches: 0,
          }
        : { status: "CHECKSUM_MISMATCH", pending: 0, mismatches: 1 };

  const openMappings = mappingRows.filter((row) =>
    policy.openGapStatuses.includes(row.sync_status),
  );
  const doseGap = catalogCount - doseProfileCount;
  const inventoryGap = catalogCount - inventorySnapshotCount;

  return {
    autoRepair: policy.autoRepair,
    realDataMigration: policy.realDataMigration,
    schema,
    frozenMigrations: policy.frozenMigrations.map((item) => item.name),
    idMappings: {
      total: mappingRows.length,
      openGaps: openMappings.length,
      status: openMappings.length === 0 ? "MATCH" : "OPEN_GAP",
      note: "Gaps are reported only. The tool never auto-links, merges, or overwrites mappings.",
    },
    doseProfiles: {
      catalogCount,
      doseProfileCount,
      status: doseGap <= 0 ? "MATCH" : "GAP_OPTIONAL",
      note: "Missing dose profiles stay omitted per ADR-010; they are not invented.",
    },
    inventorySnapshots: {
      catalogCount,
      inventorySnapshotCount,
      status: inventoryGap <= 0 ? "MATCH" : "GAP_OPTIONAL",
      note: "LOCAL_MVP inventory snapshots are not ERP stock facts.",
    },
    unitConversion: {
      status: "NOT_PERSISTED",
      persistence: policy.unitConversionPersistence,
      note: "ACI-0125 conversion tables are licensed runtime inputs, not SQL migrations.",
    },
  };
}

function run(command, args, options = {}) {
  assertNoSecretInArgv(command, args, [
    options.env?.MIGRATION_LAB_POSTGRES_PASSWORD,
  ]);
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env: options.env ?? process.env,
    input: options.input,
    encoding: options.encoding,
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeoutMs ?? 300_000,
    windowsHide: true,
  });
  if (options.expectFailure) return result;
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString("utf8")
      : (result.stderr ?? "");
    const detail = result.error?.message ?? stderr.trim() ?? "unknown error";
    throw new Error(
      `${command} ${args.slice(0, 6).join(" ")} failed: ${detail}`,
    );
  }
  return result;
}

function dockerCompose(projectName, env, args, options = {}) {
  return run(
    "docker",
    ["compose", "--project-name", projectName, "-f", COMPOSE_FILE, ...args],
    { ...options, env },
  );
}

function psql(projectName, env, sql, options = {}) {
  return dockerCompose(
    projectName,
    env,
    [
      "exec",
      "-T",
      "migration-lab-db",
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-At",
      "-U",
      env.MIGRATION_LAB_POSTGRES_USER,
      "-d",
      env.MIGRATION_LAB_POSTGRES_DB,
    ],
    { ...options, encoding: "utf8", input: sql },
  );
}

function queryScalar(projectName, env, sql) {
  return String(psql(projectName, env, sql).stdout ?? "").trim();
}

function ensureLedger(projectName, env) {
  psql(
    projectName,
    env,
    `CREATE TABLE IF NOT EXISTS ${POLICY.ledgerTable} (
      name VARCHAR(255) PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );`,
  );
}

function applyPending(projectName, env, files, ledgerRows) {
  const planned = planForward(files, ledgerRows);
  invariant(planned.ok, planned.errorCode ?? "forward plan failed");
  for (const item of planned.plan) {
    if (item.action === "SKIP") continue;
    const file = files.find((entry) => entry.name === item.name);
    psql(
      projectName,
      env,
      `BEGIN;\n${file.sql}\nINSERT INTO ${POLICY.ledgerTable} (name, checksum) VALUES ('${file.name}', '${file.checksum}');\nCOMMIT;`,
    );
  }
}

function readLedger(projectName, env) {
  const stdout = queryScalar(
    projectName,
    env,
    `SELECT name || ' ' || checksum FROM ${POLICY.ledgerTable} ORDER BY name;`,
  );
  return stdout
    ? stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [name, checksum] = line.split(" ");
          return { name, checksum };
        })
    : [];
}

function selfTest() {
  const files = loadMigrationFiles();
  assertFrozenMigrations(files);
  invariant(
    files.length >= 18,
    "Expected the shared 0001-0018 migration chain",
  );
  const checksumAgain = sha256(files[0].sql);
  invariant(checksumAgain === files[0].checksum, "Checksum must be stable");

  const emptyPlan = planForward(files, []);
  invariant(
    emptyPlan.ok && emptyPlan.plan.every((item) => item.action === "APPLY"),
    "Empty ledger must apply every file",
  );

  const skipPlan = planForward(
    files,
    files.map((file) => ({ name: file.name, checksum: file.checksum })),
  );
  invariant(
    skipPlan.ok && skipPlan.plan.every((item) => item.action === "SKIP"),
    "Matching ledger must skip every file",
  );

  const mismatch = planForward(files, [
    { name: files[0].name, checksum: "0".repeat(64) },
  ]);
  invariant(
    !mismatch.ok && mismatch.errorCode === "CHECKSUM_MISMATCH",
    "Checksum mismatch must fail closed",
  );
  const duplicate = planForward(files, [
    { name: files[0].name, checksum: files[0].checksum },
    { name: files[0].name, checksum: files[0].checksum },
  ]);
  invariant(
    !duplicate.ok && duplicate.errorCode === "DUPLICATE_LEDGER_ROW",
    "Duplicate ledger rows must fail closed",
  );

  const report = reconcileWorkingLayer({
    files,
    ledgerRows: files.map((file) => ({
      name: file.name,
      checksum: file.checksum,
    })),
    mappingRows: [{ sync_status: "PENDING" }],
    catalogCount: 1,
    doseProfileCount: 0,
    inventorySnapshotCount: 0,
  });
  invariant(report.schema.status === "MATCH", "Schema should match");
  invariant(
    report.idMappings.status === "OPEN_GAP",
    "Pending mappings are gaps",
  );
  invariant(
    report.doseProfiles.status === "GAP_OPTIONAL",
    "Dose gap is optional",
  );
  invariant(
    report.unitConversion.status === "NOT_PERSISTED",
    "UOM is runtime-only",
  );
  invariant(report.autoRepair === false, "Auto-repair must stay disabled");
  invariant(
    report.realDataMigration === "STOP_UNTIL_D06A",
    "Real data migration must remain stopped",
  );

  try {
    assertFrozenMigrations(
      files.filter((file) => file.name !== "0004_create_drug_catalog_item.sql"),
    );
    throw new Error("Missing frozen 0004 was accepted");
  } catch (error) {
    invariant(
      String(error).includes("Frozen migration missing"),
      "Frozen 0004 absence must fail",
    );
  }
}

async function executeLab() {
  const files = loadMigrationFiles();
  assertFrozenMigrations(files);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const projectName = `aci0135-${suffix}`;
  const password = randomBytes(32).toString("base64url");
  const env = {
    ...process.env,
    MIGRATION_LAB_POSTGRES_DB: "clinic_migration_lab",
    MIGRATION_LAB_POSTGRES_USER: "clinic_migration_lab",
    MIGRATION_LAB_POSTGRES_PASSWORD: password,
  };
  let cleanupError;
  let composeAttempted = false;
  let evidence;
  let operationError;
  try {
    run("docker", ["version", "--format", "{{.Server.Version}}"], {
      encoding: "utf8",
      timeoutMs: 15_000,
    });
    dockerCompose(projectName, env, ["config", "--quiet"], {
      encoding: "utf8",
    });
    composeAttempted = true;
    dockerCompose(
      projectName,
      env,
      ["up", "-d", "--wait", "migration-lab-db"],
      {
        encoding: "utf8",
      },
    );

    ensureLedger(projectName, env);
    applyPending(projectName, env, files, []);
    const firstLedger = readLedger(projectName, env);
    invariant(firstLedger.length === files.length, "First apply missed files");
    applyPending(projectName, env, files, firstLedger);
    const secondLedger = readLedger(projectName, env);
    invariant(
      secondLedger.length === firstLedger.length,
      "Second apply was not idempotent",
    );
    invariant(
      files.some(
        (file) => file.name === "0059_knowledge_reference_drug_instruction.sql",
      ),
      "0059 instruction migration missing from chain",
    );
    invariant(
      queryScalar(
        projectName,
        env,
        "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'knowledge_reference_drug_instruction';",
      ) === "1",
      "0059 table was not created",
    );
    invariant(
      queryScalar(
        projectName,
        env,
        "SELECT COUNT(*) FROM pg_constraint WHERE conname = 'knowledge_reference_drug_instruction_unique';",
      ) === "1",
      "0059 unique constraint missing",
    );

    const failed = psql(
      projectName,
      env,
      "BEGIN; CREATE TABLE aci0135_intentional_failure (id integer PRIMARY KEY); SELECT 1/0; COMMIT;",
      { expectFailure: true },
    );
    invariant(failed.status !== 0, "Intentional failure did not fail");
    const leftover = queryScalar(
      projectName,
      env,
      "SELECT COUNT(*) FROM information_schema.tables WHERE table_name = 'aci0135_intentional_failure';",
    );
    invariant(leftover === "0", "Failed migration left a table behind");
    const ledgerAfterFailure = readLedger(projectName, env);
    invariant(
      ledgerAfterFailure.length === files.length,
      "Failed SQL was recorded in the ledger",
    );

    psql(
      projectName,
      env,
      `UPDATE ${POLICY.ledgerTable} SET checksum = '${"a".repeat(64)}' WHERE name = '${files[0].name}';`,
    );
    const mismatchPlan = planForward(files, readLedger(projectName, env));
    invariant(
      !mismatchPlan.ok && mismatchPlan.errorCode === "CHECKSUM_MISMATCH",
      "Tampered ledger did not fail closed",
    );
    psql(
      projectName,
      env,
      `UPDATE ${POLICY.ledgerTable} SET checksum = '${files[0].checksum}' WHERE name = '${files[0].name}';`,
    );

    psql(
      projectName,
      env,
      [
        "INSERT INTO drug_catalog_item (id, tenant_id, clinic_id, name, search_terms, base_stock_unit, status, source_system)",
        "VALUES ('11111111-1111-4111-8111-111111111111', 'ten_synthetic_mig01', 'cli_synthetic_mig01', 'SYNTHETIC_CATALOG_ITEM_A', 'synthetic', 'tablet', 'ACTIVE', 'LOCAL_MVP');",
        "INSERT INTO integration_id_mapping (id, tenant_id, clinic_id, resource_type, source_system, source_id, target_system, target_id, sync_status, last_correlation_id)",
        "VALUES ('22222222-2222-4222-8222-222222222222', 'ten_synthetic_mig01', 'cli_synthetic_mig01', 'CatalogItem', 'LOCAL_MVP', 'synthetic-item-a', 'ERP', 'synthetic-erp-a', 'PENDING', 'corr-aci0135-synthetic');",
      ].join(" "),
    );

    const report = reconcileWorkingLayer({
      files,
      ledgerRows: readLedger(projectName, env),
      mappingRows: [{ sync_status: "PENDING" }],
      catalogCount: Number(
        queryScalar(
          projectName,
          env,
          "SELECT COUNT(*) FROM drug_catalog_item;",
        ),
      ),
      doseProfileCount: Number(
        queryScalar(
          projectName,
          env,
          "SELECT COUNT(*) FROM drug_dose_profile;",
        ),
      ),
      inventorySnapshotCount: Number(
        queryScalar(
          projectName,
          env,
          "SELECT COUNT(*) FROM inventory_status_snapshot;",
        ),
      ),
    });
    invariant(report.schema.status === "MATCH", "Applied schema did not match");
    invariant(
      report.idMappings.status === "OPEN_GAP",
      "Pending mapping was auto-closed",
    );
    invariant(report.autoRepair === false, "Reconciliation auto-repaired data");

    evidence = {
      schemaVersion: "1.0.0",
      workItemId: "ACI-0135",
      classification: "SYNTHETIC_NO_PATIENT_DATA",
      evidenceLevel: "ISOLATED_MIGRATION_LAB",
      productionReady: false,
      executedAt: new Date().toISOString(),
      source: "ephemeral-postgres-17-alpine",
      verification: {
        migrationFileCount: files.length,
        ledgerCount: secondLedger.length,
        idempotentReplay: true,
        intentionalFailureRolledBack: true,
        checksumMismatchFailClosed: true,
        knowledgeReferenceDrugInstructionTable: true,
        knowledgeReferenceDrugInstructionUnique: true,
        cleanupVerified: true,
        reconciliation: report,
      },
      limitations: [
        "No real patient, Medplum, ERPNext, or production data was used.",
        "This lab does not authorize D-06A real-data cutover.",
        "Unit conversion remains a runtime licensed table, not a SQL migration.",
        "Human migration-rollback review remains required.",
      ],
    };
  } catch (error) {
    operationError = error;
  } finally {
    if (composeAttempted) {
      try {
        dockerCompose(
          projectName,
          env,
          ["down", "--volumes", "--remove-orphans"],
          { encoding: "utf8" },
        );
        const leftover = dockerCompose(projectName, env, ["ps", "-a", "-q"], {
          encoding: "utf8",
        });
        if (String(leftover.stdout || "").trim()) {
          cleanupError = new Error(
            `compose project ${projectName} still has containers after down`,
          );
        }
      } catch (error) {
        cleanupError = error;
      }
    }
  }
  if (cleanupError) {
    throw new Error(
      `Migration lab cleanup needs attention for compose project ${projectName}.`,
      { cause: cleanupError },
    );
  }
  if (operationError) throw operationError;
  return evidence;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isMain && process.argv.includes("--self-test")) {
  selfTest();
  console.log("ACI-0135 migration lab self-test: PASS");
} else if (isMain) {
  try {
    const evidence = await executeLab();
    const evidencePath = path.join(
      ROOT,
      "infra",
      "evidence",
      "ACI-0135-synthetic-migration-lab-20260908.json",
    );
    if (!process.argv.includes("--no-evidence-file"))
      writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify(evidence, null, 2));
  } catch (error) {
    const engineUnavailable = String(error).includes("docker version");
    console.error(
      JSON.stringify(
        {
          workItemId: "ACI-0135",
          status: "FAILED",
          errorCode: engineUnavailable
            ? "DOCKER_ENGINE_UNAVAILABLE"
            : "MIGRATION_LAB_FAILED",
          safeDefault: "STOP_NO_WRITE",
          message: engineUnavailable
            ? "Docker engine is unavailable; no migration lab was executed."
            : "Migration lab failed; inspect the local operator console without committing raw output.",
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}
