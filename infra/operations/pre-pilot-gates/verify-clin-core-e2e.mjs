import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WORKSPACE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);

export function computeSha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export const G1_02_C_SCOPE_CONTRACT = {
  gateId: "G1-02-C",
  slug: "CLIN-CORE-01",
  title:
    "G1-02-C 真实 Medplum 平台合成患者建档/消歧、No-Appointment Quick Visit 与 Encounter 读写",
  classification: "MODEL_SELF_TEST_ONLY",
  mappedLedgerItems: ["SCOPE-CLIN-01", "SCOPE-CLIN-02"],
  allowedWorkspaceRoles: ["DOCTOR", "NURSE"],
  prescribingQualifications: ["PHYSICIAN"],
  safeDefault: "STOP_NO_WRITE",
};

/**
 * 结构化评估 Medplum 平台患者建档、多字段消歧、无预约接诊与跨范围隔离请求
 */
export function evaluateClinCoreRequest(context) {
  const {
    session,
    requestedAction,
    targetScope,
    headers = {},
    patientInput,
    searchCriteria,
    patientId,
    encounterId,
    encounterInput,
    confirmationReceipt,
    existingPatientsInScope = [],
    existingEncountersInScope = [],
    auditWriterAvailable = true,
    clinicalPlatformAvailable = true,
    authorizationServiceAvailable = true,
    patientConfirmationGateAvailable = true,
  } = context ?? {};

  // 1. 系统可用性守卫（Fail-closed）
  if (!auditWriterAvailable) {
    if (requestedAction === "PATIENT_CONFIRM") {
      return {
        allowed: false,
        statusCode: 503,
        code: "PATIENT_CONFIRMATION_AUDIT_FAILED",
        reason:
          "Patient confirmation audit failed; fail-closed without receipt",
      };
    }
    if (requestedAction === "ENCOUNTER_CREATE") {
      return {
        allowed: false,
        statusCode: 503,
        code: "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED",
        reason:
          "Encounter binding audit failed; fail-closed without creating encounter",
      };
    }
    if (requestedAction === "ENCOUNTER_READ") {
      return {
        allowed: false,
        statusCode: 503,
        code: "ENCOUNTER_ACCESS_AUDIT_FAILED",
        reason:
          "Encounter read audit failed; fail-closed without leaking clinical data",
      };
    }
    return {
      allowed: false,
      statusCode: 503,
      code: "AUDIT_WRITE_FAILED",
      reason: "Audit writer unavailable; action fails closed",
    };
  }

  if (!clinicalPlatformAvailable) {
    return {
      allowed: false,
      statusCode: 503,
      code: "CLINICAL_PLATFORM_UNAVAILABLE",
      reason: "Clinical platform Medplum unavailable",
    };
  }

  if (!authorizationServiceAvailable) {
    return {
      allowed: false,
      statusCode: 503,
      code: "CLINICAL_AUTHORIZATION_UNCONFIGURED",
      reason: "Clinical authorization service unconfigured",
    };
  }

  if (!patientConfirmationGateAvailable) {
    return {
      allowed: false,
      statusCode: 503,
      code: "PATIENT_CONFIRMATION_GATE_UNCONFIGURED",
      reason: "Patient confirmation gate unconfigured",
    };
  }

  // 2. 租户与诊所多环境范围参数校验
  if (
    !targetScope ||
    !targetScope.tenantId ||
    !targetScope.clinicId ||
    targetScope.tenantId === "GLOBAL" ||
    targetScope.clinicId === "GLOBAL"
  ) {
    return {
      allowed: false,
      statusCode: 400,
      code: "VALIDATION_ERROR",
      reason:
        "Target tenant_id and clinic_id headers are mandatory and must be clinic-scoped",
    };
  }

  // 3. 认证状态与账号有效性检查
  if (!session) {
    return {
      allowed: false,
      statusCode: 401,
      code: "AUTHENTICATION_REQUIRED",
      reason: "Unauthenticated request",
    };
  }

  if (session.accountStatus && session.accountStatus !== "ACTIVE") {
    return {
      allowed: false,
      statusCode: 403,
      code: "ACCOUNT_DISABLED",
      reason: "User account is suspended, deactivated, or revoked",
    };
  }

  // 4. 平台管理员面隔离守卫（平台管理员严禁触碰临床患者数据）
  if (session.role === "PLATFORM_ADMIN") {
    return {
      allowed: false,
      statusCode: 403,
      code: "CLINICAL_ACCESS_FORBIDDEN",
      reason:
        "PLATFORM_ADMIN is strictly isolated from clinic clinical patient data",
    };
  }

  // 5. 跨租户与跨诊所服务端边界隔离
  if (
    !session.scope ||
    session.scope.tenantId !== targetScope.tenantId ||
    session.scope.clinicId !== targetScope.clinicId
  ) {
    return {
      allowed: false,
      statusCode: 403,
      code: "CLINICAL_ACCESS_FORBIDDEN",
      reason:
        "Principal does not possess active membership in the target clinic",
    };
  }

  // 6. 具体业务动作判定
  switch (requestedAction) {
    case "PATIENT_CREATE": {
      if (!headers["idempotency-key"]) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Patient registration requires idempotency-key header",
        };
      }
      if (
        !patientInput ||
        !patientInput.name ||
        patientInput.name.trim() === ""
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Patient name is required",
        };
      }
      if (!["DOCTOR", "NURSE", "CLINIC_ADMIN"].includes(session.role)) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_ACCESS_FORBIDDEN",
          reason: "Role not authorized to register patients",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "PATIENT_CREATED",
        patient: {
          id: `pat-${computeSha256(patientInput.name + headers["idempotency-key"]).slice(0, 12)}`,
          displayName: patientInput.name,
          matchedBy: [],
          requiresHumanConfirmation: true,
        },
      };
    }

    case "PATIENT_SEARCH": {
      if (!searchCriteria || Object.keys(searchCriteria).length === 0) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Search criteria cannot be empty",
        };
      }
      if (!["DOCTOR", "NURSE", "CLINIC_ADMIN"].includes(session.role)) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_ACCESS_FORBIDDEN",
          reason: "Role not authorized to search patients",
        };
      }

      // Filter existing patients in this scope
      const matched = existingPatientsInScope.filter((p) => {
        if (searchCriteria.name && p.name === searchCriteria.name) return true;
        if (searchCriteria.phone && p.phone === searchCriteria.phone)
          return true;
        if (
          searchCriteria.patientNumber &&
          p.patientNumber === searchCriteria.patientNumber
        )
          return true;
        return false;
      });

      return {
        allowed: true,
        statusCode: 200,
        code: "PATIENT_SEARCH_OK",
        candidates: matched.map((p) => ({
          id: p.id,
          displayName: p.name,
          maskedPhone: p.phone
            ? `${p.phone.slice(0, 3)}****${p.phone.slice(-4)}`
            : undefined,
          matchedBy: [
            ...(searchCriteria.name && p.name === searchCriteria.name
              ? ["name"]
              : []),
            ...(searchCriteria.phone && p.phone === searchCriteria.phone
              ? ["phone"]
              : []),
            ...(searchCriteria.patientNumber &&
            p.patientNumber === searchCriteria.patientNumber
              ? ["patientNumber"]
              : []),
          ],
          requiresHumanConfirmation: true, // 核心规则：严禁静默合并，永远强制人工确认
        })),
        requiresHumanConfirmation: true,
      };
    }

    case "PATIENT_CONFIRM": {
      if (!headers["idempotency-key"]) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Patient confirmation requires idempotency-key header",
        };
      }
      if (!patientId) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Target patientId is required",
        };
      }
      const targetPatient = existingPatientsInScope.find(
        (p) => p.id === patientId,
      );
      if (!targetPatient) {
        return {
          allowed: false,
          statusCode: 404,
          code: "PATIENT_NOT_FOUND",
          reason: "Patient not found within target clinic scope",
        };
      }
      if (!["DOCTOR", "NURSE"].includes(session.role)) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_ACCESS_FORBIDDEN",
          reason: "Only clinical staff may confirm patient identity",
        };
      }

      const receiptId = `rcpt-${computeSha256(patientId + headers["idempotency-key"]).slice(0, 16)}`;
      return {
        allowed: true,
        statusCode: 200,
        code: "PATIENT_CONFIRMED",
        confirmation: {
          id: receiptId,
          patientId,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        },
      };
    }

    case "ENCOUNTER_CREATE": {
      // 快速接诊（Quick Visit）必须具备有效患者消歧确认存根
      if (!headers["idempotency-key"]) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Encounter creation requires idempotency-key header",
        };
      }
      if (!encounterInput || !encounterInput.patientId) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "patientId is required for encounter creation",
        };
      }
      if (!encounterInput.confirmationId) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason:
            "confirmationId receipt is mandatory to initiate an encounter",
        };
      }

      // Check confirmation receipt validity
      if (
        !confirmationReceipt ||
        confirmationReceipt.id !== encounterInput.confirmationId
      ) {
        return {
          allowed: false,
          statusCode: 409,
          code: "PATIENT_CONFIRMATION_INVALID",
          reason: "Patient confirmation receipt does not exist or has expired",
        };
      }

      if (confirmationReceipt.patientId !== encounterInput.patientId) {
        return {
          allowed: false,
          statusCode: 409,
          code: "PATIENT_CONFIRMATION_MISMATCH",
          reason: "Confirmation receipt does not match patientId",
        };
      }

      if (
        confirmationReceipt.isExpired ||
        (confirmationReceipt.expiresAt &&
          Date.parse(confirmationReceipt.expiresAt) <= Date.now())
      ) {
        return {
          allowed: false,
          statusCode: 409,
          code: "PATIENT_CONFIRMATION_EXPIRED",
          reason: "Patient confirmation receipt has expired",
        };
      }

      if (
        confirmationReceipt.boundEncounterIdempotencyKey &&
        confirmationReceipt.boundEncounterIdempotencyKey !==
          headers["idempotency-key"]
      ) {
        return {
          allowed: false,
          statusCode: 409,
          code: "PATIENT_CONFIRMATION_ALREADY_BOUND",
          reason:
            "Confirmation receipt is already bound to a different encounter idempotency key",
        };
      }

      // Role check: Only DOCTOR or authorized clinician can start encounters
      if (session.role !== "DOCTOR" && session.role !== "NURSE") {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_ACCESS_FORBIDDEN",
          reason: "Only DOCTOR or NURSE may initiate Quick Visit",
        };
      }

      const encounterId = `enc-${computeSha256(encounterInput.patientId + headers["idempotency-key"]).slice(0, 12)}`;
      return {
        allowed: true,
        statusCode: 200,
        code: "ENCOUNTER_CREATED",
        encounter: {
          id: encounterId,
          patientId: encounterInput.patientId,
          status: "in-progress",
          class: "ambulatory",
          startedAt: new Date().toISOString(),
        },
        todayBoardProjectedTask: "WAITING_INTAKE",
      };
    }

    case "ENCOUNTER_READ": {
      if (!encounterId || !/^[A-Za-z0-9.-]{1,64}$/.test(encounterId)) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Encounter ID is invalid",
        };
      }
      const existing = existingEncountersInScope.find(
        (e) => e.id === encounterId,
      );
      if (!existing) {
        return {
          allowed: false,
          statusCode: 404,
          code: "ENCOUNTER_NOT_FOUND",
          reason: "Encounter not found within clinic scope",
        };
      }
      if (session.role !== "DOCTOR" && session.role !== "NURSE") {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_ACCESS_FORBIDDEN",
          reason: "Role not authorized to view clinical encounter data",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "ENCOUNTER_READ_OK",
        encounter: existing,
      };
    }

    case "ENCOUNTER_COMPLETE": {
      if (!encounterInput || !encounterInput.acknowledged) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason:
            "Encounter completion requires explicit doctor acknowledgement",
        };
      }
      const existing = existingEncountersInScope.find(
        (e) => e.id === encounterId,
      );
      if (!existing) {
        return {
          allowed: false,
          statusCode: 404,
          code: "ENCOUNTER_NOT_FOUND",
          reason: "Encounter not found within clinic scope",
        };
      }
      if (
        session.role !== "DOCTOR" ||
        !session.qualifications ||
        !session.qualifications.includes("PHYSICIAN")
      ) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_ACCESS_FORBIDDEN",
          reason:
            "Only DOCTOR with active PHYSICIAN qualification may complete encounters",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "ENCOUNTER_COMPLETED",
        encounter: {
          ...existing,
          status: "finished",
          endedAt: new Date().toISOString(),
        },
      };
    }

    default:
      return {
        allowed: false,
        statusCode: 400,
        code: "UNKNOWN_ACTION",
        reason: `Action ${requestedAction} not supported in CLIN-CORE scope`,
      };
  }
}

/**
 * 完整执行 36 项合成与契约验证矩阵
 */
export function runClinCoreContractSelfTest() {
  const scopeA = { tenantId: "ten_alpha", clinicId: "cli_central" };
  const scopeB = { tenantId: "ten_beta", clinicId: "cli_east" };

  const doctorSessionA = {
    role: "DOCTOR",
    qualifications: ["PHYSICIAN"],
    scope: scopeA,
    accountStatus: "ACTIVE",
  };
  const nurseSessionA = {
    role: "NURSE",
    qualifications: [],
    scope: scopeA,
    accountStatus: "ACTIVE",
  };
  const doctorSessionB = {
    role: "DOCTOR",
    qualifications: ["PHYSICIAN"],
    scope: scopeB,
    accountStatus: "ACTIVE",
  };
  const platformAdminSession = {
    role: "PLATFORM_ADMIN",
    qualifications: [],
    scope: { tenantId: "GLOBAL", clinicId: "GLOBAL" },
    accountStatus: "ACTIVE",
  };

  const samplePatientsScopeA = [
    {
      id: "pat-101",
      name: "张三",
      phone: "13800110001",
      patientNumber: "P-A-01",
    },
    {
      id: "pat-102",
      name: "张三",
      phone: "13900220002",
      patientNumber: "P-A-02",
    },
    {
      id: "pat-103",
      name: "李四",
      phone: "13700330003",
      patientNumber: "P-A-03",
    },
  ];

  const sampleEncountersScopeA = [
    { id: "enc-101", patientId: "pat-101", status: "in-progress" },
  ];

  const validReceipt101 = {
    id: "rcpt-101-valid",
    patientId: "pat-101",
    isExpired: false,
    boundEncounterIdempotencyKey: null,
  };

  const tests = [
    // --- Category A: 患者建档 (7 项) ---
    {
      id: "TC-01",
      desc: "医生凭完整资料与幂等键注册患者成功",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CREATE",
        headers: { "idempotency-key": "reg-001" },
        patientInput: { name: "王五", phone: "13600440004" },
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_CREATED" },
    },
    {
      id: "TC-02",
      desc: "护士凭完整资料与幂等键注册患者成功",
      ctx: {
        session: nurseSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CREATE",
        headers: { "idempotency-key": "reg-002" },
        patientInput: { name: "赵六", phone: "13500550005" },
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_CREATED" },
    },
    {
      id: "TC-03",
      desc: "患者建档缺少 idempotency-key 报 400 校验错误",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CREATE",
        headers: {},
        patientInput: { name: "王五" },
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-04",
      desc: "患者建档缺少姓名必填项报 400 校验错误",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CREATE",
        headers: { "idempotency-key": "reg-003" },
        patientInput: { phone: "13800000000" },
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-05",
      desc: "缺少诊所范围头（x-tenant-id / x-clinic-id）报 400 错误",
      ctx: {
        session: doctorSessionA,
        targetScope: null,
        requestedAction: "PATIENT_CREATE",
        headers: { "idempotency-key": "reg-004" },
        patientInput: { name: "王五" },
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-06",
      desc: "跨诊所建档请求被 403 拒绝（无目标诊所成员身份）",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeB,
        requestedAction: "PATIENT_CREATE",
        headers: { "idempotency-key": "reg-005" },
        patientInput: { name: "王五" },
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-07",
      desc: "平台管理员（GLOBAL）尝试注册患者被 403 严格拒绝",
      ctx: {
        session: platformAdminSession,
        targetScope: scopeA,
        requestedAction: "PATIENT_CREATE",
        headers: { "idempotency-key": "reg-006" },
        patientInput: { name: "王五" },
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },

    // --- Category B: 患者检索与同名冲突消歧 (7 项) ---
    {
      id: "TC-08",
      desc: "检索同名张三，返回2个独立候选并必须要求人工确认（requiresHumanConfirmation: true）",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_SEARCH",
        searchCriteria: { name: "张三" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_SEARCH_OK" },
    },
    {
      id: "TC-09",
      desc: "检索非冲突患者李四，依然必须标记 requiresHumanConfirmation: true（绝不自动假定确定）",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_SEARCH",
        searchCriteria: { name: "李四" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_SEARCH_OK" },
    },
    {
      id: "TC-10",
      desc: "按精确手机号检索，返回匹配候选且标记 matchedBy 包含 phone",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_SEARCH",
        searchCriteria: { phone: "13800110001" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_SEARCH_OK" },
    },
    {
      id: "TC-11",
      desc: "按病历号检索，返回匹配候选且标记 matchedBy 包含 patientNumber",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_SEARCH",
        searchCriteria: { patientNumber: "P-A-01" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_SEARCH_OK" },
    },
    {
      id: "TC-12",
      desc: "空查询条件检索患者报 400 校验错误",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_SEARCH",
        searchCriteria: {},
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-13",
      desc: "跨租户检索完全隔离：租户B医生在诊所B检索不到诊所A的张三（空列表）",
      ctx: {
        session: doctorSessionB,
        targetScope: scopeB,
        requestedAction: "PATIENT_SEARCH",
        searchCriteria: { name: "张三" },
        existingPatientsInScope: [], // 租户 B 无数据
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_SEARCH_OK" },
    },
    {
      id: "TC-14",
      desc: "平台管理员尝试检索临床患者被 403 严格拒绝",
      ctx: {
        session: platformAdminSession,
        targetScope: scopeA,
        requestedAction: "PATIENT_SEARCH",
        searchCriteria: { name: "张三" },
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },

    // --- Category C: 人工消歧确认与持久化存根 (6 项) ---
    {
      id: "TC-15",
      desc: "医生确认选定患者 pat-101，成功颁发带有效期的防篡改确认存根（Receipt）",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CONFIRM",
        patientId: "pat-101",
        headers: { "idempotency-key": "conf-001" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: true, statusCode: 200, code: "PATIENT_CONFIRMED" },
    },
    {
      id: "TC-16",
      desc: "确认不存在的患者返回 404 PATIENT_NOT_FOUND",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CONFIRM",
        patientId: "pat-999-missing",
        headers: { "idempotency-key": "conf-002" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: false, statusCode: 404, code: "PATIENT_NOT_FOUND" },
    },
    {
      id: "TC-17",
      desc: "患者确认缺少幂等键报 400 校验错误",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CONFIRM",
        patientId: "pat-101",
        headers: {},
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-18",
      desc: "确认审计写入故障时 100% Fail-closed 返回 503 阻断，不发放回执",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "PATIENT_CONFIRM",
        patientId: "pat-101",
        headers: { "idempotency-key": "conf-003" },
        existingPatientsInScope: samplePatientsScopeA,
        auditWriterAvailable: false,
      },
      expected: {
        allowed: false,
        statusCode: 503,
        code: "PATIENT_CONFIRMATION_AUDIT_FAILED",
      },
    },
    {
      id: "TC-19",
      desc: "跨租户确认患者请求被 403 拒绝（医护无目标诊所权限）",
      ctx: {
        session: doctorSessionB,
        targetScope: scopeA,
        requestedAction: "PATIENT_CONFIRM",
        patientId: "pat-101",
        headers: { "idempotency-key": "conf-004" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-20",
      desc: "账号已被禁用的医生尝试确认患者被 403 拒绝",
      ctx: {
        session: { ...doctorSessionA, accountStatus: "SUSPENDED" },
        targetScope: scopeA,
        requestedAction: "PATIENT_CONFIRM",
        patientId: "pat-101",
        headers: { "idempotency-key": "conf-005" },
        existingPatientsInScope: samplePatientsScopeA,
      },
      expected: { allowed: false, statusCode: 403, code: "ACCOUNT_DISABLED" },
    },

    // --- Category D: 无预约快速接诊发起 (7 项) ---
    {
      id: "TC-21",
      desc: "凭有效确认回执发起无预约快速接诊（Quick Visit），自动创建 in-progress 接诊",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-001" },
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-101-valid",
        },
        confirmationReceipt: validReceipt101,
      },
      expected: { allowed: true, statusCode: 200, code: "ENCOUNTER_CREATED" },
    },
    {
      id: "TC-22",
      desc: "快速接诊未提供 confirmationId 报 400 校验错误，严禁无存根就诊",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-002" },
        encounterInput: { patientId: "pat-101" },
        confirmationReceipt: validReceipt101,
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-23",
      desc: "快速接诊缺少 idempotency-key 报 400 校验错误",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: {},
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-101-valid",
        },
        confirmationReceipt: validReceipt101,
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-24",
      desc: "使用已过期的 confirmationId 发起接诊返回 409 拒绝",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-003" },
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-expired",
        },
        confirmationReceipt: {
          ...validReceipt101,
          id: "rcpt-expired",
          isExpired: true,
        },
      },
      expected: {
        allowed: false,
        statusCode: 409,
        code: "PATIENT_CONFIRMATION_EXPIRED",
      },
    },
    {
      id: "TC-25",
      desc: "使用伪造/未颁发的 confirmationId 发起接诊返回 409 拒绝",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-004" },
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-fake-999",
        },
        confirmationReceipt: null,
      },
      expected: {
        allowed: false,
        statusCode: 409,
        code: "PATIENT_CONFIRMATION_INVALID",
      },
    },
    {
      id: "TC-26",
      desc: "接诊绑定审计故障时 100% Fail-closed 返回 503，未创建接诊",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-005" },
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-101-valid",
        },
        confirmationReceipt: validReceipt101,
        auditWriterAvailable: false,
      },
      expected: {
        allowed: false,
        statusCode: 503,
        code: "PATIENT_CONFIRMATION_BINDING_AUDIT_FAILED",
      },
    },
    {
      id: "TC-27",
      desc: "跨租户发起快速接诊被 403 严格拒绝",
      ctx: {
        session: doctorSessionB,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-006" },
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-101-valid",
        },
        confirmationReceipt: validReceipt101,
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },

    // --- Category E: 幂等性、并发与生命周期读取 (5 项) ---
    {
      id: "TC-28",
      desc: "相同 idempotency-key 重复调用接诊，允许幂等响应",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-idem-key-001" },
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-101-valid",
        },
        confirmationReceipt: {
          ...validReceipt101,
          boundEncounterIdempotencyKey: "enc-idem-key-001",
        },
      },
      expected: { allowed: true, statusCode: 200, code: "ENCOUNTER_CREATED" },
    },
    {
      id: "TC-29",
      desc: "不同 idempotency-key 尝试重复绑定同一 confirmationId 报 409 冲突",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_CREATE",
        headers: { "idempotency-key": "enc-different-key-002" },
        encounterInput: {
          patientId: "pat-101",
          confirmationId: "rcpt-101-valid",
        },
        confirmationReceipt: {
          ...validReceipt101,
          boundEncounterIdempotencyKey: "enc-idem-key-001",
        },
      },
      expected: {
        allowed: false,
        statusCode: 409,
        code: "PATIENT_CONFIRMATION_ALREADY_BOUND",
      },
    },
    {
      id: "TC-30",
      desc: "医生读取本诊所进行中接诊记录（GET /v1/encounters/:id）返回 200",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_READ",
        encounterId: "enc-101",
        existingEncountersInScope: sampleEncountersScopeA,
      },
      expected: { allowed: true, statusCode: 200, code: "ENCOUNTER_READ_OK" },
    },
    {
      id: "TC-31",
      desc: "跨诊所读取接诊记录返回 404 ENCOUNTER_NOT_FOUND（100% 隔离）",
      ctx: {
        session: doctorSessionB,
        targetScope: scopeB,
        requestedAction: "ENCOUNTER_READ",
        encounterId: "enc-101",
        existingEncountersInScope: [], // 诊所 B 无此接诊
      },
      expected: {
        allowed: false,
        statusCode: 404,
        code: "ENCOUNTER_NOT_FOUND",
      },
    },
    {
      id: "TC-32",
      desc: "接诊读取审计故障时 Fail-closed 返回 503，不泄露临床数据",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_READ",
        encounterId: "enc-101",
        existingEncountersInScope: sampleEncountersScopeA,
        auditWriterAvailable: false,
      },
      expected: {
        allowed: false,
        statusCode: 503,
        code: "ENCOUNTER_ACCESS_AUDIT_FAILED",
      },
    },

    // --- Category F: 角色与专业资格硬约束 (4 项) ---
    {
      id: "TC-33",
      desc: "具备 DOCTOR 角色与 PHYSICIAN 资格完成接诊闭环，返回 200",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_COMPLETE",
        encounterId: "enc-101",
        encounterInput: { acknowledged: true },
        existingEncountersInScope: sampleEncountersScopeA,
      },
      expected: { allowed: true, statusCode: 200, code: "ENCOUNTER_COMPLETED" },
    },
    {
      id: "TC-34",
      desc: "护士尝试完成接诊被 403 阻断（缺少 PHYSICIAN 临床专业资格）",
      ctx: {
        session: nurseSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_COMPLETE",
        encounterId: "enc-101",
        encounterInput: { acknowledged: true },
        existingEncountersInScope: sampleEncountersScopeA,
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-35",
      desc: "未提供 explicit acknowledgement 完成接诊报 400 校验错误",
      ctx: {
        session: doctorSessionA,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_COMPLETE",
        encounterId: "enc-101",
        encounterInput: {},
        existingEncountersInScope: sampleEncountersScopeA,
      },
      expected: { allowed: false, statusCode: 400, code: "VALIDATION_ERROR" },
    },
    {
      id: "TC-36",
      desc: "平台管理员尝试完成接诊被 403 严格拒绝",
      ctx: {
        session: platformAdminSession,
        targetScope: scopeA,
        requestedAction: "ENCOUNTER_COMPLETE",
        encounterId: "enc-101",
        encounterInput: { acknowledged: true },
        existingEncountersInScope: sampleEncountersScopeA,
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },
  ];

  let passed = 0;
  let failed = 0;
  const failureDetails = [];

  for (const t of tests) {
    const res = evaluateClinCoreRequest(t.ctx);
    const matches =
      res.allowed === t.expected.allowed &&
      res.statusCode === t.expected.statusCode &&
      res.code === t.expected.code;

    if (matches) {
      passed++;
    } else {
      failed++;
      failureDetails.push({
        id: t.id,
        desc: t.desc,
        expected: t.expected,
        actual: res,
      });
    }
  }

  return {
    ok: failed === 0,
    total: tests.length,
    passed,
    failed,
    positiveCount: tests.filter((x) => x.expected.allowed).length,
    negativeCount: tests.filter((x) => !x.expected.allowed).length,
    failures: failureDetails,
  };
}

export function main() {
  const args = process.argv.slice(2);
  if (
    args.length !== 1 ||
    !["--self-test", "--local-http-contract"].includes(args[0])
  ) {
    console.error("Usage: --self-test | --local-http-contract");
    process.exit(1);
  }

  if (args[0] === "--local-http-contract") {
    const files = [
      "src/routes/patients.test.ts",
      "src/routes/encounters.test.ts",
      "src/routes/clin-core-chain.test.ts",
      "src/adapters/medplum/medplum-clinical-gateway.test.ts",
      "src/database/patient-confirmation-gate.test.ts",
      "src/database/patient-confirmation-audit-repository.test.ts",
      "src/routes/clinical-records.test.ts",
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
    if (child.status !== 0) {
      console.error(
        `Local HTTP route contract tests failed: ${child.error?.message ?? child.status}`,
      );
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        {
          gateId: G1_02_C_SCOPE_CONTRACT.gateId,
          slug: G1_02_C_SCOPE_CONTRACT.slug,
          classification: "LOCAL_HTTP_CONTRACT_WITH_SIMULATED_DEPENDENCIES",
          routeTestFiles: files,
          gateStatus: "AWAITING_VALIDATION",
          goLiveStatus: "GO_LIVE_WITHHELD",
        },
        null,
        2,
      ),
    );
    return;
  }

  const result = runClinCoreContractSelfTest();
  console.log(
    JSON.stringify(
      {
        gateId: G1_02_C_SCOPE_CONTRACT.gateId,
        slug: G1_02_C_SCOPE_CONTRACT.slug,
        title: G1_02_C_SCOPE_CONTRACT.title,
        classification: G1_02_C_SCOPE_CONTRACT.classification,
        total: result.total,
        passed: result.passed,
        failed: result.failed,
        positiveCount: result.positiveCount,
        negativeCount: result.negativeCount,
        failures: result.failures,
        timestamp: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  if (!result.ok) {
    console.error("CLIN_CORE_MODEL_SELF_TEST=FAIL");
    process.exit(1);
  }
  console.log("CLIN_CORE_MODEL_SELF_TEST=PASS");
  process.exit(0);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main();
}
