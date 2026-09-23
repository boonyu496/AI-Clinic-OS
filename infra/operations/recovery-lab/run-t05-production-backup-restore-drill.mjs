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
import process from "node:process";
import { fileURLToPath } from "node:url";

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

export function assertNoSecretInArgv(args, forbiddenPatterns = []) {
  const joined = args.join(" ");

  // Reject separated or attached -p parameter
  if (/(?:^|\s)-p(?:\S+)?(?:\s|$)/.test(joined)) {
    throw new Error(
      "Prohibited credential parameter (-p) detected in command arguments",
    );
  }

  // Reject --password or --password=...
  if (/(?:^|\s)--password(?:=|\s|$)/i.test(joined)) {
    throw new Error(
      "Prohibited credential parameter (--password) detected in command arguments",
    );
  }

  // Reject MYSQL_PWD=
  if (/MYSQL_PWD=/i.test(joined)) {
    throw new Error(
      "Prohibited credential parameter (MYSQL_PWD=) detected in command arguments",
    );
  }

  // Reject PGPASSWORD=
  if (/PGPASSWORD=/i.test(joined)) {
    throw new Error(
      "Prohibited credential parameter (PGPASSWORD=) detected in command arguments",
    );
  }

  // Reject any explicit forbidden secret pattern (no secret or pattern in error message)
  for (const pattern of forbiddenPatterns) {
    if (pattern && typeof pattern === "string" && pattern.length > 0) {
      if (joined.includes(pattern)) {
        throw new Error("Secret pattern detected in command argument list");
      }
    }
  }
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
      exportWithinRpoTarget:
        exportSeconds <= POLICY.recoveryObjectives.criticalDataRpoSeconds,
      restoreWithinRtoTarget:
        restoreSeconds <= POLICY.recoveryObjectives.coreClinicalRtoSeconds,
    },
    productionContinuousRpo: "UNMEASURED_PRODUCTION_OBJECTIVE",
    offsiteStorageStatus: "WITHHELD",
    kmsLifecycleStatus: "WITHHELD",
  };
}

function runCommand(command, args, options = {}) {
  assertNoSecretInArgv(args, options.forbiddenSecrets ?? []);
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
    const detail =
      result.error?.message ??
      stderr.trim() ??
      stdout.trim() ??
      "unknown error";
    throw new Error(
      `${command} ${args.slice(0, 5).join(" ")} failed: ${detail}`,
    );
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

export function buildPostgresHbaRejectCommand(adminUser, hbaConfPath) {
  return [
    "set -e",
    `TMPF=$(mktemp)`,
    `trap 'rm -f "$TMPF"' EXIT`,
    `printf 'local all ${adminUser} reject\\nhost all ${adminUser} 0.0.0.0/0 reject\\nhost all ${adminUser} ::/0 reject\\n' | cat - "${hbaConfPath}" > "$TMPF"`,
    `chown postgres:postgres "$TMPF"`,
    `chmod 600 "$TMPF"`,
    `mv "$TMPF" "${hbaConfPath}"`,
    `test "$(stat -c '%U:%G %a' "${hbaConfPath}")" = 'postgres:postgres 600'`,
  ].join(" && ");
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

function setupSecureWorkspace(drillStartTime, suffix) {
  const baseTempDir = process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "Temp", "clinic-recovery-drill")
    : path.join(os.tmpdir(), "clinic-recovery-drill");
  mkdirSync(baseTempDir, { recursive: true });

  const workDir = path.join(baseTempDir, `t05-${drillStartTime}-${suffix}`);
  mkdirSync(workDir, { recursive: true, mode: 0o700 });

  if (process.platform === "win32") {
    // Restrict Windows ACL: remove inherited permissions, grant full access only to current user, SYSTEM and Administrators
    const username = process.env.USERNAME || "CURRENT_USER";
    const icaclsRes = spawnSync(
      "icacls",
      [
        workDir,
        "/inheritance:r",
        "/grant:r",
        `${username}:(OI)(CI)F`,
        "/grant:r",
        "SYSTEM:(OI)(CI)F",
        "/grant:r",
        "Administrators:(OI)(CI)F",
      ],
      { encoding: "utf8", windowsHide: true },
    );
    invariant(
      icaclsRes.status === 0,
      `Failed to enforce Windows ACL on drill directory: ${icaclsRes.stderr}`,
    );

    // Verify ACL does not grant access to Users or Everyone
    const checkRes = spawnSync("icacls", [workDir], {
      encoding: "utf8",
      windowsHide: true,
    });
    const aclOutput = checkRes.stdout ?? "";
    invariant(
      !/BUILTIN\\Users/i.test(aclOutput) &&
        !/Everyone/i.test(aclOutput) &&
        !/Authenticated Users/i.test(aclOutput),
      `Insecure Windows ACL detected on recovery directory: ${aclOutput}`,
    );
  }

  const knownHostsPath = path.join(workDir, "known_hosts");
  writeFileSync(knownHostsPath, PINNED_KNOWN_HOSTS + "\n", { mode: 0o600 });

  return { workDir, knownHostsPath };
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

  assertNoSecretInArgv(["psql", "-U", "medplum_ro", "-d", "medplum"]);
  assertNoSecretInArgv(["mariadb", "-u", "root", "-D", "_5097540fc825678b"]);

  const forbiddenSecret = "SecretPass123";
  const forbiddenShortSecret = "secret"; // length 6

  // 1. Attached -p
  let caught = false;
  try {
    assertNoSecretInArgv(["mariadb", "-u", "root", `-p${forbiddenSecret}`]);
  } catch (err) {
    caught = true;
    invariant(
      !err.message.includes(forbiddenSecret),
      "Error message must not leak password (attached -p)",
    );
  }
  invariant(caught, "argv secret detector failed to catch attached -p");

  // 2. Separated -p
  caught = false;
  try {
    assertNoSecretInArgv(["mariadb", "-u", "root", "-p", forbiddenSecret]);
  } catch (err) {
    caught = true;
    invariant(
      !err.message.includes(forbiddenSecret),
      "Error message must not leak password (separated -p)",
    );
  }
  invariant(caught, "argv secret detector failed to catch separated -p");

  // 3. MYSQL_PWD=
  caught = false;
  try {
    assertNoSecretInArgv([
      "docker",
      "exec",
      "-e",
      `MYSQL_PWD=${forbiddenSecret}`,
      "mariadb-dump",
    ]);
  } catch (err) {
    caught = true;
    invariant(
      !err.message.includes(forbiddenSecret),
      "Error message must not leak password (MYSQL_PWD=)",
    );
  }
  invariant(caught, "argv secret detector failed to catch MYSQL_PWD=");

  // 4. PGPASSWORD=
  caught = false;
  try {
    assertNoSecretInArgv([
      "docker",
      "exec",
      "-e",
      `PGPASSWORD=${forbiddenSecret}`,
      "psql",
    ]);
  } catch (err) {
    caught = true;
    invariant(
      !err.message.includes(forbiddenSecret),
      "Error message must not leak password (PGPASSWORD=)",
    );
  }
  invariant(caught, "argv secret detector failed to catch PGPASSWORD=");

  // 5. Length 6 forbidden secret
  caught = false;
  try {
    assertNoSecretInArgv(
      ["psql", "-U", forbiddenShortSecret, "-c", "SELECT 1;"],
      [forbiddenShortSecret],
    );
  } catch (err) {
    caught = true;
    invariant(
      !err.message.includes(forbiddenShortSecret),
      "Error message must not leak forbidden secret",
    );
  }
  invariant(caught, "argv secret detector failed to catch length 6 secret");

  const assess = assessDrillObjectives({
    exportDurationMs: 15_000,
    restoreDurationMs: 45_000,
  });
  invariant(
    assess.baselineComparison.exportWithinRpoTarget &&
      assess.baselineComparison.restoreWithinRtoTarget,
    "Self-test baseline assessment failed",
  );
  invariant(
    assess.productionContinuousRpo === "UNMEASURED_PRODUCTION_OBJECTIVE",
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

  const { workDir, knownHostsPath } = setupSecureWorkspace(
    drillStartTime,
    suffix,
  );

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
  const ephemeralRoPassword = randomBytes(24).toString("hex");

  const composeEnv = {
    ...process.env,
    DRILL_MEDPLUM_PASSWORD: drillMedplumPassword,
    DRILL_INTEGRATION_PASSWORD: drillIntegrationPassword,
    DRILL_MARIADB_ROOT_PASSWORD: drillMariaDbRootPassword,
  };

  const forbiddenSecrets = [
    drillMedplumPassword,
    drillIntegrationPassword,
    drillMariaDbRootPassword,
    ephemeralRoPassword,
  ];

  // Secure remote script for MariaDB dump: uses transient 0600 cnf file, zero credentials in command argv
  const remoteMariaDbDumpScript = [
    "set -e",
    "TMP_CNF=$(mktemp /tmp/.dump_auth_XXXXXX.cnf)",
    'chmod 0600 "$TMP_CNF"',
    "trap 'rm -f \"$TMP_CNF\"' EXIT",
    "set -a; . /etc/clinic-os/mariadb-backup.env; set +a",
    'cat << AUTH_EOF > "$TMP_CNF"',
    "[client]",
    "user=${MARIADB_BACKUP_USER}",
    "password=${MARIADB_BACKUP_PASSWORD}",
    "AUTH_EOF",
    'docker cp "$TMP_CNF" clinic-os-production-operations-mariadb-1:/tmp/.dump_auth.cnf',
    "docker exec -i clinic-os-production-operations-mariadb-1 mariadb-dump --defaults-extra-file=/tmp/.dump_auth.cnf --single-transaction --quick _5097540fc825678b",
    "docker exec -i clinic-os-production-operations-mariadb-1 rm -f /tmp/.dump_auth.cnf",
  ].join("\n");

  const remoteMariaDbB64 = Buffer.from(
    remoteMariaDbDumpScript,
    "utf8",
  ).toString("base64");

  const streams = [
    {
      streamId: "MEDPLUM_CLINICAL",
      host: clinicalHost,
      keyPath: clinicalKey,
      command:
        "docker exec -i clinic-os-production-clinical-medplum-postgres-1 pg_dump -U medplum -d medplum --no-owner --no-privileges",
      targetService: "target-medplum",
      restoreCmd: ["psql", "-U", "medplum", "-d", "medplum"],
      adminUser: "medplum",
      makeReadOnlySql: [
        "SET default_transaction_read_only = off;",
        "ALTER DATABASE medplum SET default_transaction_read_only = on;",
        "REVOKE CREATE ON SCHEMA public FROM PUBLIC;",
        "DROP USER IF EXISTS medplum_ro;",
        `CREATE USER medplum_ro WITH PASSWORD '${ephemeralRoPassword}';`,
        "GRANT CONNECT ON DATABASE medplum TO medplum_ro;",
        "GRANT USAGE ON SCHEMA public TO medplum_ro;",
        "GRANT SELECT ON ALL TABLES IN SCHEMA public TO medplum_ro;",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO medplum_ro;",
        "CREATE OR REPLACE FUNCTION abort_any_dml() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''database is read-only: table modifications are forbidden'' USING ERRCODE = ''read_only_sql_transaction''; END;';",
        "DO $$ DECLARE r RECORD; BEGIN FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP EXECUTE format('DROP TRIGGER IF EXISTS prevent_dml ON public.%I;', r.tablename); EXECUTE format('CREATE TRIGGER prevent_dml BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION abort_any_dml();', r.tablename); EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER prevent_dml;', r.tablename); END LOOP; END; $$;",
        "CREATE OR REPLACE FUNCTION abort_any_ddl() RETURNS event_trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''database is read-only: DDL operations are forbidden'' USING ERRCODE = ''read_only_sql_transaction''; END;';",
        "DROP EVENT TRIGGER IF EXISTS prevent_ddl;",
        "CREATE EVENT TRIGGER prevent_ddl ON ddl_command_start EXECUTE FUNCTION abort_any_ddl();",
        "ALTER EVENT TRIGGER prevent_ddl ENABLE ALWAYS;",
      ].join("\n"),
      roUser: "medplum_ro",
      roDb: "medplum",
      verifyQueries: [
        {
          sql: "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';",
          label: "medplum_public_table_count",
          minExpected: 1,
        },
        {
          sql: 'SELECT count(*) FROM "User";',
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
      adminUser: "clinic_int",
      makeReadOnlySql: [
        "SET default_transaction_read_only = off;",
        "ALTER DATABASE clinic_integration SET default_transaction_read_only = on;",
        "REVOKE CREATE ON SCHEMA public FROM PUBLIC;",
        "DROP USER IF EXISTS integration_ro;",
        `CREATE USER integration_ro WITH PASSWORD '${ephemeralRoPassword}';`,
        "GRANT CONNECT ON DATABASE clinic_integration TO integration_ro;",
        "GRANT USAGE ON SCHEMA public TO integration_ro;",
        "GRANT SELECT ON ALL TABLES IN SCHEMA public TO integration_ro;",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO integration_ro;",
        "CREATE OR REPLACE FUNCTION abort_any_dml() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''database is read-only: table modifications are forbidden'' USING ERRCODE = ''read_only_sql_transaction''; END;';",
        "DO $$ DECLARE r RECORD; BEGIN FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP EXECUTE format('DROP TRIGGER IF EXISTS prevent_dml ON public.%I;', r.tablename); EXECUTE format('CREATE TRIGGER prevent_dml BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION abort_any_dml();', r.tablename); EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER prevent_dml;', r.tablename); END LOOP; END; $$;",
        "CREATE OR REPLACE FUNCTION abort_any_ddl() RETURNS event_trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''database is read-only: DDL operations are forbidden'' USING ERRCODE = ''read_only_sql_transaction''; END;';",
        "DROP EVENT TRIGGER IF EXISTS prevent_ddl;",
        "CREATE EVENT TRIGGER prevent_ddl ON ddl_command_start EXECUTE FUNCTION abort_any_ddl();",
        "ALTER EVENT TRIGGER prevent_ddl ENABLE ALWAYS;",
      ].join("\n"),
      roUser: "integration_ro",
      roDb: "clinic_integration",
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
      command: `echo ${remoteMariaDbB64} | base64 -d | bash`,
      targetService: "target-mariadb",
      restoreCmd: ["mariadb", "-u", "root", "_5097540fc825678b"],
      adminUser: "root",
      makeReadOnlySql: [
        "CREATE USER IF NOT EXISTS 'erp_ro'@'%';",
        "GRANT SELECT, SHOW VIEW ON `_5097540fc825678b`.* TO 'erp_ro'@'%';",
        "REVOKE SUPER, READ_ONLY ADMIN ON *.* FROM 'root'@'localhost', 'root'@'%';",
        "REVOKE CREATE, INSERT, UPDATE, DELETE, DROP, ALTER ON *.* FROM 'root'@'localhost', 'root'@'%';",
        "SET GLOBAL read_only = ON;",
        "FLUSH PRIVILEGES;",
      ].join("\n"),
      roUser: "erp_ro",
      roDb: "_5097540fc825678b",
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

  let composeAttempted = false;
  let finalError = null;
  let report = null;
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

    console.log(
      "[T-05] Phase 1: Production database export (read-only) with StrictHostKeyChecking...",
    );
    for (const item of streams) {
      console.log(
        `  -> Exporting stream ${item.streamId} from ${item.host}...`,
      );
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

      // Write 0600 persistent encrypted artifact to temporary secured drill workspace
      const artifactPath = path.join(
        workDir,
        `${item.streamId}.dump.aes256gcm`,
      );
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
        postRestoreReadOnlyVerified: false,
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
    writeFileSync(
      path.join(workDir, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );

    // Phase 3: Launch Local Ephemeral Isolated Target Database Containers (Immutable digests, --pull never)
    console.log(
      "[T-05] Phase 2: Launching isolated recovery targets (internal-only network, no host ports, --pull never)...",
    );
    composeAttempted = true;
    dockerCompose(
      projectName,
      composeEnv,
      ["up", "-d", "--wait", "--pull", "never"],
      {
        encoding: "utf8",
        timeoutMs: 120_000,
        forbiddenSecrets,
      },
    );

    // Phase 4: True Database Restore, Post-Restore Read-Only Enforcement and Negative Write Probe
    console.log(
      "[T-05] Phase 3: Executing true database restore, enforcing read-only state and verifying negative write probes...",
    );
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
      console.log(
        `  -> Restoring ${item.streamId} into ${item.targetService}...`,
      );
      dockerCompose(
        projectName,
        composeEnv,
        ["exec", "-T", item.targetService, ...item.restoreCmd],
        {
          input: decryptedSqlBuffer,
          encoding: "utf8",
          timeoutMs: 180_000,
          forbiddenSecrets,
        },
      );

      // 4. Enforce Read-Only state on the restored database
      console.log(`  -> Enforcing read-only state on ${item.targetService}...`);
      if (item.targetService === "target-mariadb") {
        dockerCompose(
          projectName,
          composeEnv,
          ["exec", "-T", item.targetService, "mariadb", "-u", "root"],
          {
            input: item.makeReadOnlySql,
            encoding: "utf8",
            timeoutMs: 15_000,
            forbiddenSecrets,
          },
        );
      } else {
        const adminUser =
          item.targetService === "target-medplum" ? "medplum" : "clinic_int";
        dockerCompose(
          projectName,
          composeEnv,
          [
            "exec",
            "-T",
            item.targetService,
            "psql",
            "-v",
            "ON_ERROR_STOP=1",
            "-U",
            adminUser,
            "-d",
            item.roDb,
          ],
          {
            input: item.makeReadOnlySql,
            encoding: "utf8",
            timeoutMs: 15_000,
            forbiddenSecrets,
          },
        );
      }

      // 5. Negative Write Probe: Assert that write statements MUST fail in read-only state for BOTH admin and read-only users
      console.log(
        `  -> Executing negative write probes on ${item.streamId} (both admin and read-only users must fail closed)...`,
      );

      const isReadOnlyOrPermissionError = (errMsg) => {
        return (
          /cannot execute .* in a read-only transaction/i.test(errMsg) ||
          /database is read-only/i.test(errMsg) ||
          /permission denied/i.test(errMsg) ||
          /denied to user/i.test(errMsg) ||
          /The MariaDB server is running with the --read-only option/i.test(
            errMsg,
          ) ||
          /Access denied/i.test(errMsg) ||
          /ERROR 1290/i.test(errMsg) ||
          /pg_hba\.conf rejects connection/i.test(errMsg) ||
          /FATAL.*reject/i.test(errMsg)
        );
      };

      const executeNegativeProbe = ({ user, sql, password, label }) => {
        let probeBlocked = false;
        try {
          if (item.targetService === "target-mariadb") {
            dockerCompose(
              projectName,
              composeEnv,
              [
                "exec",
                "-T",
                item.targetService,
                "mariadb",
                "-u",
                user,
                "-D",
                item.roDb,
              ],
              {
                input: sql,
                encoding: "utf8",
                timeoutMs: 15_000,
                forbiddenSecrets,
              },
            );
          } else {
            const env = password
              ? { ...composeEnv, PGPASSWORD: password }
              : composeEnv;
            dockerCompose(
              projectName,
              env,
              [
                "exec",
                "-T",
                item.targetService,
                "psql",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                user,
                "-d",
                item.roDb,
              ],
              {
                input: sql,
                encoding: "utf8",
                timeoutMs: 15_000,
                forbiddenSecrets,
              },
            );
          }
        } catch (err) {
          const caughtErrorMsg = String(err.message ?? err);
          if (isReadOnlyOrPermissionError(caughtErrorMsg)) {
            probeBlocked = true;
          } else {
            throw new Error(
              `Negative write probe [${label}] on ${item.streamId} failed with non-permission error: ${caughtErrorMsg}`,
              { cause: err },
            );
          }
        }
        invariant(
          probeBlocked,
          `CRITICAL SECURITY VIOLATION: Write probe [${label}] unexpectedly succeeded for user ${user} on ${item.streamId}!`,
        );
      };

      // A. Admin user write probes:
      if (item.targetService === "target-mariadb") {
        executeNegativeProbe({
          user: item.adminUser,
          sql: "CREATE TABLE _5097540fc825678b.write_forbidden_probe (id INT PRIMARY KEY);\n",
          label: "admin_direct_create_table",
        });
      } else {
        executeNegativeProbe({
          user: item.adminUser,
          sql: "CREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);\n",
          label: "admin_direct_create_table",
        });
        executeNegativeProbe({
          user: item.adminUser,
          sql: "SET default_transaction_read_only = off;\nCREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);\n",
          label: "admin_bypass_attempt_create_table",
        });
        executeNegativeProbe({
          user: item.adminUser,
          sql: "SET session_replication_role = replica;\nSET default_transaction_read_only = off;\nCREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);\n",
          label: "admin_replica_bypass_create_table",
        });

        // DML probe on existing table: ensure post-lock INSERT is forbidden and row count never increases
        let existingTable = "";
        try {
          existingTable = dockerCompose(
            projectName,
            composeEnv,
            [
              "exec",
              "-T",
              item.targetService,
              "psql",
              "-v",
              "ON_ERROR_STOP=1",
              "-At",
              "-U",
              item.adminUser,
              "-d",
              item.roDb,
              "-c",
              "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename LIMIT 1;",
            ],
            {
              encoding: "utf8",
              timeoutMs: 15_000,
              forbiddenSecrets,
            },
          ).trim();
        } catch {
          existingTable = "";
        }

        if (existingTable) {
          let countBefore = -1;
          try {
            const countOut = dockerCompose(
              projectName,
              composeEnv,
              [
                "exec",
                "-T",
                item.targetService,
                "psql",
                "-v",
                "ON_ERROR_STOP=1",
                "-At",
                "-U",
                item.adminUser,
                "-d",
                item.roDb,
                "-c",
                `SELECT count(*) FROM public."${existingTable}";`,
              ],
              {
                encoding: "utf8",
                timeoutMs: 15_000,
                forbiddenSecrets,
              },
            ).trim();
            countBefore = parseInt(countOut, 10);
          } catch {
            countBefore = -1;
          }

          executeNegativeProbe({
            user: item.adminUser,
            sql: `SET default_transaction_read_only = off;\nINSERT INTO public."${existingTable}" SELECT * FROM public."${existingTable}" LIMIT 1;\n`,
            label: "admin_bypass_attempt_insert_existing_table",
          });

          executeNegativeProbe({
            user: item.adminUser,
            sql: `SET session_replication_role = replica;\nSET default_transaction_read_only = off;\nINSERT INTO public."${existingTable}" SELECT * FROM public."${existingTable}" LIMIT 1;\n`,
            label: "admin_replica_bypass_insert_existing_table",
          });

          if (countBefore >= 0) {
            const countAfterOut = dockerCompose(
              projectName,
              composeEnv,
              [
                "exec",
                "-T",
                item.targetService,
                "psql",
                "-v",
                "ON_ERROR_STOP=1",
                "-At",
                "-U",
                item.adminUser,
                "-d",
                item.roDb,
                "-c",
                `SELECT count(*) FROM public."${existingTable}";`,
              ],
              {
                encoding: "utf8",
                timeoutMs: 15_000,
                forbiddenSecrets,
              },
            ).trim();
            const countAfter = parseInt(countAfterOut, 10);
            invariant(
              countAfter === countBefore,
              `Security anomaly: row count on ${existingTable} increased from ${countBefore} to ${countAfter} after negative probe!`,
            );
          }
        }
      }

      // pg_hba.conf lockdown: reject superuser connections at authentication layer.
      // After SQL-level protections (event triggers, DML triggers, read-only defaults)
      // are verified above, we block the bootstrap superuser from connecting at all.
      // This prevents catalog tampering (UPDATE pg_trigger/pg_event_trigger) and
      // ALTER EVENT TRIGGER DISABLE bypass attacks identified in VR-027005.
      if (item.targetService !== "target-mariadb") {
        console.log(
          `  -> Locking pg_hba.conf to reject superuser ${item.adminUser} connections on ${item.targetService}...`,
        );

        const hbaConfPath = "/var/lib/postgresql/data/pg_hba.conf";

        // Verify the hba_file path matches our expectation
        const actualHbaPath = dockerCompose(
          projectName,
          composeEnv,
          [
            "exec",
            "-T",
            item.targetService,
            "psql",
            "-v",
            "ON_ERROR_STOP=1",
            "-At",
            "-U",
            item.adminUser,
            "-d",
            item.roDb,
            "-c",
            "SHOW hba_file;",
          ],
          {
            encoding: "utf8",
            timeoutMs: 15_000,
            forbiddenSecrets,
          },
        ).trim();
        invariant(
          actualHbaPath === hbaConfPath,
          `Unexpected pg_hba.conf path: expected ${hbaConfPath}, got ${actualHbaPath}`,
        );

        // Insert reject rules at the top of pg_hba.conf (first-match-wins).
        // Three rules cover local (Unix socket), IPv4, and IPv6 connections.
        // docker compose exec runs as root in both official PostgreSQL images.
        // Set ownership on the temporary file before replacing the live file.
        const rejectCmd = buildPostgresHbaRejectCommand(
          item.adminUser,
          hbaConfPath,
        );

        dockerCompose(
          projectName,
          composeEnv,
          ["exec", "-T", item.targetService, "sh", "-c", rejectCmd],
          {
            encoding: "utf8",
            timeoutMs: 15_000,
            forbiddenSecrets,
          },
        );

        // Parse the replaced file while the old rules still allow this admin session.
        // pg_hba_file_rules catches unreadable files and malformed rules before reload.
        const hbaRules = dockerCompose(
          projectName,
          composeEnv,
          [
            "exec",
            "-T",
            item.targetService,
            "psql",
            "-v",
            "ON_ERROR_STOP=1",
            "-At",
            "-F",
            "|",
            "-U",
            item.adminUser,
            "-d",
            item.roDb,
            "-c",
            "SELECT line_number, type, database::text, user_name::text, address, netmask, auth_method, coalesce(error, '') FROM pg_hba_file_rules WHERE line_number <= 3 ORDER BY line_number; SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL;",
          ],
          {
            encoding: "utf8",
            timeoutMs: 15_000,
            forbiddenSecrets,
          },
        )
          .trimEnd()
          .split(/\r?\n/);
        const expectedHbaRules = [
          `1|local|{all}|{${item.adminUser}}|||reject|`,
          `2|host|{all}|{${item.adminUser}}|0.0.0.0|0.0.0.0|reject|`,
          `3|host|{all}|{${item.adminUser}}|::|::|reject|`,
          "0",
        ];
        invariant(
          JSON.stringify(hbaRules) === JSON.stringify(expectedHbaRules),
          `pg_hba.conf rules are unreadable, malformed, or not the expected three reject rules on ${item.targetService}`,
        );

        // A true return from pg_reload_conf() means the signal was sent; the
        // new connection below proves the reject rules were actually loaded.
        const reloadResult = dockerCompose(
          projectName,
          composeEnv,
          [
            "exec",
            "-T",
            item.targetService,
            "psql",
            "-v",
            "ON_ERROR_STOP=1",
            "-At",
            "-U",
            item.adminUser,
            "-d",
            item.roDb,
            "-c",
            "SELECT pg_reload_conf();",
          ],
          {
            encoding: "utf8",
            timeoutMs: 15_000,
            forbiddenSecrets,
          },
        );
        invariant(
          reloadResult.trim() === "t",
          `PostgreSQL rejected pg_reload_conf() on ${item.targetService}`,
        );

        // VR-027006: pg_reload_conf() returns true even when reload fails silently
        // (e.g. Permission denied on pg_hba.conf). We MUST functionally verify
        // that the admin user can no longer connect by attempting a new connection
        // and asserting it is rejected.
        console.log(
          `  -> Verifying pg_hba.conf reload: admin user ${item.adminUser} must be rejected...`,
        );
        let adminConnectionBlocked = false;
        try {
          dockerCompose(
            projectName,
            composeEnv,
            [
              "exec",
              "-T",
              item.targetService,
              "psql",
              "-v",
              "ON_ERROR_STOP=1",
              "-At",
              "-U",
              item.adminUser,
              "-d",
              item.roDb,
              "-c",
              "SELECT 1;",
            ],
            {
              encoding: "utf8",
              timeoutMs: 15_000,
              forbiddenSecrets,
            },
          );
        } catch (err) {
          const errMsg = String(err.message ?? err);
          if (
            errMsg.includes(
              `pg_hba.conf rejects connection for host "[local]", user "${item.adminUser}", database "${item.roDb}"`,
            )
          ) {
            adminConnectionBlocked = true;
          } else {
            throw new Error(
              `pg_hba.conf reload verification got unexpected error: ${errMsg}`,
              { cause: err },
            );
          }
        }
        invariant(
          adminConnectionBlocked,
          `CRITICAL: pg_hba.conf lockdown ineffective — admin user ${item.adminUser} can still connect after reload on ${item.targetService}. Check file ownership (must be postgres:postgres) and server log for reload errors.`,
        );
        console.log(
          `     pg_hba.conf reload verified: admin user ${item.adminUser} connection rejected (PASS)`,
        );

        // Superuser bypass attack probes from VR-027005:
        // These MUST fail with pg_hba.conf connection rejection.
        console.log(
          `  -> Executing superuser bypass attack probes on ${item.streamId} (must fail with pg_hba.conf rejection)...`,
        );

        // Probe 1: Catalog tampering — disable triggers via direct system catalog
        // updates, then attempt DDL and DML (VR-027005 P0-1 attack vector 1)
        executeNegativeProbe({
          user: item.adminUser,
          sql: [
            "SET default_transaction_read_only = off;",
            "UPDATE pg_trigger SET tgenabled = 'D' WHERE tgname = 'prevent_dml';",
            "UPDATE pg_event_trigger SET evtenabled = 'D' WHERE evtname = 'prevent_ddl';",
            "CREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);",
            "",
          ].join("\n"),
          label: "admin_superuser_catalog_tamper",
        });

        // Probe 2: ALTER EVENT TRIGGER DISABLE (VR-027005 P0-1 attack vector 2)
        executeNegativeProbe({
          user: item.adminUser,
          sql: "SET default_transaction_read_only = off;\nALTER EVENT TRIGGER prevent_ddl DISABLE;\n",
          label: "admin_alter_event_trigger_disable",
        });

        console.log(
          `     pg_hba.conf lockdown verified: superuser ${item.adminUser} cannot connect on ${item.streamId} (PASS)`,
        );
      }

      // B. Read-only user write probes:
      if (item.targetService === "target-mariadb") {
        executeNegativeProbe({
          user: item.roUser,
          sql: "CREATE TABLE _5097540fc825678b.write_forbidden_probe (id INT PRIMARY KEY);\n",
          label: "ro_direct_create_table",
        });
      } else {
        executeNegativeProbe({
          user: item.roUser,
          password: ephemeralRoPassword,
          sql: "CREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);\n",
          label: "ro_direct_create_table",
        });
        executeNegativeProbe({
          user: item.roUser,
          password: ephemeralRoPassword,
          sql: "SET default_transaction_read_only = off;\nCREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);\n",
          label: "ro_bypass_attempt_create_table",
        });
        executeNegativeProbe({
          user: item.roUser,
          password: ephemeralRoPassword,
          sql: "SET session_replication_role = replica;\nSET default_transaction_read_only = off;\nCREATE TABLE write_forbidden_probe (id integer PRIMARY KEY);\n",
          label: "ro_replica_bypass_create_table",
        });
      }

      // C. Confirm probe table was NEVER created (must be 0 in information_schema)
      const probeCheckSql =
        "SELECT count(table_name) FROM information_schema.tables WHERE table_name='write_forbidden_probe';\n";
      let probeCheckEnv;
      let probeCheckArgs;
      if (item.targetService === "target-mariadb") {
        probeCheckEnv = composeEnv;
        probeCheckArgs = [
          "exec",
          "-T",
          item.targetService,
          "mariadb",
          "-u",
          item.roUser,
          "-D",
          item.roDb,
          "-N",
        ];
      } else {
        probeCheckEnv = { ...composeEnv, PGPASSWORD: ephemeralRoPassword };
        probeCheckArgs = [
          "exec",
          "-T",
          item.targetService,
          "psql",
          "-v",
          "ON_ERROR_STOP=1",
          "-At",
          "-U",
          item.roUser,
          "-d",
          item.roDb,
        ];
      }
      const probeCheckOut = dockerCompose(
        projectName,
        probeCheckEnv,
        probeCheckArgs,
        {
          input: probeCheckSql,
          encoding: "utf8",
          timeoutMs: 15_000,
          forbiddenSecrets,
        },
      ).trim();
      invariant(
        parseInt(probeCheckOut, 10) === 0,
        `Security anomaly: probe table was found in database for ${item.streamId}`,
      );

      // D. Verify SELECT 1 succeeds for read-only account
      let select1Args;
      let select1Env;
      if (item.targetService === "target-mariadb") {
        select1Env = composeEnv;
        select1Args = [
          "exec",
          "-T",
          item.targetService,
          "mariadb",
          "-u",
          item.roUser,
          "-D",
          item.roDb,
          "-N",
        ];
      } else {
        select1Env = { ...composeEnv, PGPASSWORD: ephemeralRoPassword };
        select1Args = [
          "exec",
          "-T",
          item.targetService,
          "psql",
          "-v",
          "ON_ERROR_STOP=1",
          "-At",
          "-U",
          item.roUser,
          "-d",
          item.roDb,
        ];
      }
      const select1Out = dockerCompose(projectName, select1Env, select1Args, {
        input: "SELECT 1;\n",
        encoding: "utf8",
        timeoutMs: 15_000,
        forbiddenSecrets,
      }).trim();
      invariant(
        select1Out.includes("1"),
        `SELECT 1 failed for read-only user on ${item.streamId}: got '${select1Out}'`,
      );

      streamRecord.postRestoreReadOnlyVerified = true;
      console.log(
        `     All negative write probes (admin and ro) rejected as expected on ${item.streamId}, table absent confirmed, and SELECT 1 succeeded (PASS)`,
      );

      // 6. Live Read-Only Verification Queries via unprivileged read-only account
      console.log(
        `  -> Running live verification queries on ${item.streamId} via read-only user ${item.roUser}...`,
      );
      const queryResults = {};
      for (const q of item.verifyQueries) {
        let queryArgs;
        let queryEnv;
        if (item.targetService === "target-mariadb") {
          queryEnv = composeEnv;
          queryArgs = [
            "exec",
            "-T",
            item.targetService,
            "mariadb",
            "-u",
            item.roUser,
            "-D",
            item.roDb,
            "-N",
          ];
        } else {
          queryEnv = { ...composeEnv, PGPASSWORD: ephemeralRoPassword };
          queryArgs = [
            "exec",
            "-T",
            item.targetService,
            "psql",
            "-v",
            "ON_ERROR_STOP=1",
            "-At",
            "-U",
            item.roUser,
            "-d",
            item.roDb,
          ];
        }

        const rawOutput = dockerCompose(projectName, queryEnv, queryArgs, {
          input: q.sql,
          encoding: "utf8",
          timeoutMs: 15_000,
          forbiddenSecrets,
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

    console.log(
      "[T-05] All 3 database streams restored, enforced read-only, negative write probes passed, and data verified!",
    );

    const objectives = assessDrillObjectives({
      exportDurationMs: totalExportDurationMs,
      restoreDurationMs: totalRestoreDurationMs,
    });

    report = {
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
        exportDurationSeconds: parseFloat(
          (totalExportDurationMs / 1000).toFixed(3),
        ),
        isolatedRestoreDurationSeconds: parseFloat(
          (totalRestoreDurationMs / 1000).toFixed(3),
        ),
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
        postRestoreReadOnlyVerified: s.postRestoreReadOnlyVerified,
        verificationMetrics: s.verificationMetrics,
        trueRestoreVerified: true,
      })),
      boundariesAndLimitations: [
        "Production continuous RPO remains UNMEASURED_PRODUCTION_OBJECTIVE pending automated cross-region replication scheduler.",
        "Live Shanghai COS object storage and Tencent Cloud KMS lifecycle remain WITHHELD.",
        "No live production traffic or public port modification occurred during this drill.",
        "All restored database containers, volumes, networks, and temporary credentials are fully destroyed upon drill completion.",
      ],
    };
  } catch (error) {
    finalError = error;
  } finally {
    console.log(
      "[T-05] Cleanup phase: tearing down ephemeral lab and validating zero residue (containers, volumes, networks)...",
    );
    let cleanupError = null;

    if (composeAttempted) {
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

    // Verify zero container, volume, and network residue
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
        [
          "volume",
          "ls",
          "--filter",
          `name=${projectName}`,
          "--format",
          "{{.Name}}",
        ],
        { encoding: "utf8" },
      ).trim();
      invariant(
        leftoverVolumes === "",
        `Found leftover volume residue for project ${projectName}: ${leftoverVolumes}`,
      );

      const leftoverNetworks = runCommand(
        "docker",
        [
          "network",
          "ls",
          "--filter",
          `name=${projectName}`,
          "--format",
          "{{.Name}}",
        ],
        { encoding: "utf8" },
      ).trim();
      invariant(
        leftoverNetworks === "",
        `Found leftover network residue for project ${projectName}: ${leftoverNetworks}`,
      );
    } catch (err) {
      if (!cleanupError) cleanupError = err;
    }

    // Securely remove temporary workdir
    try {
      const resolvedWorkDir = path.resolve(workDir);
      rmSync(resolvedWorkDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
      invariant(
        !existsSync(resolvedWorkDir),
        "Workdir cleanup failed: directory still exists",
      );
    } catch (err) {
      if (!cleanupError) cleanupError = err;
    }

    if (cleanupError && !finalError) {
      finalError = new Error(
        `Drill cleanup failed with fail-closed violation: ${cleanupError.message}`,
        { cause: cleanupError },
      );
    }
  }

  if (finalError) {
    throw finalError;
  }

  return report;
}

const isMainModule = Boolean(
  process.argv[1] &&
  path.resolve(fileURLToPath(import.meta.url)).toLowerCase() ===
    path.resolve(process.argv[1]).toLowerCase(),
);

if (isMainModule) {
  if (process.argv.includes("--self-test")) {
    const res = runSelfTest();
    console.log(`T-05 Recovery Drill Self-Test: ${res.status}`);
    process.exit(0);
  }

  runProductionT05Drill()
    .then((drillReport) => {
      console.log(JSON.stringify(drillReport, null, 2));
      console.log("T-05 Production Backup & Isolated Restore Drill: PASS");
    })
    .catch((err) => {
      console.error("T-05 Drill Failed:", err);
      process.exit(1);
    });
}
