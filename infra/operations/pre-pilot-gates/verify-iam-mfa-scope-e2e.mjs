import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  title: "§13.1-02 IAM/MFA 合成策略自检（现场 E2E 未验证）",
  classification: "SYNTHETIC_POLICY_SELF_TEST_ONLY",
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
  } = context ?? {};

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

  if (session.active !== true) {
    return { allowed: false, statusCode: 403, code: "USER_ACCOUNT_INACTIVE" };
  }

  const expiresAt = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return {
      allowed: false,
      statusCode: 401,
      code: "SESSION_EXPIRED",
      reason: "Session has expired",
    };
  }

  // 3. MFA enforcement (BOUND-01)
  const mfaVerifiedAt = Date.parse(session.mfaVerifiedAt);
  if (
    !Number.isFinite(mfaVerifiedAt) ||
    mfaVerifiedAt > Date.now() ||
    mfaVerifiedAt > expiresAt
  ) {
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
  if (
    typeof session.userId !== "string" ||
    !session.userId ||
    typeof principalTenant !== "string" ||
    !principalTenant ||
    typeof principalClinic !== "string" ||
    !principalClinic ||
    !targetScope ||
    targetScope.tenantId !== principalTenant ||
    targetScope.clinicId !== principalClinic
  ) {
    return {
      allowed: false,
      statusCode: 403,
      code: "STAFF_IDENTITY_FORBIDDEN",
    };
  }

  if (headers["x-tenant-id"] && headers["x-tenant-id"] !== principalTenant) {
    return {
      allowed: false,
      statusCode: 403,
      code: "STAFF_IDENTITY_FORBIDDEN",
      reason:
        "Caller-supplied tenant header does not match authenticated principal scope",
    };
  }

  // 5. Role and Qualification enforcement (BOUND-02)
  const role = session.role;
  const qualifications = session.qualifications;
  if (
    !SECTION_13_1_02_CONTRACT.allowedRoles.includes(role) ||
    !Array.isArray(qualifications)
  ) {
    return {
      allowed: false,
      statusCode: 403,
      code: "ROLE_ASSIGNMENT_REQUIRED",
    };
  }

  if (headers["x-role"] && headers["x-role"] !== role) {
    return {
      allowed: false,
      statusCode: 403,
      code: "ROLE_ASSIGNMENT_REQUIRED",
      reason:
        "Caller-supplied role header does not match authenticated principal role assignment",
    };
  }

  const allowedActions = new Set([
    "DOCTOR_WORKSPACE_READ",
    "APPOINTMENT_QUEUE_READ",
    "ENCOUNTER_CREATE",
    "PRESCRIPTION_SIGN",
    "CLINICAL_NOTE_CONFIRM",
    "DIAGNOSIS_CONFIRM",
    "STOCK_POSTING_EXECUTE",
  ]);
  if (!allowedActions.has(requestedAction)) {
    return { allowed: false, statusCode: 403, code: "ACTION_NOT_ALLOWED" };
  }
  if (requestedAction === "DOCTOR_WORKSPACE_READ" && role !== "DOCTOR") {
    return {
      allowed: false,
      statusCode: 403,
      code: "ROLE_ASSIGNMENT_REQUIRED",
    };
  }
  if (
    requestedAction === "APPOINTMENT_QUEUE_READ" &&
    !["DOCTOR", "NURSE", "CLINIC_ADMIN"].includes(role)
  ) {
    return {
      allowed: false,
      statusCode: 403,
      code: "ROLE_ASSIGNMENT_REQUIRED",
    };
  }
  if (
    requestedAction === "ENCOUNTER_CREATE" &&
    !["DOCTOR", "NURSE"].includes(role)
  ) {
    return {
      allowed: false,
      statusCode: 403,
      code: "ROLE_ASSIGNMENT_REQUIRED",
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
        reason:
          "Active PHYSICIAN qualification required for prescribing/signing",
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
        reason:
          "Dispensing/Stock movement requires clinical or clinic admin role",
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
    active: true,
  };
  const baseScope = {
    tenantId: baseSession.tenantId,
    clinicId: baseSession.clinicId,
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
        session: {
          ...baseSession,
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        },
        requestedAction: "DOCTOR_WORKSPACE_READ",
      },
      expectedStatus: 401,
      expectedCode: "SESSION_EXPIRED",
    },
    {
      id: "NEG-04-MISSING-MFA",
      description:
        "Session without TOTP MFA fails with 403 MFA_CHALLENGE_REQUIRED",
      input: {
        session: { ...baseSession, mfaVerifiedAt: null },
        requestedAction: "DOCTOR_WORKSPACE_READ",
      },
      expectedStatus: 403,
      expectedCode: "MFA_CHALLENGE_REQUIRED",
    },
    {
      id: "NEG-05-NURSE-RX-SIGN-BLOCKED",
      description:
        "Nurse role attempting prescription sign blocked with 403 CLINICIAN_QUALIFICATION_REQUIRED",
      input: {
        session: { ...baseSession, role: "NURSE", qualifications: [] },
        requestedAction: "PRESCRIPTION_SIGN",
      },
      expectedStatus: 403,
      expectedCode: "CLINICIAN_QUALIFICATION_REQUIRED",
    },
    {
      id: "NEG-06-NURSE-NOTE-CONFIRM-BLOCKED",
      description:
        "Nurse role attempting clinical note confirmation blocked with 403 CLINICIAN_QUALIFICATION_REQUIRED",
      input: {
        session: { ...baseSession, role: "NURSE", qualifications: [] },
        requestedAction: "CLINICAL_NOTE_CONFIRM",
      },
      expectedStatus: 403,
      expectedCode: "CLINICIAN_QUALIFICATION_REQUIRED",
    },
    {
      id: "NEG-07-DOCTOR-WITHOUT-PHYSICIAN-BLOCKED",
      description:
        "Doctor role lacking PHYSICIAN qualification blocked from signing",
      input: {
        session: { ...baseSession, role: "DOCTOR", qualifications: [] },
        requestedAction: "PRESCRIPTION_SIGN",
      },
      expectedStatus: 403,
      expectedCode: "CLINICIAN_QUALIFICATION_REQUIRED",
    },
    {
      id: "NEG-08-CROSS-TENANT-TARGET-BLOCKED",
      description:
        "Accessing resource belonging to another tenant blocked with 403 STAFF_IDENTITY_FORBIDDEN",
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
      description:
        "Accessing resource belonging to another clinic blocked with 403 STAFF_IDENTITY_FORBIDDEN",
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
      description:
        "Caller-supplied x-tenant-id mismatching principal blocked with 403 STAFF_IDENTITY_FORBIDDEN",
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
      description:
        "Caller-supplied x-role header mismatching principal blocked with 403 ROLE_ASSIGNMENT_REQUIRED",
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
      description:
        "Audit writer unavailable triggers fail-closed 503 AUDIT_WRITE_FAILED",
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
      description:
        "Identity resolver unavailable triggers 503 WORKSPACE_IDENTITY_UNCONFIGURED",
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
      description:
        "Authorization service unavailable triggers 503 WORKSPACE_AUTHORIZATION_UNCONFIGURED",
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
      description:
        "Platform Admin without clinical role attempting stock movement fails with 403",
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
      description:
        "Doctor with confirmed TOTP and PHYSICIAN qualification allowed to sign prescription",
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
      description:
        "Nurse with confirmed TOTP on valid tenant allowed to read appointment queue",
      input: {
        session: { ...baseSession, role: "NURSE", qualifications: [] },
        requestedAction: "APPOINTMENT_QUEUE_READ",
        targetScope: { tenantId: "CLN-PROD-001", clinicId: "CLN-MAIN-001" },
      },
      expectedStatus: 200,
      expectedCode: "OK",
    },
    {
      id: "POS-03-NURSE-ENCOUNTER-CREATE-ALLOWED",
      description:
        "Active nurse may create an Encounter under the existing RBAC contract",
      input: {
        session: { ...baseSession, role: "NURSE", qualifications: [] },
        requestedAction: "ENCOUNTER_CREATE",
      },
      expectedStatus: 200,
      expectedCode: "OK",
    },
    ...[
      [
        "NEG-16-MALFORMED-SESSION-TIMES",
        {
          session: {
            ...baseSession,
            expiresAt: "not-a-timestamp",
            mfaVerifiedAt: "not-a-timestamp",
          },
          requestedAction: "PRESCRIPTION_SIGN",
        },
        "SESSION_EXPIRED",
      ],
      [
        "NEG-17-MISSING-EXPIRY",
        {
          session: { ...baseSession, expiresAt: undefined },
          requestedAction: "PRESCRIPTION_SIGN",
        },
        "SESSION_EXPIRED",
      ],
      [
        "NEG-18-INVALID-MFA-TIME",
        {
          session: { ...baseSession, mfaVerifiedAt: "not-a-timestamp" },
          requestedAction: "PRESCRIPTION_SIGN",
        },
        "MFA_CHALLENGE_REQUIRED",
      ],
      [
        "NEG-19-UNKNOWN-ACTION",
        {
          session: baseSession,
          requestedAction: "UNREGISTERED_PRIVILEGED_WRITE",
        },
        "ACTION_NOT_ALLOWED",
      ],
      [
        "NEG-20-GUEST-WORKSPACE",
        {
          session: { ...baseSession, role: "GUEST" },
          requestedAction: "DOCTOR_WORKSPACE_READ",
        },
        "ROLE_ASSIGNMENT_REQUIRED",
      ],
      [
        "NEG-21-MISSING-TARGET-SCOPE",
        {
          session: baseSession,
          requestedAction: "PRESCRIPTION_SIGN",
          targetScope: null,
        },
        "STAFF_IDENTITY_FORBIDDEN",
      ],
      [
        "NEG-22-INACTIVE-USER",
        {
          session: { ...baseSession, active: false },
          requestedAction: "PRESCRIPTION_SIGN",
        },
        "USER_ACCOUNT_INACTIVE",
      ],
    ].map(([id, input, expectedCode]) => ({
      id,
      description: id,
      input,
      expectedStatus: expectedCode === "SESSION_EXPIRED" ? 401 : 403,
      expectedCode,
    })),
  ];

  let passed = 0;
  for (const tc of testCases) {
    const res = evaluateStaffIdentityRequest({
      targetScope: baseScope,
      ...tc.input,
    });
    const pass =
      res.statusCode === tc.expectedStatus && res.code === tc.expectedCode;
    if (!pass) {
      throw new Error(
        `Self-test failed for ${tc.id}: expected ${tc.expectedStatus} (${tc.expectedCode}), got ${res.statusCode} (${res.code})`,
      );
    }
    passed++;
    results.push({
      id: tc.id,
      status: "PASS",
      code: res.code,
      reason: res.reason,
    });
  }

  return {
    ok: true,
    total: testCases.length,
    passed,
    negativeCount: testCases.filter((tc) => tc.id.startsWith("NEG-")).length,
    positiveCount: testCases.filter((tc) => tc.id.startsWith("POS-")).length,
    results,
  };
}

/**
 * Verify Field Documentation Integration
 */
export function verifyFieldDocumentation(root = WORKSPACE_ROOT) {
  const fieldPackPath = path.join(
    root,
    "docs",
    "26-N3-PRE-PILOT-GATES-FIELD-PACK.md",
  );
  invariant(
    existsSync(fieldPackPath),
    `Field pack not found at ${fieldPackPath}`,
  );

  const content = readFileSync(fieldPackPath, "utf8");
  const section = content.match(
    /## 三之二、§13\.1-02[\s\S]*?(?=\n## 四、)/u,
  )?.[0];
  invariant(section, "Field pack must contain complete §13.1-02 section");
  const expectedResults = new Map([
    ["E2E-01", "正常进入医生工作台"],
    ["E2E-02", "正确阻断并提示验证码错误"],
    ["E2E-03", "正确阻断护士正式病历确认"],
    ["E2E-04", "正确阻断护士签发处方"],
    ["E2E-05", "跨诊所范围隔离生效"],
    ["E2E-06", "会话撤销即时生效 Fail-Closed"],
  ]);
  for (const [id, expected] of expectedResults) {
    const row = section
      .split("\n")
      .find((line) => line.includes(`| **${id}** |`));
    invariant(
      row && row.includes(`[ ] ${expected}`) && row.includes("待现场医生手签"),
      `${id} must have the expected result, unchecked, and unsigned`,
    );
  }
  for (const phrase of [
    "TOTP",
    "错误",
    "护士",
    "病历",
    "处方",
    "跨诊所",
    "会话撤销",
    "GO_LIVE_WITHHELD",
  ]) {
    invariant(section.includes(phrase), `Field pack missing ${phrase}`);
  }
  invariant(!/\[x\]/iu.test(section), "Field drill must not be pre-checked");
  invariant(
    section.includes("医生演练人（手签）：待") &&
      section.includes("技术值守人（手签）：待"),
    "Human sign-off fields must remain pending",
  );

  return { ok: true, fieldPackChecked: true };
}

export function main() {
  const args = process.argv.slice(2);
  invariant(
    args.length === 1 &&
      ["--self-test", "--local-http-contract"].includes(args[0]),
    "Usage: --self-test | --local-http-contract",
  );

  if (args[0] === "--local-http-contract") {
    verifyFieldDocumentation();
    const files = [
      "src/routes/staff-identity.test.ts",
      "src/routes/clinical-notes.test.ts",
      "src/routes/prescriptions.test.ts",
      "src/routes/encounters.test.ts",
    ];
    const child = spawnSync(
      "corepack",
      [
        "pnpm",
        "--filter",
        "@ai-clinic/integration",
        "exec",
        "vitest",
        "run",
        ...files,
      ],
      {
        cwd: WORKSPACE_ROOT,
        shell: process.platform === "win32",
        stdio: "inherit",
      },
    );
    invariant(
      child.status === 0,
      `Local HTTP route contract tests failed: ${child.error?.message ?? child.status}`,
    );
    console.log(
      JSON.stringify({
        gateId: "§13.1-02",
        classification: "LOCAL_HTTP_CONTRACT_WITH_SIMULATED_DEPENDENCIES",
        routeTestFiles: files,
        gateStatus: "AWAITING_VALIDATION",
        goLiveStatus: "GO_LIVE_WITHHELD",
        dualHostE2E: "UNVERIFIED",
        fieldSignoff: "WITHHELD",
      }),
    );
    return;
  }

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
    gateStatus: "SYNTHETIC_POLICY_SELF_TEST_ONLY",
    goLiveStatus: "GO_LIVE_WITHHELD",
    timestamp: new Date().toISOString(),
    boundariesSimulated: [
      "BOUND-01-MFA-CHALLENGE-FAIL-CLOSED (simulated 403 MFA_CHALLENGE_REQUIRED)",
      "BOUND-02-ROLE-QUALIFICATION-FAIL-CLOSED (simulated 403 CLINICIAN_QUALIFICATION_REQUIRED)",
      "BOUND-03-TENANT-SCOPE-ISOLATION (simulated 403 STAFF_IDENTITY_FORBIDDEN)",
      "BOUND-04-SESSION-REVOCATION-FAIL-CLOSED (simulated 403 STAFF_SESSION_REVOKED)",
      "BOUND-05-SYSTEM-READINESS-FAIL-CLOSED (simulated 503 AUDIT_WRITE_FAILED / UNCONFIGURED)",
    ],
    nextAction:
      "Execute on-site human staff login & privilege escalation walkthrough at physical clinic.",
  };

  console.log(JSON.stringify(report, null, 2));
  console.log("IAM_MFA_SYNTHETIC_POLICY_SELF_TEST=PASS");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
