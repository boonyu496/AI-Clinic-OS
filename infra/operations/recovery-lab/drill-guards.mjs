import { createDecipheriv, createHash, verify } from "node:crypto";
import { gunzipSync } from "node:zlib";

export function assertNoSecretInArgv(command, args, forbidden = []) {
  const executable = String(command).toLowerCase();
  const mysqlCommand =
    /(?:^|\/)mysql(?:admin|dump)?(?:\.exe)?$|(?:^|\/)mariadb(?:\.exe)?$/.test(
      executable,
    ) || args.some((arg) => /^(?:mysql|mariadb)(?:\.exe)?$/i.test(String(arg)));
  for (const arg of args) {
    const value = String(arg);
    if (
      /^--password(?:=|$)/i.test(value) ||
      /^(?:MYSQL_PWD|PGPASSWORD)=/i.test(value) ||
      forbidden.some((secret) => secret && value.includes(secret)) ||
      (mysqlCommand && /^-p\S+/.test(value))
    ) {
      throw new Error("SECRET_IN_ARGV: credential argument rejected");
    }
  }
}

export function verifyTarImageArchive(input) {
  try {
    if (!Buffer.isBuffer(input)) throw new Error("not a buffer");
    const tar =
      input[0] === 0x1f && input[1] === 0x8b ? gunzipSync(input) : input;
    if (tar.length < 1536 || tar.length % 512 !== 0)
      throw new Error("truncated archive");
    let offset = 0;
    let manifestFound = false;
    let entries = 0;
    let repoTags = [];
    while (offset < tar.length) {
      const header = tar.subarray(offset, offset + 512);
      if (header.every((byte) => byte === 0)) {
        if (
          offset + 1024 > tar.length ||
          !tar.subarray(offset).every((byte) => byte === 0)
        ) {
          throw new Error("missing tar terminator");
        }
        if (!manifestFound || entries === 0)
          throw new Error("missing Docker manifest");
        return {
          ok: true,
          status: "ARCHIVE_STRUCTURE_VALID",
          entries,
          repoTags,
        };
      }
      if (header.subarray(257, 262).toString() !== "ustar")
        throw new Error("invalid tar magic");
      const stored = parseInt(
        header.subarray(148, 156).toString().replace(/\0| /g, "").trim(),
        8,
      );
      const sum = header.reduce(
        (total, byte, index) =>
          total + (index >= 148 && index < 156 ? 32 : byte),
        0,
      );
      if (!Number.isSafeInteger(stored) || stored !== sum)
        throw new Error("invalid tar checksum");
      const size = parseInt(
        header.subarray(124, 136).toString().replace(/\0| /g, "").trim() || "0",
        8,
      );
      if (!Number.isSafeInteger(size) || size < 0)
        throw new Error("invalid tar size");
      const name = header.subarray(0, 100).toString().split("\0")[0];
      const next = offset + 512 + Math.ceil(size / 512) * 512;
      if (next + 1024 > tar.length) throw new Error("truncated member");
      if (name === "manifest.json") {
        const manifest = JSON.parse(
          tar.subarray(offset + 512, offset + 512 + size).toString(),
        );
        if (
          !Array.isArray(manifest) ||
          !manifest.length ||
          !manifest.every(
            (item) =>
              typeof item.Config === "string" &&
              Array.isArray(item.Layers) &&
              Array.isArray(item.RepoTags),
          )
        ) {
          throw new Error("invalid Docker manifest");
        }
        repoTags = manifest.flatMap((item) => item.RepoTags);
        manifestFound = true;
      }
      entries++;
      offset = next;
    }
    throw new Error("missing tar terminator");
  } catch {
    return {
      ok: false,
      errorCode: "CORRUPTED_IMAGE_ARCHIVE",
      safeDefault: "STOP_NO_WRITE",
    };
  }
}

export function verifySignedImageManifest(manifest, trustedPublicKey) {
  const reject = {
    ok: false,
    errorCode: "UNTRUSTED_IMAGE_MANIFEST_REJECTED",
    safeDefault: "STOP_NO_WRITE",
  };
  const approvedRepositories = [
    "ai-clinic/medplum-server",
    "ai-clinic/integration-service",
    "ai-clinic/erpnext-custom",
    "ai-clinic/doctor-web",
    "postgres",
    "redis",
    "mariadb",
    "caddy",
  ];
  if (
    !manifest ||
    !trustedPublicKey ||
    !/^sha256:[a-f0-9]{64}$/.test(manifest.digest ?? "") ||
    !approvedRepositories.includes(manifest.repository) ||
    !/^[a-zA-Z0-9._-]+$/.test(manifest.tag ?? "") ||
    typeof manifest.signature !== "string"
  )
    return reject;
  try {
    const message = Buffer.from(
      `${manifest.repository}\n${manifest.tag}\n${manifest.digest}\n`,
    );
    return verify(
      null,
      message,
      trustedPublicKey,
      Buffer.from(manifest.signature, "base64"),
    )
      ? { ok: true, status: "MANIFEST_VERIFIED" }
      : reject;
  } catch {
    return reject;
  }
}

export function verifyBackupForRestore(
  envelope,
  key,
  metadata,
  expectedPlaintextSha256,
) {
  const allowed =
    metadata?.classification === "SYNTHETIC_TEST_ONLY" &&
    metadata.region === "ap-shanghai" &&
    metadata.encryption === "AES-256-GCM" &&
    [
      "MEDPLUM_CLINICAL",
      "ERPNEXT_OPERATIONAL",
      "INTEGRATION_MAPPING_AUDIT",
    ].includes(metadata.stream);
  if (
    !allowed ||
    !/^sha256:[a-f0-9]{64}$/.test(expectedPlaintextSha256 ?? "")
  ) {
    throw new Error("BACKUP_POLICY_REJECTED: STOP_NO_WRITE");
  }
  if (!Buffer.isBuffer(envelope) || envelope.length < 29)
    throw new Error("BACKUP_TRUNCATED: STOP_NO_WRITE");
  const plaintext = decryptAuthenticated(envelope, key, metadata);
  const actual = `sha256:${createHash("sha256").update(plaintext).digest("hex")}`;
  if (actual !== expectedPlaintextSha256)
    throw new Error("BACKUP_DIGEST_MISMATCH: STOP_NO_WRITE");
  return plaintext;
}

export function backupMetadataAad(metadata) {
  return Buffer.from(
    JSON.stringify({
      classification: metadata.classification,
      region: metadata.region,
      encryption: metadata.encryption,
      stream: metadata.stream,
    }),
  );
}

function decryptAuthenticated(envelope, key, metadata) {
  const iv = envelope.subarray(0, 12);
  const tag = envelope.subarray(12, 28);
  const ciphertext = envelope.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(backupMetadataAad(metadata));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
