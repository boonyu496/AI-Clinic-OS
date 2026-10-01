/** G1-05-C / ACI-0300: isolated synthetic recovery and migration drill. */
import { spawnSync } from "node:child_process";
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoSecretInArgv,
  verifyBackupForRestore,
  verifySignedImageManifest,
  verifyTarImageArchive,
} from "./drill-guards.mjs";
import { runImageImportDrill } from "./run-image-import-drill.mjs";
import { encryptBackup } from "./run-recovery-drill.mjs";
import { planForward } from "../../../scripts/migration-lab/run-migration-lab.mjs";

const ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const hash = (bytes) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const metadata = {
  classification: "SYNTHETIC_TEST_ONLY",
  region: "ap-shanghai",
  encryption: "AES-256-GCM",
  stream: "MEDPLUM_CLINICAL",
};

function invariant(ok, reason) {
  if (!ok) throw new Error(reason);
}

export function runSelfTest() {
  const key = randomBytes(32);
  const plain = Buffer.from("SYNTHETIC_NO_PATIENT_DATA");
  const envelope = encryptBackup(plain, key, randomBytes(12), metadata);
  const expected = hash(plain);
  const probes = [];
  const reject = (id, action) => {
    let blocked = false;
    try {
      action();
    } catch {
      blocked = true;
    }
    invariant(blocked, `${id} accepted`);
    probes.push({ id, status: "PASS", evidenceLevel: "SELF_TEST_ONLY" });
  };
  invariant(
    verifyBackupForRestore(envelope, key, metadata, expected).equals(plain),
    "Valid backup rejected",
  );
  const ciphertext = Buffer.from(envelope);
  ciphertext[ciphertext.length - 1] ^= 1;
  reject("CIPHERTEXT_CORRUPTION", () =>
    verifyBackupForRestore(ciphertext, key, metadata, expected),
  );
  const tag = Buffer.from(envelope);
  tag[12] ^= 1;
  reject("AUTH_TAG_CORRUPTION", () =>
    verifyBackupForRestore(tag, key, metadata, expected),
  );
  reject("TRUNCATED_ENVELOPE", () =>
    verifyBackupForRestore(envelope.subarray(0, 20), key, metadata, expected),
  );
  reject("PLAINTEXT_DIGEST_MISMATCH", () =>
    verifyBackupForRestore(envelope, key, metadata, `sha256:${"0".repeat(64)}`),
  );
  reject("WRONG_REGION", () =>
    verifyBackupForRestore(
      envelope,
      key,
      { ...metadata, region: "ap-beijing" },
      expected,
    ),
  );
  reject("UNENCRYPTED_POLICY", () =>
    verifyBackupForRestore(
      envelope,
      key,
      { ...metadata, encryption: "NONE" },
      expected,
    ),
  );
  invariant(
    !verifyTarImageArchive(Buffer.alloc(512)).ok,
    "Truncated tar accepted",
  );
  const fake = Buffer.alloc(512);
  fake.write("ustar", 257);
  invariant(
    !verifyTarImageArchive(fake).ok &&
      !verifyTarImageArchive(Buffer.from([0x1f, 0x8b, 0, 0])).ok,
    "Fake image archive accepted",
  );
  probes.push({
    id: "CORRUPTED_IMAGE_ARCHIVE",
    status: "PASS",
    evidenceLevel: "SELF_TEST_ONLY",
  });
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const repository = "postgres",
    imageTag = "synthetic",
    digest = expected;
  const signature = sign(
    null,
    Buffer.from(`${repository}\n${imageTag}\n${digest}\n`),
    privateKey,
  ).toString("base64");
  const manifest = { repository, tag: imageTag, digest, signature };
  invariant(
    verifySignedImageManifest(manifest, publicKey).ok,
    "Valid signature rejected",
  );
  invariant(
    !verifySignedImageManifest(
      { ...manifest, signature: Buffer.alloc(64).toString("base64") },
      publicKey,
    ).ok,
    "Forged signature accepted",
  );
  probes.push({
    id: "FORGED_SIGNATURE",
    status: "PASS",
    evidenceLevel: "SELF_TEST_ONLY",
  });
  const files = [{ name: "0001.sql", checksum: "1".repeat(64) }];
  invariant(
    !planForward(files, [{ name: "0001.sql", checksum: "2".repeat(64) }]).ok,
    "Tampered migration ledger accepted",
  );
  probes.push({
    id: "MIGRATION_CHECKSUM_MISMATCH",
    status: "PASS",
    evidenceLevel: "SELF_TEST_ONLY",
  });
  invariant(
    planForward(files, [
      { name: "0001.sql", checksum: files[0].checksum },
      { name: "0001.sql", checksum: files[0].checksum },
    ]).errorCode === "DUPLICATE_LEDGER_ROW",
    "Duplicate ledger accepted",
  );
  probes.push({
    id: "DUPLICATE_LEDGER_ROW",
    status: "PASS",
    evidenceLevel: "SELF_TEST_ONLY",
  });
  assertNoSecretInArgv("psql", ["-p", "5432"]);
  reject("SECRET_IN_ARGV", () => assertNoSecretInArgv("mysql", ["-pSecret"]));
  return {
    status: "PASS",
    evidenceLevel: "SELF_TEST_ONLY",
    probesCount: probes.length,
    probes,
  };
}

function executeChild(relativePath, args = []) {
  const commandArgs = [relativePath, ...args];
  assertNoSecretInArgv("node", commandArgs);
  const result = spawnSync(process.execPath, commandArgs, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    timeout: 900000,
    windowsHide: true,
  });
  if (result.status !== 0)
    throw new Error(`${relativePath} failed; check isolated lab logs`);
  try {
    return JSON.parse(result.stdout);
  } catch {
    throw new Error(`${relativePath} returned no structured evidence`);
  }
}

export function runFullDrill() {
  const selfTest = runSelfTest();
  const recovery = executeChild(
    "infra/operations/recovery-lab/run-recovery-drill.mjs",
  );
  invariant(
    recovery.verification?.exactMatch &&
      recovery.verification?.zeroDirtyWritesBeforeRestore &&
      recovery.verification.negativeProbes?.length >= 6,
    "Recovery database proof incomplete",
  );
  const migration = executeChild(
    "scripts/migration-lab/run-migration-lab.mjs",
    ["--no-evidence-file"],
  );
  invariant(
    migration.verification?.intentionalFailureRolledBack &&
      migration.verification?.checksumMismatchFailClosed,
    "Migration database proof incomplete",
  );
  const image = runImageImportDrill();
  invariant(
    image.validImportSucceeded &&
      image.zeroResidualImageTags &&
      image.zeroResidualContainers &&
      image.negativeProbes.length >= 6,
    "Docker image import proof incomplete",
  );
  const rpo = recovery.objectives?.rpo;
  const rto = recovery.objectives?.rto;
  invariant(
    Number.isFinite(rpo?.measuredSeconds) &&
      Number.isFinite(rto?.measuredSeconds) &&
      rpo.passed &&
      rto.passed,
    "RPO/RTO unavailable or exceeded",
  );
  return {
    schemaVersion: "2.0.0",
    workItemId: "ACI-0300",
    group: "G1-05-C",
    slug: "MIG-BACKUP-01",
    status: "PASS",
    evidenceGrade: "ISOLATED_SYNTHETIC_LAB",
    classification: "SYNTHETIC_NO_PATIENT_DATA",
    productionReady: false,
    executedAt: new Date().toISOString(),
    recovery,
    migration,
    image,
    selfTest,
    measuredObjectives: {
      rpoSeconds: rpo.measuredSeconds,
      rtoSeconds: rto.measuredSeconds,
      rpoTargetSeconds: rpo.targetSeconds,
      rtoTargetSeconds: rto.targetSeconds,
    },
    securityGuards: {
      secretFreeArgvEnforcedAtSpawn: true,
      stopNoWriteBeforeRestoreAndImport: true,
    },
    limitations: [
      "No production data or topology was tested.",
      "Ephemeral lab signing key does not establish production release provenance.",
      "Independent validation and human owner acceptance remain pending.",
    ],
  };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isMain) {
  try {
    console.log(
      JSON.stringify(
        process.argv.includes("--self-test") ? runSelfTest() : runFullDrill(),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(
      JSON.stringify(
        {
          workItemId: "ACI-0300",
          status: "FAILED",
          errorCode: "DRILL_FAILED",
          safeDefault: "STOP_NO_WRITE",
          detail: error.message,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}
