import { spawnSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoSecretInArgv,
  backupMetadataAad,
  verifyBackupForRestore,
} from "./drill-guards.mjs";

const ROOT = process.cwd();
const COMPOSE_FILE = path.join(
  ROOT,
  "infra",
  "operations",
  "recovery-lab",
  "compose.recovery-lab.yml",
);
const POLICY = JSON.parse(
  readFileSync(
    new URL(
      "../../security/deployment-security-baseline.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function encryptBackup(plaintext, key, iv = randomBytes(12), metadata) {
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  if (metadata) cipher.setAAD(backupMetadataAad(metadata));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptBackup(envelope, key) {
  invariant(envelope.length >= 28, "Encrypted backup envelope is truncated");
  const iv = envelope.subarray(0, 12);
  const tag = envelope.subarray(12, 28);
  const ciphertext = envelope.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function assessObjectives({ rpoSeconds, rtoSeconds }) {
  return {
    rpo: {
      targetSeconds: POLICY.recoveryObjectives.criticalDataRpoSeconds,
      measuredSeconds: rpoSeconds,
      passed: rpoSeconds <= POLICY.recoveryObjectives.criticalDataRpoSeconds,
    },
    rto: {
      targetSeconds: POLICY.recoveryObjectives.coreClinicalRtoSeconds,
      measuredSeconds: rtoSeconds,
      passed: rtoSeconds <= POLICY.recoveryObjectives.coreClinicalRtoSeconds,
    },
  };
}

function run(command, args, options = {}) {
  assertNoSecretInArgv(command, args, [
    options.env?.RECOVERY_LAB_POSTGRES_PASSWORD,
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
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString("utf8")
      : (result.stderr ?? "");
    const detail = result.error?.message ?? stderr.trim() ?? "unknown error";
    throw new Error(
      `${command} ${args.slice(0, 5).join(" ")} failed: ${detail}`,
    );
  }
  return result.stdout;
}

function dockerCompose(projectName, env, args, options = {}) {
  return run(
    "docker",
    ["compose", "--project-name", projectName, "-f", COMPOSE_FILE, ...args],
    { ...options, env },
  );
}

function queryRows(projectName, env, service) {
  return dockerCompose(
    projectName,
    env,
    [
      "exec",
      "-T",
      service,
      "psql",
      "-At",
      "-U",
      env.RECOVERY_LAB_POSTGRES_USER,
      "-d",
      env.RECOVERY_LAB_POSTGRES_DB,
      "-c",
      "SELECT id || '|' || event_type || '|' || payload_hash FROM recovery_probe ORDER BY id;",
    ],
    { encoding: "utf8" },
  ).trim();
}

function selfTest() {
  const payload = Buffer.from("synthetic-recovery-payload", "utf8");
  const key = randomBytes(32);
  const envelope = encryptBackup(payload, key, Buffer.alloc(12, 7));
  invariant(
    decryptBackup(envelope, key).equals(payload),
    "Encrypted backup round trip failed",
  );
  const objectives = assessObjectives({ rpoSeconds: 899, rtoSeconds: 14399 });
  invariant(
    objectives.rpo.passed && objectives.rto.passed,
    "Objective assessment rejected an in-threshold drill",
  );
  const exceeded = assessObjectives({ rpoSeconds: 901, rtoSeconds: 14401 });
  invariant(
    !exceeded.rpo.passed && !exceeded.rto.passed,
    "Objective assessment accepted an exceeded threshold",
  );
}

async function executeDrill() {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const projectName = `aci0134-${suffix}`;
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "aci0134-recovery-"));
  const encryptedPath = path.join(tempDir, "synthetic-backup.dump.aes256gcm");
  const password = randomBytes(32).toString("base64url");
  const env = {
    ...process.env,
    RECOVERY_LAB_POSTGRES_DB: "clinic_recovery_lab",
    RECOVERY_LAB_POSTGRES_USER: "clinic_recovery_lab",
    RECOVERY_LAB_POSTGRES_PASSWORD: password,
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
    composeAttempted = true;
    dockerCompose(projectName, env, ["up", "-d", "--wait", "recovery-source"], {
      encoding: "utf8",
    });

    const seedSql = [
      "CREATE TABLE recovery_probe (id integer PRIMARY KEY, event_type text NOT NULL, payload_hash text NOT NULL);",
      "INSERT INTO recovery_probe VALUES",
      "(1, 'SYNTHETIC_CLINICAL_REFERENCE', 'sha256:1111111111111111111111111111111111111111111111111111111111111111'),",
      "(2, 'SYNTHETIC_AUDIT_REFERENCE', 'sha256:2222222222222222222222222222222222222222222222222222222222222222'),",
      "(3, 'SYNTHETIC_INTEGRATION_MAPPING', 'sha256:3333333333333333333333333333333333333333333333333333333333333333');",
    ].join(" ");
    dockerCompose(
      projectName,
      env,
      [
        "exec",
        "-T",
        "recovery-source",
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        env.RECOVERY_LAB_POSTGRES_USER,
        "-d",
        env.RECOVERY_LAB_POSTGRES_DB,
        "-c",
        seedSql,
      ],
      { encoding: "utf8" },
    );
    const lastProtectedWriteAt = Date.now();
    const sourceRows = queryRows(projectName, env, "recovery-source");

    const dump = dockerCompose(
      projectName,
      env,
      [
        "exec",
        "-T",
        "recovery-source",
        "pg_dump",
        "-Fc",
        "-U",
        env.RECOVERY_LAB_POSTGRES_USER,
        "-d",
        env.RECOVERY_LAB_POSTGRES_DB,
      ],
      { encoding: null },
    );
    invariant(Buffer.isBuffer(dump) && dump.length > 0, "pg_dump was empty");
    const metadata = {
      classification: "SYNTHETIC_TEST_ONLY",
      region: "ap-shanghai",
      encryption: "AES-256-GCM",
      stream: "MEDPLUM_CLINICAL",
    };
    const backupKey = randomBytes(32);
    const encrypted = encryptBackup(dump, backupKey, randomBytes(12), metadata);
    writeFileSync(encryptedPath, encrypted, { mode: 0o600 });
    const encryptedDigest = sha256(encrypted);
    const expectedPlaintextSha256 = `sha256:${sha256(dump)}`;
    const backupCompletedAt = Date.now();

    const restoreStartedAt = Date.now();
    dockerCompose(projectName, env, ["up", "-d", "--wait", "recovery-target"], {
      encoding: "utf8",
    });
    const negativeProbes = [];
    const noTargetWrite = () =>
      String(
        dockerCompose(
          projectName,
          env,
          [
            "exec",
            "-T",
            "recovery-target",
            "psql",
            "-At",
            "-U",
            env.RECOVERY_LAB_POSTGRES_USER,
            "-d",
            env.RECOVERY_LAB_POSTGRES_DB,
            "-c",
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'recovery_probe';",
          ],
          { encoding: "utf8" },
        ),
      ).trim() === "0";
    const rejectBeforeRestore = (
      id,
      candidate,
      candidateMeta = metadata,
      candidateDigest = expectedPlaintextSha256,
    ) => {
      let rejected = false;
      try {
        verifyBackupForRestore(
          candidate,
          backupKey,
          candidateMeta,
          candidateDigest,
        );
      } catch {
        rejected = true;
      }
      invariant(
        rejected && noTargetWrite(),
        `${id} did not reject before database write`,
      );
      negativeProbes.push({ id, rejected: true, targetRowsOrTable: 0 });
    };
    const badCiphertext = Buffer.from(encrypted);
    badCiphertext[badCiphertext.length - 1] ^= 0xff;
    rejectBeforeRestore("CIPHERTEXT_CORRUPTION", badCiphertext);
    const badTag = Buffer.from(encrypted);
    badTag[12] ^= 0xff;
    rejectBeforeRestore("AUTH_TAG_CORRUPTION", badTag);
    rejectBeforeRestore("TRUNCATED_ENVELOPE", encrypted.subarray(0, 20));
    rejectBeforeRestore(
      "PLAINTEXT_DIGEST_MISMATCH",
      encrypted,
      metadata,
      `sha256:${"0".repeat(64)}`,
    );
    rejectBeforeRestore("WRONG_REGION", encrypted, {
      ...metadata,
      region: "ap-beijing",
    });
    rejectBeforeRestore("UNENCRYPTED_POLICY", encrypted, {
      ...metadata,
      encryption: "NONE",
    });
    const decrypted = verifyBackupForRestore(
      readFileSync(encryptedPath),
      backupKey,
      metadata,
      expectedPlaintextSha256,
    );
    dockerCompose(
      projectName,
      env,
      [
        "exec",
        "-T",
        "recovery-target",
        "pg_restore",
        "--no-owner",
        "--no-privileges",
        "-U",
        env.RECOVERY_LAB_POSTGRES_USER,
        "-d",
        env.RECOVERY_LAB_POSTGRES_DB,
      ],
      { encoding: null, input: decrypted },
    );
    const restoredRows = queryRows(projectName, env, "recovery-target");
    invariant(
      sourceRows === restoredRows,
      "Restored data does not match source",
    );
    const verifiedAt = Date.now();

    const objectives = assessObjectives({
      rpoSeconds: (backupCompletedAt - lastProtectedWriteAt) / 1000,
      rtoSeconds: (verifiedAt - restoreStartedAt) / 1000,
    });
    invariant(objectives.rpo.passed, "RPO target exceeded");
    invariant(objectives.rto.passed, "RTO target exceeded");

    evidence = {
      schemaVersion: "1.0.0",
      workItemId: process.env.WORK_ITEM_ID || "ACI-0302",
      classification: "SYNTHETIC_NO_PATIENT_DATA",
      evidenceLevel: "ISOLATED_RECOVERY_LAB",
      productionReady: false,
      executedAt: new Date(verifiedAt).toISOString(),
      source: "ephemeral-postgres-17-alpine",
      backup: {
        format: "pg_dump-custom",
        protection: "AES-256-GCM_EPHEMERAL_TEST_KEY",
        encryptedSha256: encryptedDigest,
        encryptedBytes: encrypted.length,
        retained: false,
      },
      verification: {
        syntheticRowCount: sourceRows.split(/\r?\n/).filter(Boolean).length,
        sourceRowsSha256: sha256(sourceRows),
        restoredRowsSha256: sha256(restoredRows),
        exactMatch: true,
        negativeProbes,
        zeroDirtyWritesBeforeRestore: negativeProbes.every(
          (probe) => probe.targetRowsOrTable === 0,
        ),
      },
      timing: {
        lastProtectedWriteAt: new Date(lastProtectedWriteAt).toISOString(),
        backupCompletedAt: new Date(backupCompletedAt).toISOString(),
        restoreStartedAt: new Date(restoreStartedAt).toISOString(),
        verifiedAt: new Date(verifiedAt).toISOString(),
      },
      objectives,
      limitations: [
        "No real patient, Medplum, ERPNext, MinIO, Redis, or production data was used.",
        "The ephemeral encryption key does not prove a production KMS lifecycle.",
        "Measured RPO/RTO apply only to this isolated synthetic PostgreSQL drill.",
        "Human acceptance and a production-topology restore drill remain required.",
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
          {
            encoding: "utf8",
          },
        );
      } catch (error) {
        cleanupError = error;
      }
    }
    const resolvedTemp = path.resolve(tempDir);
    invariant(
      resolvedTemp.startsWith(path.resolve(os.tmpdir()) + path.sep),
      "Refusing to remove a non-temporary recovery directory",
    );
    rmSync(resolvedTemp, { recursive: true, force: true });
  }
  if (cleanupError) {
    throw new Error(
      `Recovery lab cleanup needs attention for compose project ${projectName}.`,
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
  const wid = process.env.WORK_ITEM_ID || "ACI-0302";
  console.log(`${wid} recovery drill self-test: PASS`);
} else if (isMain) {
  try {
    const evidence = await executeDrill();
    console.log(JSON.stringify(evidence, null, 2));
  } catch (error) {
    const engineUnavailable = String(error).includes("docker version");
    console.error(
      JSON.stringify(
        {
          workItemId: process.env.WORK_ITEM_ID || "ACI-0302",
          status: "FAILED",
          errorCode: engineUnavailable
            ? "DOCKER_ENGINE_UNAVAILABLE"
            : "RECOVERY_DRILL_FAILED",
          safeDefault: "STOP_NO_WRITE",
          message: engineUnavailable
            ? "Docker engine is unavailable; no recovery drill was executed."
            : "Recovery drill failed; inspect the local operator console without committing raw output.",
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}
