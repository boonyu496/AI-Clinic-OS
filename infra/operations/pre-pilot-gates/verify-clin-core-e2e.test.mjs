import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  G1_02_C_SCOPE_CONTRACT,
  computeSha256,
  evaluateClinCoreRequest,
} from "./verify-clin-core-e2e.mjs";

test("G1_02_C_SCOPE_CONTRACT exports valid gate metadata", () => {
  assert.equal(G1_02_C_SCOPE_CONTRACT.gateId, "G1-02-C");
  assert.equal(G1_02_C_SCOPE_CONTRACT.slug, "CLIN-CORE-01");
  assert.equal(G1_02_C_SCOPE_CONTRACT.classification, "MODEL_SELF_TEST_ONLY");
  assert.deepEqual(G1_02_C_SCOPE_CONTRACT.allowedWorkspaceRoles, [
    "DOCTOR",
    "NURSE",
  ]);
  assert.deepEqual(G1_02_C_SCOPE_CONTRACT.prescribingQualifications, [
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

test("evaluateClinCoreRequest enforces fail-closed on audit failure", () => {
  const result = evaluateClinCoreRequest({
    session: {
      scope: { tenantId: "tenant-a", clinicId: "clinic-1" },
      role: "DOCTOR",
    },
    requestedAction: "PATIENT_CONFIRM",
    auditWriterAvailable: false,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.statusCode, 503);
  assert.equal(result.code, "PATIENT_CONFIRMATION_AUDIT_FAILED");
});

test("evaluateClinCoreRequest denies cross-tenant access", () => {
  const result = evaluateClinCoreRequest({
    session: {
      scope: { tenantId: "tenant-a", clinicId: "clinic-1" },
      role: "DOCTOR",
    },
    targetScope: {
      tenantId: "tenant-b",
      clinicId: "clinic-1",
    },
    requestedAction: "PATIENT_SEARCH",
    searchCriteria: { name: "合成患者" },
  });
  assert.equal(result.allowed, false);
  assert.equal(result.statusCode, 403);
  assert.equal(result.code, "CLINICAL_ACCESS_FORBIDDEN");
});

test("evaluateClinCoreRequest requires human confirmation on search candidates", () => {
  const result = evaluateClinCoreRequest({
    session: {
      scope: { tenantId: "tenant-a", clinicId: "clinic-1" },
      role: "DOCTOR",
    },
    targetScope: {
      tenantId: "tenant-a",
      clinicId: "clinic-1",
    },
    requestedAction: "PATIENT_SEARCH",
    searchCriteria: { name: "李合成" },
    existingPatientsInScope: [
      {
        id: "pat-01",
        tenantId: "tenant-a",
        clinicId: "clinic-1",
        name: "李合成",
        birthDate: "1980-01-01",
        phone: "138****0001",
      },
      {
        id: "pat-02",
        tenantId: "tenant-a",
        clinicId: "clinic-1",
        name: "李合成",
        birthDate: "1992-05-15",
        phone: "139****0002",
      },
    ],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.requiresHumanConfirmation, true);
});

test("CLI requires explicit arguments or --self-test", () => {
  const script = fileURLToPath(
    new URL("./verify-clin-core-e2e.mjs", import.meta.url),
  );
  const noArgsResult = spawnSync(process.execPath, [script], {
    encoding: "utf8",
  });
  assert.notEqual(noArgsResult.status, 0);
  assert.match(
    noArgsResult.stderr,
    /Usage: --self-test \| --local-http-contract/u,
  );

  const selfTestResult = spawnSync(process.execPath, [script, "--self-test"], {
    encoding: "utf8",
  });
  assert.equal(selfTestResult.status, 0);
  assert.match(selfTestResult.stdout, /CLIN_CORE_MODEL_SELF_TEST=PASS/u);
});
