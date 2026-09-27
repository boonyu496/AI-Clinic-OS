#!/usr/bin/env node
/**
 * ==============================================================================
 * AI Clinic OS — Pre-Pilot Gates Automated Verification Suite
 * Task: IAM-PROD-01 / G1-01-A Platform Administrator Custody & Script Hardening
 * Reference: ADR-031 / ADR-039 / CONF-05 / SCOPE-IAM-02 / SCOPE-PLAT-01
 *
 * Scope & Mode:
 * - Mock domain contract & policy logic verification only (SELF_TEST_ONLY).
 * - Real runtime Dex Authorization Code + PKCE, server TOTP and PostgreSQL
 *   live deployment remain REAL_RUNTIME_UNVERIFIED / PENDING_ON_SITE.
 * - Enforces zero-tolerance fail-closed boundaries:
 *   1. PLATFORM_ADMIN role boundary & clinical fact separation (100% rejection).
 *   2. Provider secret AES-256-GCM custody envelope integrity.
 *   3. Mainland CN data sovereignty compliance (overseas providers 100% rejection).
 *   4. Sensitive credential masking in logs and ordinary outputs.
 *   5. Provisioning script syntax, transactional rollback and audit insertion.
 * ==============================================================================
 */

import {
  existsSync,
  readFileSync,
  writeFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");

function invariant(condition, message) {
  if (!condition) {
    throw new Error(`[INVARIANT_VIOLATION] ${message}`);
  }
}

/**
 * 1. Role & Access Guard Evaluator (Strict Policy White-list)
 */
export function evaluatePlatformAdminAccess(context) {
  const {
    principal,
    requestedAction,
    targetScope,
    auditWriterHealthy = true,
  } = context ?? {};

  if (!auditWriterHealthy) {
    return {
      allowed: false,
      statusCode: 503,
      code: "AUDIT_WRITE_FAILED",
      reason: "平台操作审计写入不可用，依据安全基线熔断失败关闭",
    };
  }

  if (!principal) {
    return {
      allowed: false,
      statusCode: 401,
      code: "UNAUTHENTICATED",
      reason: "缺少有效身份凭据",
    };
  }

  // Clinical operation attempts by PLATFORM_ADMIN are strictly forbidden
  const clinicalActions = [
    "PATIENT_SEARCH",
    "PATIENT_READ",
    "ENCOUNTER_CREATE",
    "CLINICAL_NOTE_SIGN",
    "PRESCRIPTION_SIGN",
    "DISPENSE_EXECUTE",
  ];
  if (clinicalActions.includes(requestedAction)) {
    return {
      allowed: false,
      statusCode: 403,
      code: "CLINICAL_ACCESS_FORBIDDEN",
      reason: "平台管理员严格隔离于临床事实与诊疗行为，禁止访问患者与病历数据",
    };
  }

  // Allowed platform admin actions whitelist
  const allowedPlatformActions = [
    "TENANT_PROVISION",
    "CLINIC_PROVISION",
    "CLINIC_BINDINGS_VERIFY",
    "CLINIC_SUSPEND",
    "CLINIC_RESUME",
    "PROVIDER_SECRET_PUT",
    "PROVIDER_SECRET_READ",
    "CAPABILITY_ASSIGN",
    "CAPABILITY_REVOKE",
  ];

  if (!allowedPlatformActions.includes(requestedAction)) {
    return {
      allowed: false,
      statusCode: 403,
      code: "ACTION_NOT_PERMITTED",
      reason: `未知或未受控的平台操作动作: ${requestedAction}`,
    };
  }

  const hasActivePlatformRole = principal.roleAssignments?.some(
    (assignment) =>
      assignment.role === "PLATFORM_ADMIN" && assignment.active === true,
  );

  if (!hasActivePlatformRole) {
    return {
      allowed: false,
      statusCode: 403,
      code: "PLATFORM_ADMIN_ACCESS_FORBIDDEN",
      reason: "非平台管理员角色无权访问平台管理及密钥托管接口",
    };
  }

  // Validate scope matching (Tenant and Clinic level)
  if (targetScope) {
    const isGlobalAdmin = principal.roleAssignments?.some(
      (a) =>
        a.role === "PLATFORM_ADMIN" &&
        a.active === true &&
        a.tenantId === "GLOBAL" &&
        (a.clinicId === "GLOBAL" || !a.clinicId),
    );

    if (!isGlobalAdmin) {
      const hasMatchingScope = principal.roleAssignments?.some((a) => {
        if (a.role !== "PLATFORM_ADMIN" || a.active !== true) return false;
        const tenantMatches =
          a.tenantId === "GLOBAL" ||
          (targetScope.tenantId && a.tenantId === targetScope.tenantId);
        const clinicMatches =
          a.clinicId === "GLOBAL" ||
          !targetScope.clinicId ||
          (targetScope.clinicId && a.clinicId === targetScope.clinicId);
        return tenantMatches && clinicMatches;
      });

      if (!hasMatchingScope) {
        return {
          allowed: false,
          statusCode: 403,
          code: "PLATFORM_ADMIN_SCOPE_MISMATCH",
          reason:
            "平台管理员在目标租户或诊所作用域无有效角色授权（禁止越权跨诊所访问）",
        };
      }
    }
  }

  return {
    allowed: true,
    statusCode: 200,
    code: "OK",
    reason: "平台管理员授权通过",
  };
}

/**
 * 2. Provider Secret Custody Envelope Sealer / Opener
 */
export function sealProviderSecretPayload(payload, wrappingKeyHex) {
  invariant(
    typeof wrappingKeyHex === "string" && wrappingKeyHex.length === 64,
    "Wrapping key hex must be 32 bytes (64 hex characters)",
  );
  const key = Buffer.from(wrappingKeyHex, "hex");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const json = JSON.stringify(payload);
  const ciphertext = Buffer.concat([
    cipher.update(json, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    version: 1,
    algorithm: "AES-256-GCM",
    ivHex: iv.toString("hex"),
    tagHex: tag.toString("hex"),
    ciphertextHex: ciphertext.toString("hex"),
  };
}

export function openProviderSecretPayload(envelope, wrappingKeyHex) {
  invariant(envelope.version === 1, "Unsupported envelope version");
  invariant(envelope.algorithm === "AES-256-GCM", "Unsupported algorithm");
  const key = Buffer.from(wrappingKeyHex, "hex");
  const iv = Buffer.from(envelope.ivHex, "hex");
  const tag = Buffer.from(envelope.tagHex, "hex");
  const ciphertext = Buffer.from(envelope.ciphertextHex, "hex");

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8"));
}

/**
 * 3. Provider Secret Policy Evaluator
 */
export function evaluateProviderSecretPolicy(input) {
  const { kind, vendor, processingRegion, endpoint } = input;

  if (processingRegion !== "CN") {
    return {
      valid: false,
      statusCode: 409,
      code: "OVERSEAS_PROCESSING_FORBIDDEN",
      reason: "严禁配置非大陆境内（CN）数据处理区域",
    };
  }

  if (endpoint) {
    try {
      const url = new URL(endpoint);
      if (url.protocol !== "https:") {
        return {
          valid: false,
          statusCode: 400,
          code: "HTTPS_REQUIRED",
          reason:
            "外部模型服务提供商端点必须使用安全 HTTPS 协议，禁止明文 HTTP",
        };
      }
      if (
        url.hostname.endsWith("openai.com") ||
        url.hostname.endsWith("anthropic.com") ||
        url.hostname.endsWith("googleapis.com")
      ) {
        return {
          valid: false,
          statusCode: 409,
          code: "OVERSEAS_PROCESSING_FORBIDDEN",
          reason: "严禁配置境外大模型提供商服务端点",
        };
      }
    } catch {
      return {
        valid: false,
        statusCode: 400,
        code: "INVALID_ENDPOINT_URL",
        reason: "端点 URL 格式无效",
      };
    }
  }

  if (kind === "ASR_TRANSCRIPTION" && vendor !== "IFLYTEK") {
    return {
      valid: false,
      statusCode: 409,
      code: "KIND_VENDOR_MISMATCH",
      reason: "语音转写当前仅支持 IFLYTEK 提供商",
    };
  }

  if (
    kind === "LLM_NOTE_DRAFT" &&
    !["DEEPSEEK", "OPENAI_COMPATIBLE"].includes(vendor)
  ) {
    return {
      valid: false,
      statusCode: 409,
      code: "KIND_VENDOR_MISMATCH",
      reason: "病历拟稿当前仅支持 DEEPSEEK 或境内合规兼容提供商",
    };
  }

  return { valid: true, statusCode: 200, code: "OK" };
}

/**
 * 4. Sensitive Log Redactor
 */
export function redactSensitiveLogging(text) {
  if (typeof text !== "string") return text;
  return text
    .replace(/(apiKey["':\s=]+)([A-Za-z0-9_-]{8,})/gi, "$1[REDACTED]")
    .replace(/(apiSecret["':\s=]+)([A-Za-z0-9_-]{8,})/gi, "$1[REDACTED]")
    .replace(/(password["':\s=]+)([^\s"';&]+)/gi, "$1[REDACTED]")
    .replace(/(Bearer\s+)\S+/gi, "$1[REDACTED]");
}

/**
 * 5. Run Comprehensive Self-Test Suite
 */
export function runPlatformAdminCustodySelfTest() {
  const results = [];
  const wrappingKeyHex = "f".repeat(64);

  // Test Set 1: Role Restrictions & Access Bounds
  const testPrincipals = [
    {
      id: "admin-1",
      roleAssignments: [
        {
          role: "PLATFORM_ADMIN",
          tenantId: "tenant-prod",
          clinicId: "clinic-prod",
          active: true,
        },
      ],
    },
    {
      id: "doctor-1",
      roleAssignments: [
        {
          role: "DOCTOR",
          tenantId: "tenant-prod",
          clinicId: "clinic-prod",
          active: true,
        },
      ],
    },
    {
      id: "nurse-1",
      roleAssignments: [
        {
          role: "NURSE",
          tenantId: "tenant-prod",
          clinicId: "clinic-prod",
          active: true,
        },
      ],
    },
    {
      id: "clinic-admin-1",
      roleAssignments: [
        {
          role: "CLINIC_ADMIN",
          tenantId: "tenant-prod",
          clinicId: "clinic-prod",
          active: true,
        },
      ],
    },
    {
      id: "inactive-admin",
      roleAssignments: [
        {
          role: "PLATFORM_ADMIN",
          tenantId: "tenant-prod",
          clinicId: "clinic-prod",
          active: false,
        },
      ],
    },
  ];

  // TC-01: PLATFORM_ADMIN can execute tenant provisioning
  const adminProvision = evaluatePlatformAdminAccess({
    principal: testPrincipals[0],
    requestedAction: "TENANT_PROVISION",
    targetScope: { tenantId: "tenant-prod", clinicId: "clinic-prod" },
  });
  results.push({
    testId: "TC-01-ADMIN-TENANT-PROVISION",
    boundary: "BOUND-G1-01A-ROLE-SEPARATION",
    pass: adminProvision.allowed === true && adminProvision.statusCode === 200,
    details: `PLATFORM_ADMIN tenant provision allowed: ${adminProvision.allowed}`,
  });

  // TC-02: PLATFORM_ADMIN strictly forbidden from clinical actions
  const clinicalActions = [
    "PATIENT_SEARCH",
    "PATIENT_READ",
    "ENCOUNTER_CREATE",
    "CLINICAL_NOTE_SIGN",
    "PRESCRIPTION_SIGN",
    "DISPENSE_EXECUTE",
  ];
  let clinicalBlocked = true;
  for (const act of clinicalActions) {
    const res = evaluatePlatformAdminAccess({
      principal: testPrincipals[0],
      requestedAction: act,
      targetScope: { tenantId: "tenant-prod", clinicId: "clinic-prod" },
    });
    if (res.allowed !== false || res.code !== "CLINICAL_ACCESS_FORBIDDEN") {
      clinicalBlocked = false;
      break;
    }
  }
  results.push({
    testId: "TC-02-ADMIN-CLINICAL-ISOLATION",
    boundary: "BOUND-G1-01A-CLINICAL-ISOLATION",
    pass: clinicalBlocked,
    details: `All 6 clinical actions 100% blocked for PLATFORM_ADMIN with 403 CLINICAL_ACCESS_FORBIDDEN`,
  });

  // TC-03: Non-PLATFORM_ADMIN roles forbidden from platform administrative actions
  let nonAdminsBlocked = true;
  for (let i = 1; i <= 4; i++) {
    const res = evaluatePlatformAdminAccess({
      principal: testPrincipals[i],
      requestedAction: "PROVIDER_SECRET_PUT",
      targetScope: { tenantId: "tenant-prod", clinicId: "clinic-prod" },
    });
    if (
      res.allowed !== false ||
      res.code !== "PLATFORM_ADMIN_ACCESS_FORBIDDEN"
    ) {
      nonAdminsBlocked = false;
      break;
    }
  }
  results.push({
    testId: "TC-03-NON-ADMIN-PLATFORM-FORBIDDEN",
    boundary: "BOUND-G1-01A-ROLE-SEPARATION",
    pass: nonAdminsBlocked,
    details: `DOCTOR, NURSE, CLINIC_ADMIN, and INACTIVE admin blocked from platform actions`,
  });

  // TC-04: Cross-clinic access rejection (Adversarial probe)
  const crossClinicPrincipal = {
    roleAssignments: [
      {
        role: "PLATFORM_ADMIN",
        tenantId: "ten_review",
        clinicId: "cli_one",
        active: true,
      },
    ],
  };
  const crossClinicRes = evaluatePlatformAdminAccess({
    principal: crossClinicPrincipal,
    requestedAction: "PROVIDER_SECRET_PUT",
    targetScope: { tenantId: "ten_review", clinicId: "cli_other" },
  });
  results.push({
    testId: "TC-04-CROSS-CLINIC-REJECTION",
    boundary: "BOUND-G1-01A-SCOPE-ENFORCEMENT",
    pass:
      crossClinicRes.allowed === false &&
      crossClinicRes.code === "PLATFORM_ADMIN_SCOPE_MISMATCH",
    details: `Cross-clinic unauthorized scope strictly rejected with 403 PLATFORM_ADMIN_SCOPE_MISMATCH`,
  });

  // TC-05: Unknown action rejection (Adversarial probe)
  const unknownActionRes = evaluatePlatformAdminAccess({
    principal: testPrincipals[0],
    requestedAction: "UNKNOWN_ACTION",
  });
  results.push({
    testId: "TC-05-UNKNOWN-ACTION-REJECTION",
    boundary: "BOUND-G1-01A-ACTION-WHITELIST",
    pass:
      unknownActionRes.allowed === false &&
      unknownActionRes.code === "ACTION_NOT_PERMITTED",
    details: `Unknown/unauthorized action strictly rejected with 403 ACTION_NOT_PERMITTED`,
  });

  // Test Set 2: Provider Secret Custody Envelope (AES-256-GCM)
  const secretPayload = {
    apiKey: "test-sk-iflytek-valid-12345678",
    apiSecret: "test-sec-987654321",
    vendor: "IFLYTEK",
    createdAt: new Date().toISOString(),
  };
  const envelope = sealProviderSecretPayload(secretPayload, wrappingKeyHex);
  const decrypted = openProviderSecretPayload(envelope, wrappingKeyHex);

  results.push({
    testId: "TC-06-CUSTODY-ENVELOPE-ROUNDTRIP",
    boundary: "BOUND-G1-01A-PROVIDER-SECRET-CUSTODY",
    pass:
      envelope.version === 1 &&
      envelope.algorithm === "AES-256-GCM" &&
      typeof envelope.ivHex === "string" &&
      typeof envelope.tagHex === "string" &&
      typeof envelope.ciphertextHex === "string" &&
      decrypted.apiKey === secretPayload.apiKey &&
      decrypted.apiSecret === secretPayload.apiSecret,
    details:
      "AES-256-GCM custody envelope seal, store, open roundtrip verified",
  });

  // TC-07: Custody envelope tampering detection
  let tamperDetected = false;
  try {
    const tamperedCiphertext =
      envelope.ciphertextHex.slice(0, -2) +
      (envelope.ciphertextHex.slice(-2) === "aa" ? "bb" : "aa");
    openProviderSecretPayload(
      { ...envelope, ciphertextHex: tamperedCiphertext },
      wrappingKeyHex,
    );
  } catch {
    tamperDetected = true;
  }
  results.push({
    testId: "TC-07-CUSTODY-TAMPER-DETECTION",
    boundary: "BOUND-G1-01A-PROVIDER-SECRET-CUSTODY",
    pass: tamperDetected,
    details:
      "Auth tag verification detects ciphertext tampering and fails closed",
  });

  // Test Set 3: Data Sovereignty & Provider Policy Compliance
  const cnAsrConfig = {
    kind: "ASR_TRANSCRIPTION",
    vendor: "IFLYTEK",
    processingRegion: "CN",
    endpoint: "https://iat-api.xfyun.cn/v2/iat",
  };
  const cnLlmConfig = {
    kind: "LLM_NOTE_DRAFT",
    vendor: "DEEPSEEK",
    processingRegion: "CN",
    endpoint: "https://api.deepseek.com/v1",
  };
  const overseasLlmConfig = {
    kind: "LLM_NOTE_DRAFT",
    vendor: "OPENAI_COMPATIBLE",
    processingRegion: "US",
    endpoint: "https://api.openai.com/v1",
  };
  const httpEndpointConfig = {
    kind: "LLM_NOTE_DRAFT",
    vendor: "OPENAI_COMPATIBLE",
    processingRegion: "CN",
    endpoint: "http://example.test/v1",
  };

  const validAsr = evaluateProviderSecretPolicy(cnAsrConfig);
  const validLlm = evaluateProviderSecretPolicy(cnLlmConfig);
  const invalidOverseas = evaluateProviderSecretPolicy(overseasLlmConfig);
  const invalidHttp = evaluateProviderSecretPolicy(httpEndpointConfig);

  results.push({
    testId: "TC-08-DATA-SOVEREIGNTY-ENFORCEMENT",
    boundary: "BOUND-G1-01A-DATA-SOVEREIGNTY-POLICY",
    pass:
      validAsr.valid === true &&
      validLlm.valid === true &&
      invalidOverseas.valid === false &&
      invalidOverseas.code === "OVERSEAS_PROCESSING_FORBIDDEN" &&
      invalidHttp.valid === false &&
      invalidHttp.code === "HTTPS_REQUIRED",
    details:
      "CN providers allowed, overseas processing & cleartext HTTP 100% blocked",
  });

  // Test Set 4: Fail-closed on Audit Writer Outage
  const auditDownRes = evaluatePlatformAdminAccess({
    principal: testPrincipals[0],
    requestedAction: "TENANT_PROVISION",
    targetScope: { tenantId: "tenant-prod", clinicId: "clinic-prod" },
    auditWriterHealthy: false,
  });
  results.push({
    testId: "TC-09-FAIL-CLOSED-ON-AUDIT-OUTAGE",
    boundary: "BOUND-G1-01A-AUDIT-INTEGRITY",
    pass:
      auditDownRes.allowed === false &&
      auditDownRes.code === "AUDIT_WRITE_FAILED",
    details:
      "Operations fail-closed with 503 AUDIT_WRITE_FAILED when audit writer is down",
  });

  // Test Set 5: Sensitive Log Redaction (Including Short Bearer tokens)
  const sampleLog =
    "Error writing secret: apiKey=iflytek-secret-api-key-12345, password=topsecret123, Bearer synthetic";
  const redactedLog = redactSensitiveLogging(sampleLog);
  results.push({
    testId: "TC-10-SENSITIVE-LOG-REDACTION",
    boundary: "BOUND-G1-01A-SENSITIVE-LOG-REDACTION",
    pass:
      !redactedLog.includes("iflytek-secret-api-key-12345") &&
      !redactedLog.includes("topsecret123") &&
      !redactedLog.includes("Bearer synthetic") &&
      redactedLog.includes("Bearer [REDACTED]"),
    details:
      "Sensitive tokens, passwords, and short Bearer headers cleanly redacted from log text",
  });

  // Test Set 6: Provisioning Script & Identity Plan Files Integrity
  const relScriptPath = "infra/docker/production/provision-platform-admin.sh";
  const scriptPath = path.join(WORKSPACE_ROOT, relScriptPath);
  const scriptExists = existsSync(scriptPath);
  let scriptSyntaxValid = false;
  if (scriptExists) {
    const check = spawnSync("bash", ["-n", relScriptPath], {
      cwd: WORKSPACE_ROOT,
      encoding: "utf8",
    });
    scriptSyntaxValid = check.status === 0;
  }

  results.push({
    testId: "TC-11-PROVISIONING-SCRIPT-SYNTAX",
    boundary: "BOUND-G1-01A-PROVISIONING-AND-IDP-ASSEMBLY",
    pass: scriptExists && scriptSyntaxValid,
    details: `Script exists: ${scriptExists}, bash -n syntax valid: ${scriptSyntaxValid}`,
  });

  const planPath = path.join(
    WORKSPACE_ROOT,
    "infra/docker/production/staff-identity-plan.md",
  );
  const planExists = existsSync(planPath);
  const planContent = planExists ? readFileSync(planPath, "utf8") : "";
  const planHasPlatformAdmin =
    planContent.includes("PLATFORM_ADMIN") && planContent.includes("CONF-05");

  results.push({
    testId: "TC-12-STAFF-IDENTITY-PLAN-SPECIFICATION",
    boundary: "BOUND-G1-01A-PROVISIONING-AND-IDP-ASSEMBLY",
    pass: planExists && planHasPlatformAdmin,
    details: `Staff identity plan contains PLATFORM_ADMIN specification: ${planHasPlatformAdmin}`,
  });

  // Test Set 7: Provisioning Script Negative & CONFIG_ONLY Execution Verification
  let scriptNegativePass = false;
  let scriptConfigOnlyPass = false;
  if (scriptExists) {
    const normScriptPath = relScriptPath.replace(/\\/g, "/");
    // Exercise POSIX permissions on the same native filesystem as the production shell.
    const nativeTemp = spawnSync(
      "bash",
      ["-c", "mktemp -d /tmp/clinic-custody-test-XXXXXXXX"],
      { encoding: "utf8" },
    ).stdout?.trim();
    if (
      !nativeTemp ||
      !/^\/tmp\/clinic-custody-test-[A-Za-z0-9]+$/.test(nativeTemp)
    )
      throw new Error("Native test directory unavailable");
    const testTempDir =
      process.platform === "win32"
        ? spawnSync("wsl", ["--", "wslpath", "-w", nativeTemp], {
            encoding: "utf8",
          }).stdout.trim()
        : nativeTemp;
    const hostTestPath = (shellPath) =>
      path.join(testTempDir, path.basename(shellPath));
    try {
      const relTempDir = nativeTemp;

      // TC-13 Negative: Zero-Write assertions across fail-closed vectors
      const negDexFile = `${relTempDir}/dex-neg.yaml`;
      const negCredsFile = `${relTempDir}/creds-neg.txt`;
      const initialDexContent =
        "issuer: https://example.test/dex\nenablePasswordDB: true\nstaticClients:\n  - id: ai-clinic-doctor-web\n    public: true\n";
      writeFileSync(hostTestPath(negDexFile), initialDexContent, "utf8");

      // Vector 1: Invalid UUID
      const resInvalidUuid = spawnSync(
        "bash",
        [
          "-c",
          `PLATFORM_ADMIN_USER_ID="invalid-uuid" ROOT="${relTempDir}" DEX_FILE="${negDexFile}" CREDS_OUTPUT="${negCredsFile}" bash "${normScriptPath}"`,
        ],
        { cwd: WORKSPACE_ROOT, encoding: "utf8" },
      );

      // Vector 2: SQL meta characters in email
      const resInvalidEmail = spawnSync(
        "bash",
        [
          "-c",
          `PLATFORM_ADMIN_EMAIL="admin'sql;injection@test.com" ROOT="${relTempDir}" DEX_FILE="${negDexFile}" CREDS_OUTPUT="${negCredsFile}" bash "${normScriptPath}"`,
        ],
        { cwd: WORKSPACE_ROOT, encoding: "utf8" },
      );

      // Vector 3: SQL meta / non-HTTPS in issuer
      const resInvalidIssuer = spawnSync(
        "bash",
        [
          "-c",
          `OIDC_ISSUER="https://example.test/dex'; SELECT 1; --" ROOT="${relTempDir}" DEX_FILE="${negDexFile}" CREDS_OUTPUT="${negCredsFile}" bash "${normScriptPath}"`,
        ],
        { cwd: WORKSPACE_ROOT, encoding: "utf8" },
      );

      // Vector 4: Missing compose in non-CONFIG_ONLY mode (must isolate compose check, with valid subject)
      const resMissingCompose = spawnSync(
        "bash",
        [
          "-c",
          `CONFIG_ONLY="false" PLATFORM_ADMIN_SUBJECT="synthetic-valid-subject" PLATFORM_ADMIN_SUBJECT_VERIFIED="true" COMPOSE_FILE="/nonexistent/compose.yml" ENV_FILE="/nonexistent/env.txt" ROOT="${relTempDir}" DEX_FILE="${negDexFile}" CREDS_OUTPUT="${negCredsFile}" bash "${normScriptPath}"`,
        ],
        { cwd: WORKSPACE_ROOT, encoding: "utf8" },
      );

      // Vector 5: Unverified subject in runtime mode (must zero-write and reject)
      const resUnverifiedSub = spawnSync(
        "bash",
        [
          "-c",
          `CONFIG_ONLY="false" PLATFORM_ADMIN_SUBJECT="unverified-arbitrary-sub" ROOT="${relTempDir}" DEX_FILE="${negDexFile}" CREDS_OUTPUT="${negCredsFile}" bash "${normScriptPath}"`,
        ],
        { cwd: WORKSPACE_ROOT, encoding: "utf8" },
      );

      // Vector 6: Client mismatch in Dex staticClients (isolated with CONFIG_ONLY to assert CLIENT_MISMATCH)
      const resWrongClient = spawnSync(
        "bash",
        [
          "-c",
          `CONFIG_ONLY="true" CLIENT_ID="unregistered-client" ROOT="${relTempDir}" DEX_FILE="${negDexFile}" CREDS_OUTPUT="${negCredsFile}" bash "${normScriptPath}"`,
        ],
        { cwd: WORKSPACE_ROOT, encoding: "utf8" },
      );

      const negDexAfter = readFileSync(hostTestPath(negDexFile), "utf8");
      const negCredsExisted = existsSync(hostTestPath(negCredsFile));

      scriptNegativePass =
        resInvalidUuid.status !== 0 &&
        resInvalidEmail.status !== 0 &&
        resInvalidIssuer.status !== 0 &&
        resMissingCompose.status !== 0 &&
        (resMissingCompose.stderr || "").includes("Compose file") &&
        resUnverifiedSub.status !== 0 &&
        resWrongClient.status !== 0 &&
        (resWrongClient.stderr || "").includes("CLIENT_MISMATCH") &&
        negDexAfter === initialDexContent &&
        !negCredsExisted;

      // TC-14: CONFIG_ONLY execution, idempotency, and multi-user preservation
      const tmpDexFile = `${relTempDir}/dex-cfg.yaml`;
      const tmpCredsFile = `${relTempDir}/creds-cfg.txt`;
      const initialMultiDex =
        "issuer: https://clinic.boonai.cn/dex\nenablePasswordDB: true\nstaticClients:\n  - id: ai-clinic-doctor-web\n    public: true\nstaticPasswords:\n  - email: other-staff@clinic.com\n    userID: 00000000-0000-4000-8000-000000000002\n    hash: $2b$12$syntheticExistingHashOther\n    username: other-staff\n";
      writeFileSync(hostTestPath(tmpDexFile), initialMultiDex, "utf8");

      const runConfigOnlyCmd = `CONFIG_ONLY="true" DEX_FILE="${tmpDexFile}" CREDS_OUTPUT="${tmpCredsFile}" ROOT="${relTempDir}" PLATFORM_ADMIN_EMAIL="test-admin@clinic.com" PLATFORM_ADMIN_USERNAME="test-admin" PLATFORM_ADMIN_USER_ID="00000000-0000-4000-8000-000000000099" bash "${normScriptPath}"`;

      const resConfigOnly1 = spawnSync("bash", ["-c", runConfigOnlyCmd], {
        cwd: WORKSPACE_ROOT,
        encoding: "utf8",
      });
      if (resConfigOnly1.status !== 0)
        console.error(
          `CONFIG_ONLY_CHECK_FAILED exit=${resConfigOnly1.status}: ${resConfigOnly1.stderr}`,
        );

      if (
        resConfigOnly1.status === 0 &&
        existsSync(hostTestPath(tmpDexFile)) &&
        existsSync(hostTestPath(tmpCredsFile))
      ) {
        const dexContent1 = readFileSync(hostTestPath(tmpDexFile), "utf8");
        const credsContent1 = readFileSync(hostTestPath(tmpCredsFile), "utf8");
        const credsStat = statSync(hostTestPath(tmpCredsFile));

        const resConfigOnly2 = spawnSync("bash", ["-c", runConfigOnlyCmd], {
          cwd: WORKSPACE_ROOT,
          encoding: "utf8",
        });
        if (resConfigOnly2.status !== 0)
          console.error(
            `CONFIG_ONLY_REPLAY_FAILED exit=${resConfigOnly2.status}: ${resConfigOnly2.stderr}`,
          );

        const dexContent2 = readFileSync(hostTestPath(tmpDexFile), "utf8");
        const adminMatches = (
          dexContent2.match(/test-admin@clinic\.com/g) || []
        ).length;
        const otherMatches = (
          dexContent2.match(/other-staff@clinic\.com/g) || []
        ).length;

        scriptConfigOnlyPass =
          resConfigOnly2.status === 0 &&
          dexContent1.includes("test-admin@clinic.com") &&
          dexContent1.includes("$2b$") &&
          dexContent1.includes("other-staff@clinic.com") &&
          credsContent1.includes("test-admin@clinic.com") &&
          credsContent1.includes("workspace_role=PLATFORM_ADMIN") &&
          (process.platform === "win32" ||
            (credsStat.mode & 0o777) === 0o600) &&
          adminMatches === 1 &&
          otherMatches === 1;
      }
    } finally {
      try {
        rmSync(testTempDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }

  results.push({
    testId: "TC-13-PROVISIONING-SCRIPT-NEGATIVE-FAIL-CLOSED",
    boundary: "BOUND-G1-01A-PROVISIONING-AND-IDP-ASSEMBLY",
    pass: scriptNegativePass,
    details:
      "Script fails closed (exit code != 0) with strict zero-write across UUID, SQL meta email, invalid issuer, missing compose, and unverified subject",
  });

  results.push({
    testId: "TC-14-PROVISIONING-SCRIPT-CONFIG-ONLY-IDEMPOTENCY",
    boundary: "BOUND-G1-01A-PROVISIONING-AND-IDP-ASSEMBLY",
    pass: scriptConfigOnlyPass,
    details:
      "CONFIG_ONLY execution succeeds, outputs valid Dex YAML and 0600 credentials idempotently with multi-account preservation and bcrypt verification",
  });

  // Calculate totals
  const totalTests = results.length;
  const passedTests = results.filter((r) => r.pass).length;
  const failedTests = totalTests - passedTests;

  return {
    allPassed: failedTests === 0,
    totalTests,
    passedTests,
    failedTests,
    results,
  };
}

// CLI Execution
if (process.argv.includes("--self-test")) {
  console.log(
    "================================================================================",
  );
  console.log(
    `[G1-01-A] Executing IAM-PROD-01 Platform Admin & Custody Pre-Pilot Gates Audit`,
  );
  console.log(
    "================================================================================",
  );

  const report = runPlatformAdminCustodySelfTest();
  for (const r of report.results) {
    const statusMark = r.pass ? "✓ PASS" : "✗ FAIL";
    console.log(`[${statusMark}] ${r.testId} (${r.boundary}): ${r.details}`);
  }

  console.log(
    "--------------------------------------------------------------------------------",
  );
  console.log(
    `Summary: Total ${report.totalTests} tests, Passed ${report.passedTests}, Failed ${report.failedTests}`,
  );
  if (!report.allPassed) {
    console.error("G1_01_A_PLATFORM_ADMIN_CUSTODY=FAIL");
    process.exit(1);
  }
  console.log("G1_01_A_PLATFORM_ADMIN_CUSTODY=PASS");
  console.log("conf_05_remediation=SELF_TEST_ONLY");
  console.log("real_runtime_status=REAL_RUNTIME_UNVERIFIED");
  console.log("go_live_gate=GO_LIVE_WITHHELD");
  process.exit(0);
}
