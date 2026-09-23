import { spawnSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
const POLICY_FILE = path.join(
  ROOT,
  "infra",
  "security",
  "deployment-security-baseline.json",
);
const COMPOSE_FILE = path.join(
  ROOT,
  "infra",
  "operations",
  "recovery-lab",
  "compose.t05-production-recovery.yml",
);

const POLICY = JSON.parse(readFileSync(POLICY_FILE, "utf8"));

// Explicitly verified and pinned host public keys for Beijing transition topology
const PINNED_KNOWN_HOSTS = [
  "82.156.85.60 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKjtgr2hZgbK2kb6BFJIu5WPHVWe5VUsu3g6FejOFnyP",
  "154.8.237.187 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICEC0yITWIBXQqDYDH1T7ylIrNbDIF+YLQrfu6CDzPRf",
].join("\n");

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function encryptBackup(plaintext, key, iv = randomBytes(12)) {
  const cipher = createCipheriv("aes-256-gcm", key, iv);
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

export function assessDrillObjectives({ exportDurationMs, restoreDurationMs }) {
  const exportSeconds = parseFloat((exportDurationMs / 1000).toFixed(3));
  const restoreSeconds = parseFloat((restoreDurationMs / 1000).toFixed(3));
  return {
    drillMetrics: {
      exportSeconds,
      restoreSeconds,
    },
    baselineComparison: {
      rpoThresholdSeconds: POLICY.recoveryObjectives.criticalDataRpoSeconds,
      rtoThresholdSeconds: POLICY.recoveryObjectives.coreClinicalRtoSeconds,
      withinRpoThreshold: exportSeconds <= POLICY.recoveryObjectives.criticalDataRpoSeconds,
      withinRtoThreshold: restoreSeconds <= POLICY.recoveryObjectives.coreClinicalRtoSeconds,
    },
    productionRpoStatus: "UNMEASURED_PRODUCTION_OBJECTIVE",
    offsiteStorageStatus: "WITHHELD",
    kmsLifecycleStatus: "WITHHELD",
  };
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env: options.env ?? process.env,
    input: options.input,
    encoding: options.encoding ?? null,
    maxBuffer: 256 * 1024 * 1024,
    timeout: options.timeoutMs ?? 300_000,
    windowsHide: true,
  });
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr)
      ? result.stderr.toString("utf8")
      : (result.stderr ?? "");
    const stdout = Buffer.isBuffer(result.stdout)
      ? result.stdout.toString("utf8")
      : (result.stdout ?? "");
    const detail = result.error?.message ?? stderr.trim() ?? stdout.trim() ?? "unknown error";
    throw new Error(`${command} ${args.slice(0, 5).join(" ")} failed: ${detail}`);
  }
  return result.stdout;
}

function dockerCompose(projectName, env, args, options = {}) {
  return runCommand(
    "docker",
    ["compose", "--project-name", projectName, "-f", COMPOSE_FILE, ...args],
    { ...options, env },
  );
}

function runRemoteSshCommand(host, keyPath, knownHostsPath, command) {
  const sshArgs = [
    "-b",
    "192.168.150.130",
    "-i",
    keyPath,
    "-o",
    "StrictHostKeyChecking=yes",
    "-o",
    `UserKnownHostsFile=${knownHostsPath}`,
    "-o",
    "IdentitiesOnly=yes",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=15",
    `root@${host}`,
    command,
  ];
  return runCommand("ssh", sshArgs, {
    encoding: null,
    timeoutMs: 300_000,
  });
}

export function runSelfTest() {
  const syntheticPayload = Buffer.from(
    "-- SYNTHETIC TEST DUMP\nCREATE TABLE test_entity (id INT PRIMARY KEY, name VARCHAR(64));\nINSERT INTO test_entity VALUES (1, 'demo');\n",
    "utf8",
  );
  const key = randomBytes(32);
  const encrypted = encryptBackup(syntheticPayload, key);
  const decrypted = decryptBackup(encrypted, key);
  invariant(
    sha256(decrypted) === sha256(syntheticPayload),
    "Self-test encryption roundtrip mismatch",
  );

  const assess = assessDrillObjectives({
    exportDurationMs: 15_000,
    restoreDurationMs: 45_000,
  });
  invariant(
    assess.baselineComparison.withinRpoThreshold && assess.baselineComparison.withinRtoThreshold,
    "Self-test baseline assessment failed",
  );
  invariant(
    assess.productionRpoStatus === "UNMEASURED_PRODUCTION_OBJECTIVE",
    "Production RPO must remain UNMEASURED_PRODUCTION_OBJECTIVE",
  );
  invariant(
    assess.offsiteStorageStatus === "WITHHELD",
    "Offsite storage must remain WITHHELD",
  );

  return {
    status: "PASS",
    mode: "SELF_TEST",
    streams: [
      "MEDPLUM_CLINICAL",
      "INTEGRATION_MAPPING_AUDIT",
      "ERPNEXT_OPERATIONAL",
    ],
  };
}

export async function runProductionT05Drill(options = {}) {
  const drillStartTime = Date.now();
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const projectName = `t05-${suffix}`;

  const workDir = path.join(
    os.tmpdir(),
    `t05-drill-${drillStartTime}-${suffix}`,
  );
  mkdirSync(workDir, { recursive: true });

  const knownHostsPath = path.join(workDir, "known_hosts");
  writeFileSync(knownHostsPath, PINNED_KNOWN_HOSTS + "\n", { mode: 0o600 });

  const clinicalHost = options.clinicalHost || "82.156.85.60";
  const clinicalKey =
    options.clinicalKey || "C:\\Users\\陈雨\\Downloads\\manus.pem";
  const operationsHost = options.operationsHost || "154.8.237.187";
  const operationsKey =
    options.operationsKey || "C:\\Users\\陈雨\\Downloads\\os.pem";

  // In-memory generated credentials for ephemeral isolated restore lab
  const drillMedplumPassword = randomBytes(24).toString("hex");
  const drillIntegrationPassword = randomBytes(24).toString("hex");
  const drillMariaDbRootPassword = randomBytes(24).toString("hex");

  const composeEnv = {
    ...process.env,
    DRILL_MEDPLUM_PASSWORD: drillMedplumPassword,
    DRILL_INTEGRATION_PASSWORD: drillIntegrationPassword,
    DRILL_MARIADB_ROOT_PASSWORD: drillMariaDbRootPassword,
  };

  const streams = [
    {
      streamId: "MEDPLUM_CLINICAL",
      host: clinicalHost,
      keyPath: clinicalKey,
      command:
        "docker exec -i clinic-os-production-clinical-medplum-postgres-1 pg_dump -U medplum -d medplum --no-owner --no-privileges",
      targetService: "target-medplum",
      restoreCmd: ["psql", "-U", "medplum", "-d", "medplum"],
      verifyQueries: [
        {
          sql: "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';",
          label: "medplum_public_table_count",
          minExpected: 1,
        },
        {
          sql: "SELECT count(*) FROM \"User\";",
          label: "medplum_user_row_count",
          minExpected: 0,
        },
      ],
    },
    {
      streamId: "INTEGRATION_MAPPING_AUDIT",
      host: clinicalHost,
      keyPath: clinicalKey,
      command:
        "docker exec -i clinic-os-production-clinical-integration-postgres-1 pg_dump -U clinic_int -d clinic_integration --no-owner --no-privileges",
      targetService: "target-integration",
      restoreCmd: ["psql", "-U", "clinic_int", "-d", "clinic_integration"],
      verifyQueries: [
        {
          sql: "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';",
          label: "integration_public_table_count",
          minExpected: 1,
        },
      ],
    },
    {
      streamId: "ERPNEXT_OPERATIONAL",
      host: operationsHost,
      keyPath: operationsKey,
      // Load MariaDB backup user credentials strictly on remote host environment file, zero cleartext locally
      command:
        'bash -c "set -a && . /etc/clinic-os/mariadb-backup.env && set +a && docker exec -i -e MYSQL_PWD=\\"\\$MARIADB_BACKUP_PASSWORD\\" clinic-os-production-operations-mariadb-1 mariadb-dump -u \\"\\$MARIADB_BACKUP_USER\\" --single-transaction --quick _5097540fc825678b"',
      targetService: "target-mariadb",
      restoreCmd: [
        "mariadb",
        "-u",
        "root",
        `-p${drillMariaDbRootPassword}`,
        "_5097540fc825678b",
      ],
      verifyQueries: [
        {
          sql: "SELECT count(*) FROM information_schema.tables WHERE table_schema='_5097540fc825678b';",
          label: "erpnext_table_count",
          minExpected: 50,
        },
        {
          sql: "SELECT count(*) FROM tabUser;",
          label: "erpnext_tabUser_row_count",
          minExpected: 1,
        },
        {
          sql: "SELECT count(*) FROM tabDocType;",
          label: "erpnext_tabDocType_row_count",
          minExpected: 50,
        },
      ],
    },
  ];

  let composeStarted = false;
  let drillError = null;
  let cleanupError = null;
  const streamResults = [];
  let totalExportDurationMs = 0;
  let totalRestoreDurationMs = 0;
  const backupKeys = new Map();

  try {
    // 0. Verify local Docker engine
    runCommand("docker", ["version", "--format", "{{.Server.Version}}"], {
      encoding: "utf8",
      timeoutMs: 15_000,
    });

    console.log(`[T-05] Phase 1: Production database export (read-only) with StrictHostKeyChecking...`);
    for (const item of streams) {
      console.log(`  -> Exporting stream ${item.streamId} from ${item.host}...`);
      const exportStart = Date.now();
      const rawDumpBuffer = runRemoteSshCommand(
        item.host,
        item.keyPath,
        knownHostsPath,
        item.command,
      );
      const exportDurationMs = Date.now() - exportStart;
      totalExportDurationMs += exportDurationMs;

      invariant(
        Buffer.isBuffer(rawDumpBuffer) && rawDumpBuffer.length > 0,
        `Empty dump received for ${item.streamId}`,
      );

      const plaintextSha = sha256(rawDumpBuffer);
      const plaintextSizeBytes = rawDumpBuffer.length;
      console.log(
        `     Done: ${plaintextSizeBytes} bytes in ${(exportDurationMs / 1000).toFixed(2)}s (SHA256: ${plaintextSha.slice(0, 16)}...)`,
      );

      // Phase 2: AES-256-GCM Envelope Encryption & Local Persistent Artifact Creation
      const key = randomBytes(32);
      backupKeys.set(item.streamId, key);
      const iv = randomBytes(12);

      const encStart = Date.now();
      const encryptedEnvelope = encryptBackup(rawDumpBuffer, key, iv);
      const encDurationMs = Date.now() - encStart;

      const ciphertextSha = sha256(encryptedEnvelope);
      const ciphertextSizeBytes = encryptedEnvelope.length;

      // Write 0600 persistent encrypted artifact to temporary drill workspace
      const artifactPath = path.join(workDir, `${item.streamId}.dump.aes256gcm`);
      writeFileSync(artifactPath, encryptedEnvelope, { mode: 0o600 });

      console.log(
        `     Encrypted to ${ciphertextSizeBytes} bytes envelope in ${encDurationMs}ms (SHA256: ${ciphertextSha.slice(0, 16)}...)`,
      );

      streamResults.push({
        streamId: item.streamId,
        sourceHost: item.host,
        plaintextSizeBytes,
        plaintextSha,
        ciphertextSizeBytes,
        ciphertextSha,
        artifactPath,
        exportDurationMs,
        encDurationMs,
        restoreDurationMs: 0,
        verificationMetrics: {},
      });
    }

    // Write manifest for the encrypted backup set
    const manifest = {
      createdAt: new Date().toISOString(),
      topology: "BEIJING_TRANSITIONAL_PRODUCTION",
      classification: "PRODUCTION_TRANSITIONAL_TOPOLOGY_DRILL",
      encryption: "AES-256-GCM",
      backupRegion: "LOCAL_ISOLATED_SANDBOX",
      offsiteReplication: "WITHHELD",
      kmsLifecycle: "WITHHELD",
      streams: streamResults.map((s) => ({
        streamId: s.streamId,
        ciphertextSizeBytes: s.ciphertextSizeBytes,
        ciphertextSha256: s.ciphertextSha,
      })),
    };
    writeFileSync(path.join(workDir, "manifest.json"), JSON.stringify(manifest, null, 2), {
      mode: 0o600,
    });

    // Phase 3: Launch Local Ephemeral Isolated Target Database Containers
    console.log(`[T-05] Phase 2: Launching isolated recovery targets (internal-only network, no host ports)...`);
    dockerCompose(projectName, composeEnv, ["up", "-d", "--wait"], {
      encoding: "utf8",
      timeoutMs: 120_000,
    });
    composeStarted = true;

    // Phase 4: True Database Restore and SQL Query Verification
    console.log(`[T-05] Phase 3: Executing true database restore and live SQL queries in sandbox...`);
    for (const streamRecord of streamResults) {
      const item = streams.find((s) => s.streamId === streamRecord.streamId);
      const restoreStart = Date.now();

      // 1. Read persistent encrypted artifact and verify checksum
      const rawEncrypted = readFileSync(streamRecord.artifactPath);
      invariant(
        sha256(rawEncrypted) === streamRecord.ciphertextSha,
        `Artifact checksum mismatch for ${item.streamId}`,
      );

      // 2. Decrypt envelope
      const key = backupKeys.get(item.streamId);
      const decryptedSqlBuffer = decryptBackup(rawEncrypted, key);
      invariant(
        sha256(decryptedSqlBuffer) === streamRecord.plaintextSha,
        `Plaintext integrity mismatch after decrypt for ${item.streamId}`,
      );

      // 3. True Database Restore via stdin pipe into isolated container
      console.log(`  -> Restoring ${item.streamId} into ${item.targetService}...`);
      dockerCompose(
        projectName,
        composeEnv,
        ["exec", "-T", item.targetService, ...item.restoreCmd],
        {
          input: decryptedSqlBuffer,
          encoding: "utf8",
          timeoutMs: 180_000,
        },
      );

      // 4. Live SQL verification queries on restored database
      console.log(`  -> Running live verification queries on ${item.streamId}...`);
      const queryResults = {};
      for (const q of item.verifyQueries) {
        let queryArgs;
        if (item.targetService === "target-mariadb") {
          queryArgs = [
            "exec",
            "-T",
            item.targetService,
            "mariadb",
            "-u",
            "root",
            `-p${drillMariaDbRootPassword}`,
            "-N",
            "-e",
            q.sql,
            "_5097540fc825678b",
          ];
        } else {
          const user = item.targetService === "target-medplum" ? "medplum" : "clinic_int";
          const db = item.targetService === "target-medplum" ? "medplum" : "clinic_integration";
          queryArgs = [
            "exec",
            "-T",
            item.targetService,
            "psql",
            "-At",
            "-U",
            user,
            "-d",
            db,
            "-c",
            q.sql,
          ];
        }

        const rawOutput = dockerCompose(projectName, composeEnv, queryArgs, {
          encoding: "utf8",
          timeoutMs: 15_000,
        }).trim();

        const countVal = parseInt(rawOutput, 10);
        invariant(
          !isNaN(countVal) && countVal >= q.minExpected,
          `Query verification failed for ${item.streamId} [${q.label}]: expected >= ${q.minExpected}, got ${rawOutput}`,
        );
        queryResults[q.label] = countVal;
        console.log(`     [${q.label}]: ${countVal} (PASS)`);
      }

      const restoreDurationMs = Date.now() - restoreStart;
      totalRestoreDurationMs += restoreDurationMs;
      streamRecord.restoreDurationMs = restoreDurationMs;
      streamRecord.verificationMetrics = queryResults;
    }

    console.log(`[T-05] All 3 database streams restored and verified with true SQL assertions!`);

    const objectives = assessDrillObjectives({
      exportDurationMs: totalExportDurationMs,
      restoreDurationMs: totalRestoreDurationMs,
    });

    const report = {
      workItemId: "ACI-0270",
      status: "PASS",
      executionMode: "PRODUCTION_TRANSITIONAL_TOPOLOGY_DRILL",
      classification: "PRODUCTION_TRANSITIONAL_TOPOLOGY_DRILL",
      evidenceGrade: "TESTED",
      productionReady: false,
      timestamp: new Date().toISOString(),
      totalDrillDurationMs: Date.now() - drillStartTime,
      measuredMetrics: {
        totalExportDurationMs,
        totalRestoreDurationMs,
        exportDurationSeconds: parseFloat((totalExportDurationMs / 1000).toFixed(3)),
        isolatedRestoreDurationSeconds: parseFloat((totalRestoreDurationMs / 1000).toFixed(3)),
      },
      objectives,
      streams: streamResults.map((s) => ({
        streamId: s.streamId,
        sourceHost: s.sourceHost,
        plaintextSizeBytes: s.plaintextSizeBytes,
        plaintextSha256: s.plaintextSha,
        ciphertextSizeBytes: s.ciphertextSizeBytes,
        ciphertextSha256: s.ciphertextSha,
        exportDurationMs: s.exportDurationMs,
        encDurationMs: s.encDurationMs,
        restoreDurationMs: s.restoreDurationMs,
        verificationMetrics: s.verificationMetrics,
        trueRestoreVerified: true,
      })),
      boundariesAndLimitations: [
        "Production continuous RPO remains UNMEASURED_PRODUCTION_OBJECTIVE pending automated cross-region replication scheduler.",
        "Live Shanghai COS object storage and Tencent Cloud KMS lifecycle remain WITHHELD.",
        "No live production traffic or public port modification occurred during this drill.",
        "All restored database containers, volumes, and temporary credentials are fully destroyed upon drill completion.",
      ],
    };

    return report;
  } catch (error) {
    drillError = error;
    throw error;
  } finally {
    console.log(`[T-05] Cleanup phase: tearing down ephemeral lab and validating zero residue...`);
    if (composeStarted) {
      try {
        dockerCompose(
          projectName,
          composeEnv,
          ["down", "--volumes", "--remove-orphans"],
          { encoding: "utf8" },
        );
      } catch (err) {
        cleanupError = err;
      }
    }

    // Verify zero container residue
    try {
      const leftoverContainers = runCommand(
        "docker",
        ["ps", "-a", "--filter", `name=${projectName}`, "--format", "{{.ID}}"],
        { encoding: "utf8" },
      ).trim();
      invariant(
        leftoverContainers === "",
        `Found leftover container residue for project ${projectName}: ${leftoverContainers}`,
      );

      const leftoverVolumes = runCommand(
        "docker",
        ["volume", "ls", "--filter", `name=${projectName}`, "--format", "{{.Name}}"],
        { encoding: "utf8" },
      ).trim();
      invariant(
        leftoverVolumes === "",
        `Found leftover volume residue for project ${projectName}: ${leftoverVolumes}`,
      );
    } catch (err) {
      if (!cleanupError) cleanupError = err;
    }

    // Securely remove temporary workdir
    try {
      const resolvedWorkDir = path.resolve(workDir);
      const resolvedTmpDir = path.resolve(os.tmpdir());
      invariant(
        resolvedWorkDir.toLowerCase().startsWith(resolvedTmpDir.toLowerCase() + path.sep.toLowerCase()),
        "Refusing to delete non-temp drill directory",
      );
      rmSync(resolvedWorkDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      invariant(!existsSync(resolvedWorkDir), "Workdir cleanup failed: directory still exists");
    } catch (err) {
      if (!cleanupError) cleanupError = err;
    }

    if (cleanupError) {
      console.error("[T-05] CRITICAL: Fail-closed cleanup error:", cleanupError);
      throw new Error(`Drill cleanup failed with fail-closed violation: ${cleanupError.message}`, {
        cause: cleanupError,
      });
    }
  }
}

if (process.argv.includes("--self-test")) {
  const res = runSelfTest();
  console.log(`T-05 Recovery Drill Self-Test: ${res.status}`);
  process.exit(0);
}

runProductionT05Drill()
  .then((report) => {
    console.log(JSON.stringify(report, null, 2));
    console.log("T-05 Production Backup & Isolated Restore Drill: PASS");
  })
  .catch((err) => {
    console.error("T-05 Drill Failed:", err);
    process.exit(1);
  });
