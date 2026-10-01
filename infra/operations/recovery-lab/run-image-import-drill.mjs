import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoSecretInArgv,
  verifySignedImageManifest,
  verifyTarImageArchive,
} from "./drill-guards.mjs";

const sha256 = (bytes) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
function docker(args, expectFailure = false) {
  assertNoSecretInArgv("docker", args);
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: 300000,
    windowsHide: true,
  });
  if (!expectFailure && result.status !== 0)
    throw new Error(`Docker image lab command failed: ${args[0]}`);
  return result;
}

export function runImageImportDrill() {
  const repository = "postgres";
  const tag = `aci0300-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const image = `${repository}:${tag}`;
  const temp = mkdtempSync(path.join(os.tmpdir(), "aci0300-image-"));
  const archivePath = path.join(temp, "image.tar");
  let created = false;
  const absent = () => docker(["image", "inspect", image], true).status !== 0;
  const noContainers = () =>
    !docker([
      "ps",
      "-a",
      "--filter",
      `ancestor=${image}`,
      "--format",
      "{{.ID}}",
    ]).stdout.trim();
  try {
    docker(["image", "inspect", "postgres:17-alpine"]);
    if (!absent()) throw new Error("Synthetic image tag already exists");
    docker(["tag", "postgres:17-alpine", image]);
    created = true;
    docker(["save", "--output", archivePath, image]);
    const archive = readFileSync(archivePath);
    docker(["image", "rm", image]);
    created = false;
    if (!absent()) throw new Error("Synthetic image tag remained after save");

    const digest = sha256(archive);
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const signatureFor = (repo, version, hash) =>
      sign(
        null,
        Buffer.from(`${repo}\n${version}\n${hash}\n`),
        privateKey,
      ).toString("base64");
    const manifest = {
      repository,
      tag,
      digest,
      signature: signatureFor(repository, tag, digest),
    };
    const preflight = (bytes, claim) => {
      const structure = verifyTarImageArchive(bytes);
      if (!structure.ok) return structure;
      if (!structure.repoTags.includes(`${claim.repository}:${claim.tag}`))
        return {
          ok: false,
          errorCode: "ARCHIVE_TAG_MISMATCH",
          safeDefault: "STOP_NO_WRITE",
        };
      if (sha256(bytes) !== claim.digest)
        return {
          ok: false,
          errorCode: "IMAGE_DIGEST_MISMATCH",
          safeDefault: "STOP_NO_WRITE",
        };
      return verifySignedImageManifest(claim, publicKey);
    };
    const probes = [];
    const reject = (id, bytes, claim) => {
      const result = preflight(bytes, claim);
      if (result.ok || !absent() || !noContainers())
        throw new Error(`${id} did not stop before docker load`);
      probes.push({ id, errorCode: result.errorCode, zeroImportedTags: true });
    };
    const brokenTar = Buffer.alloc(512);
    brokenTar.write("ustar", 257);
    reject("TRUNCATED_TAR", brokenTar, manifest);
    reject("FAKE_GZIP", Buffer.from([0x1f, 0x8b, 0, 0]), manifest);
    const corrupt = Buffer.from(archive);
    corrupt[Math.min(1024, corrupt.length - 1)] ^= 0xff;
    reject("ARCHIVE_CORRUPTION", corrupt, manifest);
    reject("DIGEST_MISMATCH", archive, {
      ...manifest,
      digest: `sha256:${"0".repeat(64)}`,
    });
    reject("UNTRUSTED_REPOSITORY", archive, {
      ...manifest,
      repository: "attacker/image",
    });
    reject("FORGED_SIGNER", archive, {
      ...manifest,
      signature: Buffer.alloc(64).toString("base64"),
    });
    reject("ARCHIVE_TAG_MISMATCH", archive, {
      ...manifest,
      tag: "unexpected-synthetic-tag",
      signature: signatureFor(repository, "unexpected-synthetic-tag", digest),
    });
    const valid = preflight(archive, manifest);
    if (!valid.ok)
      throw new Error(
        `Valid Docker archive failed preflight: ${valid.errorCode}`,
      );
    docker(["load", "--input", archivePath]);
    created = true;
    if (absent())
      throw new Error("Verified image import did not create expected tag");
    docker(["image", "rm", image]);
    created = false;
    if (!absent() || !noContainers())
      throw new Error("Synthetic image tag remained after cleanup");
    return {
      evidenceLevel: "ISOLATED_DOCKER_IMAGE_LAB",
      classification: "SYNTHETIC_NO_PATIENT_DATA",
      archiveSha256: digest,
      archiveBytes: archive.length,
      preflightStatus: valid.status,
      signature: "ED25519_EPHEMERAL_LAB_TRUST_ROOT",
      negativeProbes: probes,
      validImportSucceeded: true,
      zeroResidualImageTags: true,
      zeroResidualContainers: true,
      productionReady: false,
    };
  } finally {
    if (created) docker(["image", "rm", image], true);
    rmSync(temp, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase()
) {
  try {
    console.log(JSON.stringify(runImageImportDrill(), null, 2));
  } catch {
    console.error(
      JSON.stringify({
        status: "FAILED",
        errorCode: "IMAGE_IMPORT_DRILL_FAILED",
        safeDefault: "STOP_NO_WRITE",
      }),
    );
    process.exitCode = 1;
  }
}
