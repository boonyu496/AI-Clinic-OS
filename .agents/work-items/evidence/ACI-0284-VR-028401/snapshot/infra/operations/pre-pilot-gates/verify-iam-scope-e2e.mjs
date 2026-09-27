import { createHash } from "node:crypto";

export function computeSha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export const G1_01_B_SCOPE_CONTRACT = {
  gateId: "G1-01-B",
  slug: "IAM-SCOPE-01",
  title:
    "G1-01-B 四类内部工作台服务端鉴权隔离、邀请制与会话即时吊销（租户与诊所多环境隔离与平台管理员管理面配置装配）",
  classification: "SYNTHETIC_AND_CONTRACT_VERIFIED",
  allowedWorkspaceRoles: ["PLATFORM_ADMIN", "CLINIC_ADMIN", "DOCTOR", "NURSE"],
  prescribingQualifications: ["PHYSICIAN"],
  safeDefault: "STOP_NO_WRITE",
};

/**
 * 结构化评估多环境身份、工作台鉴权与范围隔离请求
 */
export function evaluateStaffScopeRequest(context) {
  const {
    session,
    requestedResourceKind,
    requestedAction,
    targetWorkspaceId,
    targetScope,
    headers = {},
    invitation,
    accountStatus = "ACTIVE",
    isPublicRegistrationAttempt = false,
    auditWriterAvailable = true,
    identityResolverAvailable = true,
    authorizationServiceAvailable = true,
  } = context ?? {};

  // 1. 系统可用性守卫（Fail-closed）
  if (!auditWriterAvailable) {
    return {
      allowed: false,
      statusCode: 503,
      code: "AUDIT_WRITE_FAILED",
      reason: "Audit writer unavailable; action fails closed",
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

  // 2. 公开自注册彻底阻断（必须经由邀请制）
  if (isPublicRegistrationAttempt) {
    return {
      allowed: false,
      statusCode: 403,
      code: "PUBLIC_REGISTRATION_DISABLED",
      reason: "Public employee self-registration is strictly forbidden",
    };
  }

  // 3. 邀请生命周期守卫（针对邀请创建或接受）
  if (requestedAction === "STAFF_INVITATION_CREATE") {
    if (!session || session.role !== "CLINIC_ADMIN") {
      return {
        allowed: false,
        statusCode: 403,
        code: "STAFF_IDENTITY_FORBIDDEN",
        reason: "Only CLINIC_ADMIN may issue employee invitations",
      };
    }
    const targetRole = context.targetInvitationRole;
    if (!["DOCTOR", "NURSE", "CLINIC_ADMIN"].includes(targetRole)) {
      return {
        allowed: false,
        statusCode: 403,
        code: "INVITATION_ROLE_NOT_ALLOWED",
        reason: "PLATFORM_ADMIN cannot be provisioned via staff invitations",
      };
    }
    return { allowed: true, statusCode: 200, code: "INVITATION_CREATED" };
  }

  if (requestedAction === "STAFF_INVITATION_ACCEPT") {
    if (!invitation) {
      return {
        allowed: false,
        statusCode: 404,
        code: "INVITATION_NOT_FOUND",
        reason: "Invitation not found",
      };
    }
    if (invitation.status === "REVOKED") {
      return {
        allowed: false,
        statusCode: 409,
        code: "INVITATION_REVOKED",
        reason: "Invitation has been revoked by administrator",
      };
    }
    if (invitation.status === "ACCEPTED") {
      return {
        allowed: false,
        statusCode: 409,
        code: "INVITATION_ALREADY_ACCEPTED",
        reason: "Invitation has already been consumed",
      };
    }
    const now = context.now ? new Date(context.now) : new Date();
    if (
      invitation.expiresAt &&
      now.getTime() > new Date(invitation.expiresAt).getTime()
    ) {
      return {
        allowed: false,
        statusCode: 409,
        code: "INVITATION_EXPIRED",
        reason: "Invitation has expired beyond 72h TTL",
      };
    }
    return { allowed: true, statusCode: 200, code: "INVITATION_ACCEPTED" };
  }

  // 4. 会话与账号有效性守卫
  if (!session) {
    return {
      allowed: false,
      statusCode: 401,
      code: "SESSION_NOT_FOUND",
      reason: "No active session provided",
    };
  }

  if (accountStatus !== "ACTIVE") {
    return {
      allowed: false,
      statusCode: 403,
      code: "ACCOUNT_DEACTIVATED",
      reason: "Staff account has been deactivated or revoked",
    };
  }

  if (session.status === "REVOKED" || session.revokedAt) {
    return {
      allowed: false,
      statusCode: 401,
      code: "SESSION_REVOKED",
      reason: "Session has been revoked immediately",
    };
  }

  const now = context.now ? new Date(context.now) : new Date();
  if (
    session.expiresAt &&
    now.getTime() > new Date(session.expiresAt).getTime()
  ) {
    return {
      allowed: false,
      statusCode: 401,
      code: "SESSION_EXPIRED",
      reason: "Session has expired beyond 12h TTL",
    };
  }

  // 5. 租户与作用域隔离守卫
  const principalScope = session.scope ?? {
    tenantId: "tenant-a",
    clinicId: "clinic-a",
  };
  if (targetScope) {
    if (
      targetScope.tenantId &&
      targetScope.tenantId !== principalScope.tenantId
    ) {
      return {
        allowed: false,
        statusCode: 403,
        code: "STAFF_IDENTITY_FORBIDDEN",
        reason:
          "Cross-tenant access forbidden: principal tenant does not match target tenant",
      };
    }
    if (
      targetScope.clinicId &&
      targetScope.clinicId !== principalScope.clinicId
    ) {
      return {
        allowed: false,
        statusCode: 403,
        code: "STAFF_IDENTITY_FORBIDDEN",
        reason:
          "Cross-clinic access forbidden: principal clinic does not match target clinic",
      };
    }
  }

  // 请求头伪造防范
  if (headers["x-role"] && headers["x-role"] !== session.role) {
    return {
      allowed: false,
      statusCode: 403,
      code: "ROLE_ASSIGNMENT_REQUIRED",
      reason:
        "Caller-supplied role header does not match authenticated principal role assignment",
    };
  }

  // 6. 工作台服务端鉴权隔离（Workspace Shell Mutual Exclusion）
  if (targetWorkspaceId) {
    if (targetWorkspaceId === "platform-admin") {
      if (session.role !== "PLATFORM_ADMIN") {
        return {
          allowed: false,
          statusCode: 403,
          code: "WORKSPACE_ACCESS_FORBIDDEN",
          reason:
            "Only PLATFORM_ADMIN may access platform-admin workspace shell",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      };
    }

    if (targetWorkspaceId === "clinic-admin") {
      if (session.role !== "CLINIC_ADMIN") {
        return {
          allowed: false,
          statusCode: 403,
          code: "WORKSPACE_ACCESS_FORBIDDEN",
          reason: "Only CLINIC_ADMIN may access clinic-admin workspace shell",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      };
    }

    if (targetWorkspaceId === "doctor") {
      if (session.role !== "DOCTOR") {
        return {
          allowed: false,
          statusCode: 403,
          code: "WORKSPACE_ACCESS_FORBIDDEN",
          reason: "Only DOCTOR may access doctor workspace shell",
        };
      }
      const qualifications = session.qualifications ?? [];
      if (!qualifications.includes("PHYSICIAN")) {
        return {
          allowed: false,
          statusCode: 403,
          code: "WORKSPACE_ACCESS_FORBIDDEN",
          reason:
            "Active PHYSICIAN qualification required to access doctor workspace shell",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      };
    }

    if (targetWorkspaceId === "nurse") {
      if (session.role !== "NURSE") {
        return {
          allowed: false,
          statusCode: 403,
          code: "WORKSPACE_ACCESS_FORBIDDEN",
          reason: "Only NURSE may access nurse workspace shell",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      };
    }
  }

  // 7. 平台管理员边界防范（平台管理员严禁访问特定诊所临床事实）
  if (session.role === "PLATFORM_ADMIN") {
    const clinicalActions = [
      "PATIENT_SEARCH",
      "PATIENT_CREATE",
      "PATIENT_CONFIRM_EXISTING",
      "CLINICAL_NOTE_DRAFT_READ",
      "CLINICAL_NOTE_DRAFT_WRITE",
      "CLINICAL_NOTE_CONFIRM",
      "FORMAL_PRESCRIPTION_SIGN",
      "DISPENSE_VERIFY",
    ];
    if (clinicalActions.includes(requestedAction)) {
      return {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
        reason:
          "PLATFORM_ADMIN is strictly isolated from clinic clinical facts and patient records",
      };
    }
  }

  // 普通诊所角色严禁访问平台管理员管理面
  if (
    requestedAction === "TENANT_CREATE" ||
    requestedResourceKind === "PLATFORM_OPERATIONS"
  ) {
    if (session.role !== "PLATFORM_ADMIN") {
      return {
        allowed: false,
        statusCode: 403,
        code: "PLATFORM_ADMIN_ACCESS_FORBIDDEN",
        reason: "Only PLATFORM_ADMIN may access platform management operations",
      };
    }
    return {
      allowed: true,
      statusCode: 200,
      code: "PLATFORM_OPERATION_ALLOWED",
    };
  }

  // 8. 两权分立硬性约束与操作级鉴权（SCOPE-IAM-03）
  if (requestedAction === "FORMAL_PRESCRIPTION_SIGN") {
    if (session.role !== "DOCTOR") {
      return {
        allowed: false,
        statusCode: 403,
        code: "ROLE_ASSIGNMENT_REQUIRED",
        reason: "Only DOCTOR may sign formal prescriptions",
      };
    }
    const qualifications = session.qualifications ?? [];
    if (!qualifications.includes("PHYSICIAN")) {
      return {
        allowed: false,
        statusCode: 403,
        code: "CLINICIAN_QUALIFICATION_REQUIRED",
        reason:
          "Active PHYSICIAN qualification required to sign formal prescriptions",
      };
    }
    return {
      allowed: true,
      statusCode: 200,
      code: "PRESCRIPTION_SIGN_ALLOWED",
    };
  }

  if (requestedAction === "DISPENSE_VERIFY") {
    if (!["DOCTOR", "NURSE"].includes(session.role)) {
      return {
        allowed: false,
        statusCode: 403,
        code: "ROLE_ASSIGNMENT_REQUIRED",
        reason:
          "Only DOCTOR or NURSE may perform dispense secondary verification",
      };
    }
    if (context.isSameActorDispenseWithoutSoloExemption) {
      return {
        allowed: false,
        statusCode: 403,
        code: "DISPENSE_TWO_PERSON_RULE_REQUIRED",
        reason:
          "Prescribing physician cannot dispense directly without explicit SOLO verified receipt",
      };
    }
    return { allowed: true, statusCode: 200, code: "DISPENSE_VERIFY_ALLOWED" };
  }

  return { allowed: true, statusCode: 200, code: "ACTION_PERMITTED" };
}

/**
 * 运行 46 项完整合成策略对抗自测
 */
export function runSelfTest() {
  const tests = [
    // --- Category A: 四类工作台互相排斥鉴权矩阵 (17 项) ---
    {
      id: "TC-01",
      desc: "PLATFORM_ADMIN 访问 /platform-admin 正常放行",
      ctx: {
        session: {
          role: "PLATFORM_ADMIN",
          scope: { tenantId: "GLOBAL", clinicId: "GLOBAL" },
        },
        targetWorkspaceId: "platform-admin",
      },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      },
    },
    {
      id: "TC-02",
      desc: "PLATFORM_ADMIN 访问 /clinic-admin 严格阻断",
      ctx: {
        session: { role: "PLATFORM_ADMIN" },
        targetWorkspaceId: "clinic-admin",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-03",
      desc: "PLATFORM_ADMIN 访问 /doctor 严格阻断",
      ctx: { session: { role: "PLATFORM_ADMIN" }, targetWorkspaceId: "doctor" },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-04",
      desc: "PLATFORM_ADMIN 访问 /nurse 严格阻断",
      ctx: { session: { role: "PLATFORM_ADMIN" }, targetWorkspaceId: "nurse" },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-05",
      desc: "CLINIC_ADMIN 访问 /platform-admin 严格阻断",
      ctx: {
        session: { role: "CLINIC_ADMIN" },
        targetWorkspaceId: "platform-admin",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-06",
      desc: "CLINIC_ADMIN 访问 /clinic-admin 正常放行",
      ctx: {
        session: { role: "CLINIC_ADMIN" },
        targetWorkspaceId: "clinic-admin",
      },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      },
    },
    {
      id: "TC-07",
      desc: "CLINIC_ADMIN 访问 /doctor 严格阻断",
      ctx: { session: { role: "CLINIC_ADMIN" }, targetWorkspaceId: "doctor" },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-08",
      desc: "CLINIC_ADMIN 访问 /nurse 严格阻断",
      ctx: { session: { role: "CLINIC_ADMIN" }, targetWorkspaceId: "nurse" },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-09",
      desc: "DOCTOR (带 PHYSICIAN 资格) 访问 /doctor 正常放行",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        targetWorkspaceId: "doctor",
      },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      },
    },
    {
      id: "TC-10",
      desc: "DOCTOR (无 PHYSICIAN 资格) 访问 /doctor 严格阻断",
      ctx: {
        session: { role: "DOCTOR", qualifications: [] },
        targetWorkspaceId: "doctor",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-11",
      desc: "DOCTOR 访问 /platform-admin 严格阻断",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        targetWorkspaceId: "platform-admin",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-12",
      desc: "DOCTOR 访问 /clinic-admin 严格阻断",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        targetWorkspaceId: "clinic-admin",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-13",
      desc: "DOCTOR 访问 /nurse 严格阻断",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        targetWorkspaceId: "nurse",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-14",
      desc: "NURSE 访问 /nurse 正常放行",
      ctx: { session: { role: "NURSE" }, targetWorkspaceId: "nurse" },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      },
    },
    {
      id: "TC-15",
      desc: "NURSE 访问 /platform-admin 严格阻断",
      ctx: { session: { role: "NURSE" }, targetWorkspaceId: "platform-admin" },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-16",
      desc: "NURSE 访问 /clinic-admin 严格阻断",
      ctx: { session: { role: "NURSE" }, targetWorkspaceId: "clinic-admin" },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-17",
      desc: "NURSE 访问 /doctor 严格阻断",
      ctx: { session: { role: "NURSE" }, targetWorkspaceId: "doctor" },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "WORKSPACE_ACCESS_FORBIDDEN",
      },
    },

    // --- Category B: 处方开立与发药调剂两权分立 (10 项) ---
    {
      id: "TC-18",
      desc: "DOCTOR+PHYSICIAN 签署处方正常放行",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        requestedAction: "FORMAL_PRESCRIPTION_SIGN",
      },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "PRESCRIPTION_SIGN_ALLOWED",
      },
    },
    {
      id: "TC-19",
      desc: "DOCTOR 无 PHYSICIAN 资格签署处方严格阻断",
      ctx: {
        session: { role: "DOCTOR", qualifications: [] },
        requestedAction: "FORMAL_PRESCRIPTION_SIGN",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICIAN_QUALIFICATION_REQUIRED",
      },
    },
    {
      id: "TC-20",
      desc: "NURSE 尝试签署处方严格阻断",
      ctx: {
        session: { role: "NURSE" },
        requestedAction: "FORMAL_PRESCRIPTION_SIGN",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "ROLE_ASSIGNMENT_REQUIRED",
      },
    },
    {
      id: "TC-21",
      desc: "CLINIC_ADMIN 尝试签署处方严格阻断",
      ctx: {
        session: { role: "CLINIC_ADMIN" },
        requestedAction: "FORMAL_PRESCRIPTION_SIGN",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "ROLE_ASSIGNMENT_REQUIRED",
      },
    },
    {
      id: "TC-22",
      desc: "PLATFORM_ADMIN 尝试签署处方严格阻断",
      ctx: {
        session: { role: "PLATFORM_ADMIN" },
        requestedAction: "FORMAL_PRESCRIPTION_SIGN",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-23",
      desc: "DOCTOR 执行发药核验放行",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        requestedAction: "DISPENSE_VERIFY",
      },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "DISPENSE_VERIFY_ALLOWED",
      },
    },
    {
      id: "TC-24",
      desc: "NURSE 执行发药核验放行",
      ctx: { session: { role: "NURSE" }, requestedAction: "DISPENSE_VERIFY" },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "DISPENSE_VERIFY_ALLOWED",
      },
    },
    {
      id: "TC-25",
      desc: "CLINIC_ADMIN 尝试发药核验严格阻断",
      ctx: {
        session: { role: "CLINIC_ADMIN" },
        requestedAction: "DISPENSE_VERIFY",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "ROLE_ASSIGNMENT_REQUIRED",
      },
    },
    {
      id: "TC-26",
      desc: "PLATFORM_ADMIN 尝试发药核验严格阻断",
      ctx: {
        session: { role: "PLATFORM_ADMIN" },
        requestedAction: "DISPENSE_VERIFY",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-27",
      desc: "同处方同 actor 调剂在非 SOLO 核验下拦截",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        requestedAction: "DISPENSE_VERIFY",
        isSameActorDispenseWithoutSoloExemption: true,
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "DISPENSE_TWO_PERSON_RULE_REQUIRED",
      },
    },

    // --- Category C: 员工邀请制与自注册禁用 (7 项) ---
    {
      id: "TC-28",
      desc: "CLINIC_ADMIN 发起 DOCTOR 邀请放行",
      ctx: {
        session: { role: "CLINIC_ADMIN" },
        requestedAction: "STAFF_INVITATION_CREATE",
        targetInvitationRole: "DOCTOR",
      },
      expected: { allowed: true, statusCode: 200, code: "INVITATION_CREATED" },
    },
    {
      id: "TC-29",
      desc: "CLINIC_ADMIN 尝试邀请 PLATFORM_ADMIN 严格拦截",
      ctx: {
        session: { role: "CLINIC_ADMIN" },
        requestedAction: "STAFF_INVITATION_CREATE",
        targetInvitationRole: "PLATFORM_ADMIN",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "INVITATION_ROLE_NOT_ALLOWED",
      },
    },
    {
      id: "TC-30",
      desc: "DOCTOR 尝试发起员工邀请被拒绝",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        requestedAction: "STAFF_INVITATION_CREATE",
        targetInvitationRole: "NURSE",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "STAFF_IDENTITY_FORBIDDEN",
      },
    },
    {
      id: "TC-31",
      desc: "匿名自注册端点调用直接禁用",
      ctx: { isPublicRegistrationAttempt: true },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "PUBLIC_REGISTRATION_DISABLED",
      },
    },
    {
      id: "TC-32",
      desc: "超过 72h TTL 的过期邀请接受被拒绝",
      ctx: {
        requestedAction: "STAFF_INVITATION_ACCEPT",
        invitation: {
          status: "PENDING",
          expiresAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        },
      },
      expected: { allowed: false, statusCode: 409, code: "INVITATION_EXPIRED" },
    },
    {
      id: "TC-33",
      desc: "已撤销邀请接受被拒绝",
      ctx: {
        requestedAction: "STAFF_INVITATION_ACCEPT",
        invitation: {
          status: "REVOKED",
          expiresAt: new Date(Date.now() + 86400 * 1000).toISOString(),
        },
      },
      expected: { allowed: false, statusCode: 409, code: "INVITATION_REVOKED" },
    },
    {
      id: "TC-34",
      desc: "已消费邀请二次接受被拒绝",
      ctx: {
        requestedAction: "STAFF_INVITATION_ACCEPT",
        invitation: {
          status: "ACCEPTED",
          expiresAt: new Date(Date.now() + 86400 * 1000).toISOString(),
        },
      },
      expected: {
        allowed: false,
        statusCode: 409,
        code: "INVITATION_ALREADY_ACCEPTED",
      },
    },

    // --- Category D: 账号禁用与会话即时吊销 (6 项) ---
    {
      id: "TC-35",
      desc: "有效活跃会话正常放行",
      ctx: {
        session: {
          role: "DOCTOR",
          qualifications: ["PHYSICIAN"],
          status: "ACTIVE",
        },
        requestedAction: "DOCTOR_WORKSPACE_READ",
        targetWorkspaceId: "doctor",
      },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "WORKSPACE_SHELL_GRANTED",
      },
    },
    {
      id: "TC-36",
      desc: "已吊销会话立即失效",
      ctx: {
        session: {
          role: "DOCTOR",
          qualifications: ["PHYSICIAN"],
          status: "REVOKED",
          revokedAt: new Date(),
        },
        targetWorkspaceId: "doctor",
      },
      expected: { allowed: false, statusCode: 401, code: "SESSION_REVOKED" },
    },
    {
      id: "TC-37",
      desc: "超过 12h TTL 的过期会话失效",
      ctx: {
        session: {
          role: "DOCTOR",
          qualifications: ["PHYSICIAN"],
          status: "ACTIVE",
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        },
        targetWorkspaceId: "doctor",
      },
      expected: { allowed: false, statusCode: 401, code: "SESSION_EXPIRED" },
    },
    {
      id: "TC-38",
      desc: "账号被禁用 (REVOKED) 时无法访问",
      ctx: {
        session: {
          role: "DOCTOR",
          qualifications: ["PHYSICIAN"],
          status: "ACTIVE",
        },
        accountStatus: "REVOKED",
        targetWorkspaceId: "doctor",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "ACCOUNT_DEACTIVATED",
      },
    },
    {
      id: "TC-39",
      desc: "无会话调用受保护资源返回 401",
      ctx: { session: null, targetWorkspaceId: "doctor" },
      expected: { allowed: false, statusCode: 401, code: "SESSION_NOT_FOUND" },
    },
    {
      id: "TC-40",
      desc: "审计服务不可用时强制 fail-closed (503)",
      ctx: {
        session: { role: "DOCTOR", qualifications: ["PHYSICIAN"] },
        auditWriterAvailable: false,
        targetWorkspaceId: "doctor",
      },
      expected: { allowed: false, statusCode: 503, code: "AUDIT_WRITE_FAILED" },
    },

    // --- Category E: 多环境租户隔离与平台管理员管理面隔离 (6 项) ---
    {
      id: "TC-41",
      desc: "PLATFORM_ADMIN 执行租户开通放行",
      ctx: {
        session: {
          role: "PLATFORM_ADMIN",
          scope: { tenantId: "GLOBAL", clinicId: "GLOBAL" },
        },
        requestedAction: "TENANT_CREATE",
      },
      expected: {
        allowed: true,
        statusCode: 200,
        code: "PLATFORM_OPERATION_ALLOWED",
      },
    },
    {
      id: "TC-42",
      desc: "PLATFORM_ADMIN 尝试检索患者被 403 严格阻断",
      ctx: {
        session: { role: "PLATFORM_ADMIN" },
        requestedAction: "PATIENT_SEARCH",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "CLINICAL_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-43",
      desc: "CLINIC_ADMIN 尝试执行平台租户开通被 403 严格阻断",
      ctx: {
        session: { role: "CLINIC_ADMIN" },
        requestedAction: "TENANT_CREATE",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "PLATFORM_ADMIN_ACCESS_FORBIDDEN",
      },
    },
    {
      id: "TC-44",
      desc: "跨租户访问请求被 403 拒绝",
      ctx: {
        session: {
          role: "DOCTOR",
          qualifications: ["PHYSICIAN"],
          scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
        },
        targetScope: { tenantId: "tenant-b", clinicId: "clinic-a" },
        targetWorkspaceId: "doctor",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "STAFF_IDENTITY_FORBIDDEN",
      },
    },
    {
      id: "TC-45",
      desc: "跨诊所访问请求被 403 拒绝",
      ctx: {
        session: {
          role: "DOCTOR",
          qualifications: ["PHYSICIAN"],
          scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
        },
        targetScope: { tenantId: "tenant-a", clinicId: "clinic-b" },
        targetWorkspaceId: "doctor",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "STAFF_IDENTITY_FORBIDDEN",
      },
    },
    {
      id: "TC-46",
      desc: "客户端伪造 x-role header 企图越权被阻断",
      ctx: {
        session: {
          role: "NURSE",
          scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
        },
        headers: { "x-role": "DOCTOR" },
        targetWorkspaceId: "nurse",
      },
      expected: {
        allowed: false,
        statusCode: 403,
        code: "ROLE_ASSIGNMENT_REQUIRED",
      },
    },
  ];

  let passed = 0;
  let failed = 0;
  const failureDetails = [];

  for (const t of tests) {
    const res = evaluateStaffScopeRequest(t.ctx);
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

if (process.argv.includes("--self-test")) {
  const result = runSelfTest();
  console.log(
    JSON.stringify(
      {
        gateId: G1_01_B_SCOPE_CONTRACT.gateId,
        slug: G1_01_B_SCOPE_CONTRACT.slug,
        title: G1_01_B_SCOPE_CONTRACT.title,
        selfTest: result,
        timestamp: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  if (!result.ok) {
    console.error("IAM_SCOPE_SYNTHETIC_POLICY_SELF_TEST=FAIL");
    process.exit(1);
  }
  console.log("IAM_SCOPE_SYNTHETIC_POLICY_SELF_TEST=PASS");
  process.exit(0);
}
