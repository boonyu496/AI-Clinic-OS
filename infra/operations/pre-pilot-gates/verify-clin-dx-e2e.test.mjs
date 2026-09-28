import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  G1_02_D_SCOPE_CONTRACT,
  computeSha256,
  evaluateClinDxRequest,
} from "./verify-clin-dx-e2e.mjs";

test("G1_02_D_SCOPE_CONTRACT exports valid gate metadata", () => {
  assert.equal(G1_02_D_SCOPE_CONTRACT.gateId, "G1-02-D");
  assert.equal(G1_02_D_SCOPE_CONTRACT.slug, "CLIN-DX-01");
  assert.equal(G1_02_D_SCOPE_CONTRACT.classification, "SYNTHETIC_MODEL_ONLY");
  assert.deepEqual(G1_02_D_SCOPE_CONTRACT.mappedLedgerItems, [
    "SCOPE-CLIN-03",
    "SCOPE-CLIN-04",
  ]);
  assert.deepEqual(G1_02_D_SCOPE_CONTRACT.allowedDoctorRoles, ["DOCTOR"]);
  assert.deepEqual(G1_02_D_SCOPE_CONTRACT.prescribingQualifications, [
    "PHYSICIAN",
  ]);
});

test("computeSha256 correctly calculates SHA-256 digests", () => {
  const hash = computeSha256("test-data");
  assert.equal(typeof hash, "string");
  assert.equal(hash.length, 64);
  assert.equal(
    hash,
    "a186000422feab857329c684e9fe91412b1a5db084100b37a98cfc95b62aa867",
  );
});

test("evaluateClinDxRequest enforces fail-closed on audit failure for note confirm", () => {
  const result = evaluateClinDxRequest({
    session: {
      scope: { tenantId: "tenant-a", clinicId: "clinic-1" },
      role: "DOCTOR",
      qualifications: ["PHYSICIAN"],
    },
    targetScope: { tenantId: "tenant-a", clinicId: "clinic-1" },
    requestedAction: "NOTE_CONFIRM",
    headers: { "idempotency-key": "k1" },
    encounterId: "enc-1",
    auditWriterAvailable: false,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.statusCode, 503);
  assert.equal(result.code, "CLINICAL_AUDIT_WRITE_FAILED");
});

test("evaluateClinDxRequest denies non-doctor from confirming note", () => {
  const result = evaluateClinDxRequest({
    session: {
      scope: { tenantId: "tenant-a", clinicId: "clinic-1" },
      role: "NURSE",
      qualifications: ["NURSE"],
    },
    targetScope: { tenantId: "tenant-a", clinicId: "clinic-1" },
    requestedAction: "NOTE_CONFIRM",
    headers: { "idempotency-key": "k1" },
    encounterId: "enc-1",
  });
  assert.equal(result.allowed, false);
  assert.equal(result.statusCode, 403);
  assert.equal(result.code, "CLINICAL_INSUFFICIENT_QUALIFICATION");
});

test("evaluateClinDxRequest abstains on medication candidates when encounter has no confirmed diagnosis", () => {
  const result = evaluateClinDxRequest({
    session: {
      scope: { tenantId: "tenant-a", clinicId: "clinic-1" },
      role: "DOCTOR",
      qualifications: ["PHYSICIAN"],
    },
    targetScope: { tenantId: "tenant-a", clinicId: "clinic-1" },
    requestedAction: "MEDICATION_CANDIDATES_QUERY",
    encounterId: "enc-1",
    existingConditionsInScope: [],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.statusCode, 200);
  assert.equal(result.code, "MEDICATION_CANDIDATES_ABSTAINED");
  assert.equal(result.data.abstention.code, "NO_CONFIRMED_DIAGNOSIS");
  assert.equal(result.data.candidateCount, 0);
});

test("evaluateClinDxRequest permits medication candidates when encounter has confirmed diagnosis", () => {
  const result = evaluateClinDxRequest({
    session: {
      scope: { tenantId: "tenant-a", clinicId: "clinic-1" },
      role: "DOCTOR",
      qualifications: ["PHYSICIAN"],
    },
    targetScope: { tenantId: "tenant-a", clinicId: "clinic-1" },
    requestedAction: "MEDICATION_CANDIDATES_QUERY",
    encounterId: "enc-1",
    existingConditionsInScope: [
      {
        id: "cond-1",
        encounterId: "enc-1",
        verificationStatus: "confirmed",
      },
    ],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.statusCode, 200);
  assert.equal(result.code, "MEDICATION_CANDIDATES_PROPOSED");
  assert.equal(result.data.candidateCount > 0, true);
  assert.equal(result.data.abstention, null);
});

test("verify-clin-dx-e2e.mjs runs --self-test CLI successfully", () => {
  const scriptPath = fileURLToPath(
    new URL("./verify-clin-dx-e2e.mjs", import.meta.url),
  );
  const child = spawnSync("node", [scriptPath, "--self-test"], {
    encoding: "utf8",
  });
  assert.equal(child.status, 0);
  assert.match(child.stdout, /CLIN_DX_MODEL_SELF_TEST=PASS/);
  assert.match(child.stdout, /"gateId":\s*"G1-02-D"/);
});
