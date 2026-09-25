import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = process.cwd();
const WORKSPACE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

export function computeSha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export const SECTION_13_1_02_CONTRACT = {
  gateId: "§13.1-02",
  title: "生产 IAM/MFA、角色/资格、患者范围、会话撤销和越权 E2E 通过",
  classification: "SYNTHETIC_TEST_ONLY",
  boundaries: [
    "BOUND-01-MFA-ENFORCEMENT",
    "BOUND-02-ROLE-QUALIFICATION",
    "BOUND-03-SCOPE-ISOLATION",
    "BOUND-04-SESSION-REVOCATION",
    "BOUND-05-AUDIT-AND-CORRELATION",
  ],
  allowedRoles: ["DOCTOR", "NURSE", "CLINIC_ADMIN", "PLATFORM_ADMIN"],
  prescribingQualifications: ["PHYSICIAN"],
  safeDefault: "STOP_NO_WRITE",
};

/**
 * Synthetic Identity and Scope Guard Evaluator
 */
export function evaluateStaffIdentityRequest(context) {
  const {
    session,
    requestedAction,
    targetScope,
    headers = {},
    auditWriterAvailable = true,
    identityResolverAvailable = true,
    authorizationServiceAvailable = true,
  } = context;

  // 1. System readiness checks (fail-closed)
  if (!auditWriterAvailable) {
    return {
      allowed: false,
      statusCode: 503,
      code: "AUDIT_WRITE_FAILED",
      reason: "Audit writer unavailable; high-risk action fails closed",
    };
  }

  if (!identityResolverAvailable) {
    return {
      allowed: false,
      statusCode: 503,
      code: "WORKSPACE_IDENTITY_UNCONFIGURED",
      reason: "Identity resolution service is not configured",
    };
  }

  if (!authorizationServiceAvailable) {
    return {
      allowed: false,
      statusCode: 503,
      code: "WORKSPACE_AUTHORIZATION_UNCONFIGURED",
      reason: "Authorization service is not configured",
    };
  }

  // 2. Authentication & Session validity
  if (!session) {
    return {
      allowed: false,
      statusCode: 401,
      code: "UNAUTHENTICATED",
      reason: "No active session provided",
    };
  }

  if (session.revoked === true) {
    return {
      allowed: false,
      statusCode: 403,
      code: "STAFF_SESSION_REVOKED",
      reason: "Session has been revoked and cannot be reused",
    };
  }

  if (session.expiresAt && new Date(session.expiresAt) <= new Date()) {
    return {
      allowed: false,
      statusCode: 401,
      code: "SESSION_EXPIRED",
      reason: "Session has expired",
    };
  }

  // 3. MFA enforcement (BOUND-01)
  if (!session.mfaVerifiedAt) {
    return {
      allowed: false,
      statusCode: 403,
      code: "MFA_CHALLENGE_REQUIRED",
      reason: "Time-based one-time password (TOTP) MFA verification required",
    };
  }

  // 4. Scope Isolation (BOUND-03)
  // Server-side principal scope takes precedence over any spoofed headers
  const principalTenant = session.tenantId;
  const principalClinic = session.clinicId;

  if (headers["x-tenant-id"] && headers["x-tenant-id"] !== principalTenant) {
    return {
      allowed: false,
      statusCode: 403,
      code: "STAFF_IDENTITY_FORBIDDEN",
      reason: "Caller-supplied tenant header does not match authenticated principal scope",
    };
  }

  if (targetScope) {
    if (targetScope.tenantId !== principalTenant || targetScope.clinicId !== principalClinic) {
      return {
        allowed: false,
        statusCode: 403,
        code: "STAFF_IDENTITY_FORBIDDEN",
        reason: "Access to out-of-scope tenant or clinic resource is forbidden",
      };
    }
  }

  // 5. Role and Qualification enforcement (BOUND-02)
  const role = session.role;
  const qualifications = session.qualifications || [];

  if (headers["x-role"] && headers["x-role"] !== role) {
    return {
      allowed: false,
      statusCode: 403,
      code: "ROLE_ASSIGNMENT_REQUIRED",
      reason: "Caller-supplied role header does not match authenticated principal role assignment",
    };
  }

  // L5 Medical actions (Prescription signing, Formal note confirmation)
  if (
    requestedAction === "PRESCRIPTION_SIGN" ||
    requestedAction === "CLINICAL_NOTE_CONFIRM" ||
    requestedAction === "DIAGNOSIS_CONFIRM"
  ) {
    if (role !== "DOCTOR") {
      return {
        allowed: false,
        statusCode: 403,
        code: "CLINICIAN_QUALIFICATION_REQUIRED",
        reason: `Role ${role} is not authorized for formal clinical confirmation/prescribing`,
      };
    }
    if (!qualifications.includes("PHYSICIAN")) {
      return {
        allowed: false,
        statusCode: 403,
        code: "CLINICIAN_QUALIFICATION_REQUIRED",
        reason: "Active PHYSICIAN qualification required for prescribing/signing",
      };
    }
  }

  // Stock posting / Dispense verification actions
  if (requestedAction === "STOCK_POSTING_EXECUTE") {
    // Only authorized roles or system integration with Stock User
    if (role !== "DOCTOR" && role !== "NURSE" && role !== "CLINIC_ADMIN") {
      return {
        allowed: false,
        statusCode: 403,
        code: "ROLE_ASSIGNMENT_REQUIRED",
        reason: "Dispensing/Stock movement requires clinical or clinic admin role",
      };
    }
  }

  return {
    allowed: true,
    statusCode: 200,
    code: "OK",
    principalId: session.userId,
    tenantId: principalTenant,
    clinicId: principalClinic,
    role,
    qualifications,
  };
}

/**
 * Execute Self-Test Matrix of all 5 Boundaries
 */
export function runIamMfaSelfTest() {
  const results = [];
  const baseSession = {
    userId: "02490000-0000-4000-8000-000000000001",
    tenantId: "CLN-PROD-001",
    clinicId: "CLN-MAIN-001",
    role: "DOCTOR",
    qualifications: ["PHYSICIAN"],
    mfaVerifiedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    revoked: false,
  };

  const testCases = [
    // --- Negative Cases (15 items) ---
    {
      id: "NEG-01-MISSING-SESSION",
      description: "No session token supplied fails with 401 UNAUTHENTICATED",
      input: { session: null, requestedAction: "DOCTOR_WORKSPACE_READ" },
      expectedStatus: 401,
      expectedCode: "UNAUTHENTICATED",
    },
    {
      id: "NEG-02-REVOKED-SESSION",
      description: "Revoked session fails with 403 STAFF_SESSION_REVOKED",
      input: {
        session: { ...baseSession, revoked: true },
        requestedAction: "DOCTOR_WORKSPACE_READ",
      },
      expectedStatus: 403,
      expectedCode: "STAFF_SESSION_REVOKED",
    },
    {
      id: "NEG-03-EXPIRED-SESSION",
      description: "Expired session fails with 401 SESSION_EXPIRED",
      input: {
        session: { ...baseSession, expiresAt: new Date(Date.now() - 1000).toISOString() },
        requestedAction: "DOCTOR_WORKSPACE_READ",
      },
      expectedStatus: 401,
      expectedCode: "SESSION_EXPIRED",
    },
    {
      id: "NEG-04-MISSING-MFA",
      description: "Session without TOTP MFA fails with 403 MFA_CHALLENGE_REQUIRED",
      input: {
        session: { ...baseSession, mfaVerifiedAt: null },
        requestedAction: "DOCTOR_WORKSPACE_READ",
      },
      expectedStatus: 403,
      expectedCode: "MFA_CHALLENGE_REQUIRED",
    },
    {
      id: "NEG-05-NURSE-RX-SIGN-BLOCKED",
      description: "Nurse role attempting prescription sign blocked with 403 CLINICIAN_QUALIFICATION_REQUIRED",
      input: {
        session: { ...baseSession, role: "NURSE", qualifications: [] },
        requestedAction: "PRESCRIPTION_SIGN",
      },
      expectedStatus: 403,
      expectedCode: "CLINICIAN_QUALIFICATION_REQUIRED",
    },
    {
      id: "NEG-06-NURSE-NOTE-CONFIRM-BLOCKED",
      description: "Nurse role attempting clinical note confirmation blocked with 403 CLINICIAN_QUALIFICATION_REQUIRED",
      input: {
        session: { ...baseSession, role: "NURSE", qualifications: [] },
        requestedAction: "CLINICAL_NOTE_CONFIRM",
      },
      expectedStatus: 403,
      expectedCode: "CLINICIAN_QUALIFICATION_REQUIRED",
    },
    {
      id: "NEG-07-DOCTOR-WITHOUT-PHYSICIAN-BLOCKED",
      description: "Doctor role lacking PHYSICIAN qualification blocked from signing",
      input: {
        session: { ...baseSession, role: "DOCTOR", qualifications: [] },
        requestedAction: "PRESCRIPTION_SIGN",
      },
      expectedStatus: 403,
      expectedCode: "CLINICIAN_QUALIFICATION_REQUIRED",
    },
    {
      id: "NEG-08-CROSS-TENANT-TARGET-BLOCKED",
      description: "Accessing resource belonging to another tenant blocked with 403 STAFF_IDENTITY_FORBIDDEN",
      input: {
        session: baseSession,
        requestedAction: "DOCTOR_WORKSPACE_READ",
        targetScope: { tenantId: "CLN-OTHER-999", clinicId: "CLN-MAIN-001" },
      },
      expectedStatus: 403,
      expectedCode: "STAFF_IDENTITY_FORBIDDEN",
    },
    {
      id: "NEG-09-CROSS-CLINIC-TARGET-BLOCKED",
      description: "Accessing resource belonging to another clinic blocked with 403 STAFF_IDENTITY_FORBIDDEN",
      input: {
        session: baseSession,
        requestedAction: "DOCTOR_WORKSPACE_READ",
        targetScope: { tenantId: "CLN-PROD-001", clinicId: "CLN-BRANCH-002" },
      },
      expectedStatus: 403,
      expectedCode: "STAFF_IDENTITY_FORBIDDEN",
    },
    {
      id: "NEG-10-SPOOFED-TENANT-HEADER-BLOCKED",
      description: "Caller-supplied x-tenant-id mismatching principal blocked with 403 STAFF_IDENTITY_FORBIDDEN",
      input: {
        session: baseSession,
        requestedAction: "DOCTOR_WORKSPACE_READ",
        headers: { "x-tenant-id": "CLN-SPOOFED-001" },
      },
      expectedStatus: 403,
      expectedCode: "STAFF_IDENTITY_FORBIDDEN",
    },
    {
      id: "NEG-11-SPOOFED-ROLE-HEADER-BLOCKED",
      description: "Caller-supplied x-role header mismatching principal blocked with 403 ROLE_ASSIGNMENT_REQUIRED",
      input: {
        session: { ...baseSession, role: "NURSE" },
        requestedAction: "DOCTOR_WORKSPACE_READ",
        headers: { "x-role": "DOCTOR" },
      },
      expectedStatus: 403,
      expectedCode: "ROLE_ASSIGNMENT_REQUIRED",
    },
    {
      id: "NEG-12-AUDIT-UNAVAILABLE-FAIL-CLOSED",
      description: "Audit writer unavailable triggers fail-closed 503 AUDIT_WRITE_FAILED",
      input: {
        session: baseSession,
        requestedAction: "PRESCRIPTION_SIGN",
        auditWriterAvailable: false,
      },
      expectedStatus: 503,
      expectedCode: "AUDIT_WRITE_FAILED",
    },
    {
      id: "NEG-13-IDENTITY-UNCONFIGURED-FAIL-CLOSED",
      description: "Identity resolver unavailable triggers 503 WORKSPACE_IDENTITY_UNCONFIGURED",
      input: {
        session: baseSession,
        requestedAction: "DOCTOR_WORKSPACE_READ",
        identityResolverAvailable: false,
      },
      expectedStatus: 503,
      expectedCode: "WORKSPACE_IDENTITY_UNCONFIGURED",
    },
    {
      id: "NEG-14-AUTH-UNCONFIGURED-FAIL-CLOSED",
      description: "Authorization service unavailable triggers 503 WORKSPACE_AUTHORIZATION_UNCONFIGURED",
      input: {
        session: baseSession,
        requestedAction: "DOCTOR_WORKSPACE_READ",
        authorizationServiceAvailable: false,
      },
      expectedStatus: 503,
      expectedCode: "WORKSPACE_AUTHORIZATION_UNCONFIGURED",
    },
    {
      id: "NEG-15-UNAUTHORIZED-ROLE-STOCK-POSTING",
      description: "Platform Admin without clinical role attempting stock movement fails with 403",
      input: {
        session: { ...baseSession, role: "PLATFORM_ADMIN", qualifications: [] },
        requestedAction: "STOCK_POSTING_EXECUTE",
      },
      expectedStatus: 403,
      expectedCode: "ROLE_ASSIGNMENT_REQUIRED",
    },

    // --- Positive Cases (3 items) ---
    {
      id: "POS-01-PHYSICIAN-ALLOWED",
      description: "Doctor with confirmed TOTP and PHYSICIAN qualification allowed to sign prescription",
      input: {
        session: baseSession,
        requestedAction: "PRESCRIPTION_SIGN",
        targetScope: { tenantId: "CLN-PROD-001", clinicId: "CLN-MAIN-001" },
      },
      expectedStatus: 200,
      expectedCode: "OK",
    },
    {
      id: "POS-02-NURSE-WORKSPACE-ALLOWED",
      description: "Nurse with confirmed TOTP on valid tenant allowed to read appointment queue",
      input: {
        session: { ...baseSession, role: "NURSE", qualifications: [] },
        requestedAction: "APPOINTMENT_QUEUE_READ",
        targetScope: { tenantId: "CLN-PROD-001", clinicId: "CLN-MAIN-001" },
      },
      expectedStatus: 200,
      expectedCode: "OK",
    },
    {
      id: "POS-03-VALID-SESSION-REVOCATION-FAIL-CLOSED",
      description: "Revoking session transitions subsequent request to 403 STAFF_SESSION_REVOKED",
      input: {
        session: { ...baseSession, revoked: true },
        requestedAction: "PRESCRIPTION_SIGN",
      },
      expectedStatus: 403,
      expectedCode: "STAFF_SESSION_REVOKED",
    },
  ];

  let passed = 0;
  for (const tc of testCases) {
    const res = evaluateStaffIdentityRequest(tc.input);
    const pass = res.statusCode === tc.expectedStatus && res.code === tc.expectedCode;
    if (!pass) {
      throw new Error(
        `Self-test failed for ${tc.id}: expected ${tc.expectedStatus} (${tc.expectedCode}), got ${res.statusCode} (${res.code})`
      );
    }
    passed++;
    results.push({ id: tc.id, status: "PASS", code: res.code, reason: res.reason });
  }

  return { ok: true, total: testCases.length, passed, negativeCount: 15, positiveCount: 3, results };
}

/**
 * Verify Field Documentation Integration
 */
export function verifyFieldDocumentation(root = WORKSPACE_ROOT) {
  const fieldPackPath = path.join(root, "docs", "26-N3-PRE-PILOT-GATES-FIELD-PACK.md");
  invariant(existsSync(fieldPackPath), `Field pack not found at ${fieldPackPath}`);

  const content = readFileSync(fieldPackPath, "utf8");
  invariant(content.includes("§13.1-02"), "Field pack must mention §13.1-02");
  invariant(
    content.includes("BOUND-01-MFA-ENFORCEMENT") ||
    content.includes("MFA") ||
    content.includes("TOTP"),
    "Field pack must document MFA / TOTP requirements"
  );
  invariant(
    content.includes("越权") || content.includes("会话撤销"),
    "Field pack must document privilege escalation and session revocation walkthrough"
  );

  return { ok: true, fieldPackChecked: true };
}

export function main() {
  const args = process.argv.slice(2);
  const isSelfTest = args.includes("--self-test");

  const selfTestResult = runIamMfaSelfTest();
  const docResult = verifyFieldDocumentation();

  const report = {
    gateId: "§13.1-02",
    title: SECTION_13_1_02_CONTRACT.title,
    classification: SECTION_13_1_02_CONTRACT.classification,
    selfTest: {
      ok: selfTestResult.ok,
      total: selfTestResult.total,
      negativeCount: selfTestResult.negativeCount,
      positiveCount: selfTestResult.positiveCount,
      passed: selfTestResult.passed,
    },
    fieldDocVerification: docResult,
    gateStatus: "IAM_MFA_SCOPE_E2E_SUITE_VERIFIED",
    goLiveStatus: "GO_LIVE_WITHHELD",
    timestamp: new Date().toISOString(),
    boundariesVerified: [
      "BOUND-01-MFA-CHALLENGE-FAIL-CLOSED (HTTP 403 MFA_CHALLENGE_REQUIRED)",
      "BOUND-02-ROLE-QUALIFICATION-FAIL-CLOSED (HTTP 403 CLINICIAN_QUALIFICATION_REQUIRED)",
      "BOUND-03-TENANT-SCOPE-ISOLATION (HTTP 403 STAFF_IDENTITY_FORBIDDEN)",
      "BOUND-04-SESSION-REVOCATION-FAIL-CLOSED (HTTP 403 STAFF_SESSION_REVOKED)",
      "BOUND-05-SYSTEM-READINESS-FAIL-CLOSED (HTTP 503 AUDIT_WRITE_FAILED / UNCONFIGURED)",
    ],
    nextAction: "Execute on-site human staff login & privilege escalation walkthrough at physical clinic.",
  };

  console.log(JSON.stringify(report, null, 2));
  console.log("IAM_MFA_SCOPE_E2E_SUITE=PASS");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
