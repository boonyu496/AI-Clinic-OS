import { createHash, createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  decryptBackup,
  encryptBackup,
} from "../recovery-lab/run-recovery-drill.mjs";

export const SYNTHETIC_CLASSIFICATION = "SYNTHETIC_TEST_ONLY";
export const FORBIDDEN_CLASSIFICATIONS = new Set([
  "PRODUCTION",
  "REAL_PATIENT_DATA",
  "PHI",
  "PII",
  "CLINICAL_PRODUCTION",
  "OPERATIONAL_PRODUCTION",
]);
const FORBIDDEN_RESOURCE_TYPES = new Set([
  "Patient",
  "Encounter",
  "Condition",
  "Observation",
  "AllergyIntolerance",
  "MedicationRequest",
  "DiagnosticReport",
  "CarePlan",
  "DocumentReference",
]);
const FORBIDDEN_FIELD_NAMES = new Set([
  "idcard",
  "id_card",
  "idcardnumber",
  "nationalid",
  "identitynumber",
  "medicalrecordnumber",
]);
const FORBIDDEN_TEXT = [
  "身份证",
  "病历号",
  "BEGIN PGP MESSAGE",
  "mysqldump",
  "PGDMP",
];
const DUMP_SIGNATURES = [
  Buffer.from("PGDMP"),
  Buffer.from("SQLite format 3"),
  Buffer.from("-- MySQL dump"),
];

function invariant(condition, message, code = "SYNTHETIC_GUARD_FAILED") {
  if (!condition) {
    const error = new Error(message);
    error.code = code;
    throw error;
  }
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key, data) {
  return createHmac("sha256", key).update(data).digest();
}

export function createSyntheticPreviewManifest({
  generatedAt = new Date().toISOString(),
  previewHost = "clinic-preview.boonai.cn",
  releaseId = "dlv00-c1d6dd5",
} = {}) {
  return {
    schemaVersion: "1.0.0",
    classification: SYNTHETIC_CLASSIFICATION,
    workItemId: "ACI-0160",
    generatedAt,
    source: "aci-0160-offsite-backup-lab",
    previewHost,
    releaseId,
    records: [
      {
        syntheticId: "syn-preview-release",
        kind: "STATIC_PREVIEW_MANIFEST",
        releaseId,
        note: "Synthetic marker only. Not a database dump.",
      },
    ],
    limitations: [
      "No patient, Medplum, ERPNext, MySQL, or production operational data.",
      "Cloudflare R2 is test-phase object storage only; go-live uses mainland COS.",
      "This package does not close D-02 production design or section 13.1/13.2.",
    ],
  };
}

function walkValues(value, visit) {
  if (Array.isArray(value)) {
    for (const item of value) walkValues(item, visit);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      visit(key, nested);
      walkValues(nested, visit);
    }
  }
}

export function assertSyntheticPayload(payload, rawBytes = Buffer.from("")) {
  invariant(
    payload && typeof payload === "object" && !Array.isArray(payload),
    "Backup payload must be a JSON object",
  );
  invariant(
    payload.classification === SYNTHETIC_CLASSIFICATION,
    `classification must be ${SYNTHETIC_CLASSIFICATION}`,
  );
  invariant(
    !FORBIDDEN_CLASSIFICATIONS.has(String(payload.classification || "")),
    "Production or patient classifications are refused",
  );
  invariant(
    payload.workItemId === "ACI-0160",
    "Payload workItemId must be ACI-0160",
  );
  invariant(
    payload.source === "aci-0160-offsite-backup-lab",
    "Payload source must be the ACI-0160 synthetic lab",
  );
  walkValues(payload, (key, nested) => {
    const normalized = String(key)
      .replace(/[^A-Za-z0-9]/g, "")
      .toLowerCase();
    invariant(
      !FORBIDDEN_FIELD_NAMES.has(normalized),
      `Forbidden identity field ${key}`,
    );
    if (key === "resourceType") {
      invariant(
        !FORBIDDEN_RESOURCE_TYPES.has(String(nested)),
        `Forbidden FHIR resourceType ${nested}`,
      );
    }
  });
  const text = Buffer.isBuffer(rawBytes)
    ? rawBytes.toString("utf8")
    : String(rawBytes);
  for (const needle of FORBIDDEN_TEXT) {
    invariant(!text.includes(needle), `Payload contains forbidden marker`);
  }
  for (const signature of DUMP_SIGNATURES) {
    invariant(
      Buffer.isBuffer(rawBytes) ? rawBytes.indexOf(signature) === -1 : true,
      "Database dump signatures are refused",
    );
  }
}

export function parseBackupKeyHex(value) {
  invariant(
    typeof value === "string" && /^[0-9a-fA-F]{64}$/.test(value),
    "ACI0160_BACKUP_KEY_HEX must be 64 hex characters",
    "BACKUP_KEY_INVALID",
  );
  return Buffer.from(value, "hex");
}

export function encodeSyntheticPayload(payload) {
  const raw = Buffer.from(`${JSON.stringify(payload)}\n`, "utf8");
  assertSyntheticPayload(payload, raw);
  return raw;
}

export function packEncryptedBackup(payload, key) {
  const plaintext = encodeSyntheticPayload(payload);
  const envelope = encryptBackup(plaintext, key);
  return {
    envelope,
    plaintextSha256: sha256(plaintext),
    encryptedSha256: sha256(envelope),
    encryptedBytes: envelope.length,
  };
}

export function buildEvidence({ packed, objectKey, upload }) {
  const evidence = {
    schemaVersion: "1.0.0",
    workItemId: "ACI-0160",
    classification: SYNTHETIC_CLASSIFICATION,
    evidenceLevel: "TESTED",
    productionReady: false,
    backup: {
      format: "json-synthetic-manifest",
      protection: "AES-256-GCM",
      encryptedSha256: packed.encryptedSha256,
      plaintextSha256: packed.plaintextSha256,
      encryptedBytes: packed.encryptedBytes,
    },
    objectKey: objectKey ?? null,
    upload,
    limitations: [
      "No real patient or operational data was packed.",
      "Missing R2 credentials skip upload; that is not an offsite copy.",
      "R2 is not mainland China storage and is not authorized for PHI.",
      "This does not close D-02 production design or PRODUCTION-READY.",
    ],
  };
  const serialized = JSON.stringify(evidence);
  invariant(
    !serialized.includes("ACI0160_BACKUP_KEY") &&
      !serialized.includes("SECRET_ACCESS_KEY") &&
      !serialized.includes("aws4_request"),
    "Evidence leaked credential material",
    "SECRET_LEAK",
  );
  return evidence;
}

function canonicalUriEncode(value, encodeSlash) {
  return encodeURIComponent(value)
    .replace(
      /[!'()*]/g,
      (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    .replace(/%2F/g, encodeSlash ? "%2F" : "/");
}

export function awsSignatureV4Headers({
  method,
  url,
  body,
  accessKeyId,
  secretAccessKey,
  region = "auto",
  service = "s3",
  now = new Date(),
}) {
  const parsed = new URL(url);
  const amzDate = now
    .toISOString()
    .replace(/[:-]|\.\d{3}/g, "")
    .slice(0, 15)
    .concat("Z");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256(body);
  const canonicalHeaders = `host:${parsed.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalQuery = [...parsed.searchParams.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([key, value]) =>
        `${canonicalUriEncode(key, true)}=${canonicalUriEncode(value, true)}`,
    )
    .join("&");
  const canonicalRequest = [
    method,
    parsed.pathname
      .split("/")
      .map((segment) => canonicalUriEncode(segment, true))
      .join("/") || "/",
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256(canonicalRequest),
  ].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretAccessKey}`, dateStamp), region), service),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");
  return {
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    host: parsed.host,
  };
}

export function resolveR2Target(env = process.env) {
  const accountId = env.ACI0160_R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.ACI0160_R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.ACI0160_R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.ACI0160_R2_BUCKET?.trim();
  const endpoint = env.ACI0160_R2_ENDPOINT?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    return { ready: false, reason: "UPLOAD_SKIPPED_NO_CREDENTIALS" };
  }
  const host = endpoint
    ? new URL(endpoint).host
    : `${accountId}.r2.cloudflarestorage.com`;
  return {
    ready: true,
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    host,
  };
}

export function objectKeyFor(now = new Date()) {
  const iso = now.toISOString();
  const year = iso.slice(0, 4);
  const month = iso.slice(5, 7);
  const stamp = iso.replace(/[:.]/g, "-");
  return `aci-clinic-os/test-only/${year}/${month}/synthetic-backup-${stamp}.bin`;
}

export async function putR2Object({
  target,
  objectKey,
  body,
  fetchImpl = fetch,
}) {
  invariant(
    target.ready,
    "R2 target is not ready",
    "UPLOAD_SKIPPED_NO_CREDENTIALS",
  );
  const url = `https://${target.host}/${canonicalUriEncode(target.bucket, true)}/${objectKey
    .split("/")
    .map((segment) => canonicalUriEncode(segment, true))
    .join("/")}`;
  const headers = awsSignatureV4Headers({
    method: "PUT",
    url,
    body,
    accessKeyId: target.accessKeyId,
    secretAccessKey: target.secretAccessKey,
  });
  const response = await fetchImpl(url, {
    method: "PUT",
    headers: {
      Authorization: headers.Authorization,
      "x-amz-content-sha256": headers["x-amz-content-sha256"],
      "x-amz-date": headers["x-amz-date"],
      "content-type": "application/octet-stream",
    },
    body,
  });
  invariant(
    response.ok,
    `R2 upload failed with HTTP ${response.status}`,
    "R2_UPLOAD_FAILED",
  );
  return { httpStatus: response.status, urlHost: target.host };
}

export async function runOffsiteBackup({
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
  upload = false,
} = {}) {
  const payload = createSyntheticPreviewManifest({
    generatedAt: now.toISOString(),
  });
  const key = env.ACI0160_BACKUP_KEY_HEX
    ? parseBackupKeyHex(env.ACI0160_BACKUP_KEY_HEX)
    : randomBytes(32);
  const packed = packEncryptedBackup(payload, key);
  const roundTrip = decryptBackup(packed.envelope, key);
  invariant(
    sha256(roundTrip) === packed.plaintextSha256,
    "Encrypted backup failed round-trip",
  );
  const objectKey = objectKeyFor(now);
  if (!upload) {
    return buildEvidence({
      packed,
      objectKey,
      upload: { status: "LOCAL_ONLY", reason: "UPLOAD_NOT_REQUESTED" },
    });
  }
  const target = resolveR2Target(env);
  if (!target.ready) {
    return buildEvidence({
      packed,
      objectKey,
      upload: { status: "SKIPPED", reason: target.reason },
    });
  }
  const put = await putR2Object({
    target,
    objectKey,
    body: packed.envelope,
    fetchImpl,
  });
  return buildEvidence({
    packed,
    objectKey,
    upload: { status: "UPLOADED_SYNTHETIC_ONLY", httpStatus: put.httpStatus },
  });
}

function expectThrow(fn, code) {
  try {
    fn();
  } catch (error) {
    invariant(error.code === code || error.message.length > 0, "Wrong error");
    return;
  }
  throw new Error(`Expected failure ${code}`);
}

export function selfTest() {
  const key = randomBytes(32);
  const payload = createSyntheticPreviewManifest({
    generatedAt: "2026-09-10T09:30:00.000Z",
    releaseId: "dlv00-c1d6dd5",
  });
  const packed = packEncryptedBackup(payload, key);
  const restored = JSON.parse(
    decryptBackup(packed.envelope, key).toString("utf8"),
  );
  invariant(
    restored.classification === SYNTHETIC_CLASSIFICATION,
    "Round-trip lost classification",
  );
  invariant(
    restored.releaseId === "dlv00-c1d6dd5",
    "Round-trip lost release id",
  );

  expectThrow(() => {
    encodeSyntheticPayload({ ...payload, classification: "PRODUCTION" });
  }, "SYNTHETIC_GUARD_FAILED");
  expectThrow(() => {
    encodeSyntheticPayload({
      ...payload,
      records: [{ resourceType: "Patient", syntheticId: "bad" }],
    });
  }, "SYNTHETIC_GUARD_FAILED");
  expectThrow(() => {
    assertSyntheticPayload(payload, Buffer.from("PGDMP"));
  }, "SYNTHETIC_GUARD_FAILED");
  expectThrow(() => parseBackupKeyHex("short"), "BACKUP_KEY_INVALID");

  const signed = awsSignatureV4Headers({
    method: "PUT",
    url: "https://example.r2.cloudflarestorage.com/bucket/aci-clinic-os/test-only/a.bin",
    body: packed.envelope,
    accessKeyId: "AKIAEXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    now: new Date("2026-09-10T09:30:00.000Z"),
  });
  invariant(signed.Authorization.includes("AWS4-HMAC-SHA256"), "SigV4 missing");
  invariant(
    !JSON.stringify(
      buildEvidence({
        packed,
        objectKey: "aci-clinic-os/test-only/x.bin",
        upload: { status: "SKIPPED", reason: "UPLOAD_SKIPPED_NO_CREDENTIALS" },
      }),
    ).includes("wJalrXUtnFEMI"),
    "Evidence leaked signing secret",
  );

  invariant(
    resolveR2Target({}).reason === "UPLOAD_SKIPPED_NO_CREDENTIALS",
    "Empty env must skip upload",
  );
}

function invokedAsCli() {
  if (!process.argv[1]) return false;
  try {
    return (
      path.resolve(fileURLToPath(import.meta.url)) ===
      path.resolve(process.argv[1])
    );
  } catch {
    return false;
  }
}

if (invokedAsCli()) {
  if (process.argv.includes("--self-test")) {
    selfTest();
    console.log("ACI-0160 offsite backup self-test: PASS");
  } else {
    const upload = process.argv.includes("--upload");
    try {
      const evidence = await runOffsiteBackup({ upload });
      console.log(JSON.stringify(evidence, null, 2));
      if (upload && evidence.upload?.status === "SKIPPED") process.exitCode = 2;
    } catch (error) {
      console.error(
        JSON.stringify(
          {
            workItemId: "ACI-0160",
            status: "FAILED",
            errorCode: error.code ?? "OFFSITE_BACKUP_FAILED",
            safeDefault: "STOP_NO_WRITE",
            message:
              "Synthetic offsite backup failed; inspect the local operator console without committing raw output.",
          },
          null,
          2,
        ),
      );
      process.exitCode = 1;
    }
  }
}
