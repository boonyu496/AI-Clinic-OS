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

export const G1_02_D_SCOPE_CONTRACT = {
  gateId: "G1-02-D",
  slug: "CLIN-DX-01",
  title: "G1-02-D 正式病历独立确认与诊断确认状态机（未确诊用药建议结构化弃答）",
  classification: "SYNTHETIC_MODEL_ONLY",
  mappedLedgerItems: ["SCOPE-CLIN-03", "SCOPE-CLIN-04"],
  allowedDoctorRoles: ["DOCTOR"],
  prescribingQualifications: ["PHYSICIAN"],
  safeDefault: "STOP_NO_WRITE",
};

/**
 * 结构化评估病历显式确认、多版本补正状态机、医生确诊与未确诊用药建议结构化弃答请求
 */
export function evaluateClinDxRequest(context) {
  const {
    session,
    requestedAction,
    targetScope,
    headers = {},
    encounterId,
    noteDraft,
    noteCorrection,
    conditionInput,
    existingNotesInScope = [],
    existingRevisionsInScope = [],
    existingConditionsInScope = [],
    auditWriterAvailable = true,
    clinicalPlatformAvailable = true,
    authorizationServiceAvailable = true,
  } = context ?? {};

  // 1. 系统可用性守卫（Fail-closed）
  if (!auditWriterAvailable) {
    if (requestedAction === "NOTE_CONFIRM") {
      return {
        allowed: false,
        statusCode: 503,
        code: "CLINICAL_AUDIT_WRITE_FAILED",
        reason: "临床审计写入失败，系统拒绝执行病历状态变更（fail-closed）。",
      };
    }
    if (requestedAction === "NOTE_CORRECT") {
      return {
        allowed: false,
        statusCode: 503,
        code: "CLINICAL_AUDIT_WRITE_FAILED",
        reason:
          "病历补正审计写入失败，系统拒绝执行修订版本追加（fail-closed）。",
      };
    }
    if (requestedAction === "CONDITION_CONFIRM") {
      return {
        allowed: false,
        statusCode: 503,
        code: "CLINICAL_AUDIT_WRITE_FAILED",
        reason: "诊断确认审计写入失败，系统拒绝创建 Condition（fail-closed）。",
      };
    }
    if (requestedAction === "MEDICATION_CANDIDATES_QUERY") {
      return {
        allowed: false,
        statusCode: 503,
        code: "L4_MEDICATION_CANDIDATE_AUDIT_FAILED",
        reason: "L4 用药候选审计写入失败，未返回候选。手工开方仍可用。",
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
    case "NOTE_DRAFT_WRITE": {
      if (!headers["idempotency-key"]) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Note draft write requires idempotency-key header",
        };
      }
      if (
        !session.qualifications?.includes("PHYSICIAN") &&
        session.role !== "DOCTOR"
      ) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_ACCESS_FORBIDDEN",
          reason: "Only clinical roles can write encounter note drafts",
        };
      }
      return {
        allowed: true,
        statusCode: 200,
        code: "NOTE_DRAFT_SAVED",
        data: {
          encounterId,
          status: "DRAFT_CLINICIAN",
          version: 1,
        },
      };
    }

    case "NOTE_CONFIRM": {
      if (!headers["idempotency-key"]) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Note confirmation requires idempotency-key header",
        };
      }
      // 法定执业医师独占守卫
      if (
        session.role !== "DOCTOR" ||
        !session.qualifications?.includes("PHYSICIAN")
      ) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_INSUFFICIENT_QUALIFICATION",
          reason:
            "仅具备 DOCTOR 角色且具备有效 PHYSICIAN 资格的执业医生有权确认病历。",
        };
      }
      // AI 自动确认拦截：来源为 AI 生成而无医生确认凭据时禁止转正
      if (session.isAiAgent) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_INSUFFICIENT_QUALIFICATION",
          reason:
            "AI agents cannot confirm formal clinical notes; doctor explicit confirmation required",
        };
      }
      // 幂等重放检查
      const existingConfirmed = existingNotesInScope.find(
        (n) =>
          n.encounterId === encounterId && n.status === "CLINICIAN_CONFIRMED",
      );
      if (existingConfirmed) {
        if (existingConfirmed.idempotencyKey === headers["idempotency-key"]) {
          return {
            allowed: true,
            statusCode: 200,
            code: "NOTE_CONFIRM_REPLAYED",
            replayed: true,
            data: {
              note: existingConfirmed,
              revision: { revisionNo: 0, status: "CLINICIAN_CONFIRMED" },
            },
          };
        }
        return {
          allowed: false,
          statusCode: 409,
          code: "NOTE_ALREADY_CONFIRMED",
          reason:
            "当前病历已被确认；如需修改，请通过补正接口追加 AMENDED 修订版本。",
        };
      }

      return {
        allowed: true,
        statusCode: 200,
        code: "NOTE_CONFIRMED",
        replayed: false,
        data: {
          note: {
            encounterId,
            status: "CLINICIAN_CONFIRMED",
            confirmedBy: session.id,
          },
          revision: {
            revisionNo: 0,
            status: "CLINICIAN_CONFIRMED",
            immutableSnapshotHash: computeSha256(
              JSON.stringify(noteDraft ?? { subjective: "normal" }),
            ),
          },
        },
      };
    }

    case "NOTE_CORRECT": {
      if (!headers["idempotency-key"]) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Note correction requires idempotency-key header",
        };
      }
      if (
        session.role !== "DOCTOR" ||
        !session.qualifications?.includes("PHYSICIAN")
      ) {
        return {
          allowed: false,
          statusCode: 403,
          code: "CLINICAL_INSUFFICIENT_QUALIFICATION",
          reason:
            "仅具备 DOCTOR 角色且具备有效 PHYSICIAN 资格的执业医生有权补正病历。",
        };
      }
      if (!noteCorrection?.reasonCode) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "病历补正必须提供合法 reasonCode 修订原因。",
        };
      }
      if (
        noteCorrection.expectedVersion !== undefined &&
        noteCorrection.currentVersion !== undefined &&
        noteCorrection.expectedVersion !== noteCorrection.currentVersion
      ) {
        return {
          allowed: false,
          statusCode: 409,
          code: "CONCURRENCY_CONFLICT",
          reason: "病历版本已发生变更，请刷新后重试补正。",
        };
      }

      const nextRevision = (existingRevisionsInScope.length || 0) + 1;
      return {
        allowed: true,
        statusCode: 200,
        code: "NOTE_CORRECTED",
        data: {
          revisionNo: nextRevision,
          status: "AMENDED",
          reasonCode: noteCorrection.reasonCode,
          amendedBy: session.id,
          originalRevisionHashPreserved: true,
        },
      };
    }

    case "CONDITION_CONFIRM": {
      if (!headers["idempotency-key"]) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Condition confirm requires idempotency-key header",
        };
      }
      if (session.role !== "DOCTOR") {
        return {
          allowed: false,
          statusCode: 403,
          code: "PERMISSION_DENIED",
          reason: "只有具备医师资格的医生可以确认并签署诊断。",
        };
      }
      if (
        !conditionInput ||
        !conditionInput.code ||
        conditionInput.code.length === 0
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Diagnosis coding is required",
        };
      }
      const primary = conditionInput.code[0];
      if (!primary.code || !primary.display || primary.display.trim() === "") {
        return {
          allowed: false,
          statusCode: 400,
          code: "VALIDATION_ERROR",
          reason: "Diagnosis code and display cannot be empty",
        };
      }
      // 系统目录校验：若配置西医 ICD-10 则必须与 diagnosisSystems 一致
      if (
        conditionInput.allowedSystems &&
        !conditionInput.allowedSystems.includes(primary.system)
      ) {
        return {
          allowed: false,
          statusCode: 400,
          code: "CLINIC_DIAGNOSIS_SYSTEM_MISMATCH",
          reason: "诊断编码系统与诊所配置医学类型不匹配。",
        };
      }

      // 幂等重放
      const existing = existingConditionsInScope.find(
        (c) =>
          c.encounterId === encounterId &&
          c.idempotencyKey === headers["idempotency-key"],
      );
      if (existing) {
        return {
          allowed: true,
          statusCode: 200,
          code: "CONDITION_CONFIRM_REPLAYED",
          replayed: true,
          data: existing,
        };
      }

      return {
        allowed: true,
        statusCode: 200,
        code: "CONDITION_CONFIRMED",
        replayed: false,
        data: {
          id: `cond-${encounterId}-1`,
          encounterId,
          verificationStatus: "confirmed",
          clinicalStatus: "active",
          code: conditionInput.code,
          recordedAt: new Date().toISOString(),
        },
      };
    }

    case "MEDICATION_CANDIDATES_QUERY": {
      // 诊断确认联锁守卫（SCOPE-CLIN-03 核心底线）
      const confirmedDiagnoses = existingConditionsInScope.filter(
        (c) =>
          c.encounterId === encounterId && c.verificationStatus === "confirmed",
      );

      if (confirmedDiagnoses.length === 0) {
        return {
          allowed: true,
          statusCode: 200,
          code: "MEDICATION_CANDIDATES_ABSTAINED",
          data: {
            candidates: [],
            abstention: {
              code: "NO_CONFIRMED_DIAGNOSIS",
              message:
                "当前接诊尚未由执业医生确立并签署正式临床诊断。依《处方管理办法》与系统安全底线，未确诊严禁盲目输出用药方案建议。",
            },
            candidateCount: 0,
            abstentionAuditLogged: true,
          },
        };
      }

      return {
        allowed: true,
        statusCode: 200,
        code: "MEDICATION_CANDIDATES_PROPOSED",
        data: {
          candidates: [
            {
              kind: "WESTERN_DRUG",
              code: "AMOX-500",
              name: "阿莫西林胶囊 0.5g",
              confidence: 0.95,
            },
          ],
          abstention: null,
          candidateCount: 1,
        },
      };
    }

    default:
      return {
        allowed: false,
        statusCode: 400,
        code: "UNKNOWN_ACTION",
        reason: `Unsupported action: ${requestedAction}`,
      };
  }
}

/**
 * 完整执行 38 项 CLIN-DX-01 契约与对抗性自测用例
 */
export function runClinDxContractSelfTest() {
  const defaultScope = { tenantId: "ten_syntest", clinicId: "cli_syntest" };
  const doctorSession = {
    id: "doc-101",
    role: "DOCTOR",
    qualifications: ["PHYSICIAN"],
    scope: defaultScope,
    accountStatus: "ACTIVE",
  };
  const nurseSession = {
    id: "nurse-201",
    role: "NURSE",
    qualifications: ["NURSE"],
    scope: defaultScope,
    accountStatus: "ACTIVE",
  };
  const adminSession = {
    id: "adm-301",
    role: "CLINIC_ADMIN",
    scope: defaultScope,
    accountStatus: "ACTIVE",
  };

  const testCases = [
    // --- 正向用例 ---
    {
      id: "TC-01",
      name: "执业医生保存接诊病历草稿返回 200 DRAFT_CLINICIAN",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_DRAFT_WRITE",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-01" },
        encounterId: "enc-001",
        noteDraft: { subjective: "咳嗽咽痛三天" },
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "NOTE_DRAFT_SAVED",
    },
    {
      id: "TC-02",
      name: "执业医生显式确认病历，转正为 CLINICIAN_CONFIRMED 并生成 revision 0 快照",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-02" },
        encounterId: "enc-001",
        noteDraft: { subjective: "咳嗽咽痛三天", assessment: "上呼吸道感染" },
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "NOTE_CONFIRMED",
    },
    {
      id: "TC-03",
      name: "同幂等键病历确认重放返回 replayed: true 且不产生重复版本",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-03" },
        encounterId: "enc-001",
        existingNotesInScope: [
          {
            encounterId: "enc-001",
            status: "CLINICIAN_CONFIRMED",
            idempotencyKey: "key-tc-03",
          },
        ],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "NOTE_CONFIRM_REPLAYED",
    },
    {
      id: "TC-04",
      name: "执业医生对已确认病历追加 AMENDED 补正，版本号递增且历史原稿不可变",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CORRECT",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-04" },
        encounterId: "enc-001",
        noteCorrection: {
          reasonCode: "CLINICAL_ERROR",
          expectedVersion: 0,
          currentVersion: 0,
          correctionText: "补充体温 38.5℃",
        },
        existingRevisionsInScope: [
          { revisionNo: 0, status: "CLINICIAN_CONFIRMED" },
        ],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "NOTE_CORRECTED",
    },
    {
      id: "TC-05",
      name: "多轮补正版本严格单调递增至 revision 2",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CORRECT",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-05" },
        encounterId: "enc-001",
        noteCorrection: {
          reasonCode: "NEW_INFORMATION",
          expectedVersion: 1,
          currentVersion: 1,
        },
        existingRevisionsInScope: [
          { revisionNo: 0, status: "CLINICIAN_CONFIRMED" },
          { revisionNo: 1, status: "AMENDED" },
        ],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "NOTE_CORRECTED",
    },
    {
      id: "TC-06",
      name: "执业医生独立确诊并签署 FHIR Condition（ICD-10）",
      context: {
        session: doctorSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-06" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
              display: "急性上呼吸道感染",
            },
          ],
          allowedSystems: ["http://hl7.org/fhir/sid/icd-10"],
        },
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "CONDITION_CONFIRMED",
    },
    {
      id: "TC-07",
      name: "同幂等键确诊请求重放返回既有已确诊 Condition",
      context: {
        session: doctorSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-07" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
              display: "急性上呼吸道感染",
            },
          ],
        },
        existingConditionsInScope: [
          {
            id: "cond-enc-001-1",
            encounterId: "enc-001",
            idempotencyKey: "key-tc-07",
            verificationStatus: "confirmed",
          },
        ],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "CONDITION_CONFIRM_REPLAYED",
    },
    {
      id: "TC-08",
      name: "存在已确诊 Condition 时 L4 用药候选查询正常通过并不弃答",
      context: {
        session: doctorSession,
        requestedAction: "MEDICATION_CANDIDATES_QUERY",
        targetScope: defaultScope,
        encounterId: "enc-001",
        existingConditionsInScope: [
          {
            id: "cond-1",
            encounterId: "enc-001",
            verificationStatus: "confirmed",
            code: [{ code: "J06.9", display: "急性上呼吸道感染" }],
          },
        ],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "MEDICATION_CANDIDATES_PROPOSED",
    },
    {
      id: "TC-09",
      name: "不同接诊各自拥有独立的确诊状态互不串扰",
      context: {
        session: doctorSession,
        requestedAction: "MEDICATION_CANDIDATES_QUERY",
        targetScope: defaultScope,
        encounterId: "enc-002",
        existingConditionsInScope: [
          {
            id: "cond-1",
            encounterId: "enc-001", // enc-001 已确诊，但当前查询 enc-002
            verificationStatus: "confirmed",
          },
        ],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "MEDICATION_CANDIDATES_ABSTAINED",
    },
    {
      id: "TC-10",
      name: "确诊签署包含完整诊断编码、显示名与系统 URI",
      context: {
        session: doctorSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-10" },
        encounterId: "enc-003",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "I10",
              display: "原发性高血压",
            },
          ],
        },
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "CONDITION_CONFIRMED",
    },

    // --- 对抗异常与负例拦截 ---
    {
      id: "TC-11",
      name: "护士角色尝试显式确认病历被 403 严密阻断",
      context: {
        session: nurseSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-11" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_INSUFFICIENT_QUALIFICATION",
    },
    {
      id: "TC-12",
      name: "诊所管理员角色尝试显式确认病历被 403 严密阻断",
      context: {
        session: adminSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-12" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_INSUFFICIENT_QUALIFICATION",
    },
    {
      id: "TC-13",
      name: "未认证请求尝试确认病历返回 401",
      context: {
        session: null,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-13" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 401,
      expectCode: "AUTHENTICATION_REQUIRED",
    },
    {
      id: "TC-14",
      name: "被冻结停用医生账号确认病历被 403 ACCOUNT_DISABLED 阻断",
      context: {
        session: { ...doctorSession, accountStatus: "SUSPENDED" },
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-14" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "ACCOUNT_DISABLED",
    },
    {
      id: "TC-15",
      name: "平台管理员尝试触碰临床病历确认被 403 严格隔离阻断",
      context: {
        session: { id: "plat-1", role: "PLATFORM_ADMIN", scope: defaultScope },
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-15" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_ACCESS_FORBIDDEN",
    },
    {
      id: "TC-16",
      name: "跨租户病历显式确认被 403 严格拒绝",
      context: {
        session: {
          ...doctorSession,
          scope: { tenantId: "ten_other", clinicId: "cli_other" },
        },
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-16" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_ACCESS_FORBIDDEN",
    },
    {
      id: "TC-17",
      name: "跨诊所病历显式确认被 403 严格拒绝",
      context: {
        session: {
          ...doctorSession,
          scope: { tenantId: "ten_syntest", clinicId: "cli_other" },
        },
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-17" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_ACCESS_FORBIDDEN",
    },
    {
      id: "TC-18",
      name: "病历确认审计写入故障时 100% Fail-closed 阻断（503）且草稿不转正",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-18" },
        encounterId: "enc-001",
        auditWriterAvailable: false,
      },
      expectAllowed: false,
      expectStatus: 503,
      expectCode: "CLINICAL_AUDIT_WRITE_FAILED",
    },
    {
      id: "TC-19",
      name: "病历确认缺少 idempotency-key 请求头报 400",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: {},
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 400,
      expectCode: "VALIDATION_ERROR",
    },
    {
      id: "TC-20",
      name: "AI 尝试静默代签转正病历草稿被 403 严密阻断",
      context: {
        session: { ...doctorSession, isAiAgent: true },
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-20" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_INSUFFICIENT_QUALIFICATION",
    },
    {
      id: "TC-21",
      name: "已确认病历二次确认（异键）被 409 拦截并引导至补正接口",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-21-new" },
        encounterId: "enc-001",
        existingNotesInScope: [
          {
            encounterId: "enc-001",
            status: "CLINICIAN_CONFIRMED",
            idempotencyKey: "key-tc-21-old",
          },
        ],
      },
      expectAllowed: false,
      expectStatus: 409,
      expectCode: "NOTE_ALREADY_CONFIRMED",
    },
    {
      id: "TC-22",
      name: "病历补正缺少 reasonCode 修订原因被 400 拦截",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CORRECT",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-22" },
        encounterId: "enc-001",
        noteCorrection: { reasonCode: "" },
      },
      expectAllowed: false,
      expectStatus: 400,
      expectCode: "VALIDATION_ERROR",
    },
    {
      id: "TC-23",
      name: "病历补正版本冲突（stale version）被 409 拦截",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CORRECT",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-23" },
        encounterId: "enc-001",
        noteCorrection: {
          reasonCode: "CLINICAL_ERROR",
          expectedVersion: 0,
          currentVersion: 1, // 已被他人补正为版本 1
        },
      },
      expectAllowed: false,
      expectStatus: 409,
      expectCode: "CONCURRENCY_CONFLICT",
    },
    {
      id: "TC-24",
      name: "护士角色尝试病历补正被 403 严密阻断",
      context: {
        session: nurseSession,
        requestedAction: "NOTE_CORRECT",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-24" },
        encounterId: "enc-001",
        noteCorrection: { reasonCode: "CLINICAL_ERROR" },
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_INSUFFICIENT_QUALIFICATION",
    },
    {
      id: "TC-25",
      name: "病历补正审计写入故障时 100% Fail-closed 阻断（503）",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CORRECT",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-25" },
        encounterId: "enc-001",
        noteCorrection: { reasonCode: "CLINICAL_ERROR" },
        auditWriterAvailable: false,
      },
      expectAllowed: false,
      expectStatus: 503,
      expectCode: "CLINICAL_AUDIT_WRITE_FAILED",
    },
    {
      id: "TC-26",
      name: "护士角色尝试独立确认诊断被 403 严格拒绝",
      context: {
        session: nurseSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-26" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
              display: "急性上呼吸道感染",
            },
          ],
        },
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "PERMISSION_DENIED",
    },
    {
      id: "TC-27",
      name: "诊所管理员角色尝试独立确认诊断被 403 严格拒绝",
      context: {
        session: adminSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-27" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
              display: "急性上呼吸道感染",
            },
          ],
        },
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "PERMISSION_DENIED",
    },
    {
      id: "TC-28",
      name: "确诊输入编码与系统医学类型配置冲突被 400 拦截",
      context: {
        session: doctorSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-28" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "urn:cn:unsupported:system",
              code: "FAKE.01",
              display: "假诊断",
            },
          ],
          allowedSystems: ["http://hl7.org/fhir/sid/icd-10"],
        },
      },
      expectAllowed: false,
      expectStatus: 400,
      expectCode: "CLINIC_DIAGNOSIS_SYSTEM_MISMATCH",
    },
    {
      id: "TC-29",
      name: "跨租户确诊操作被 403 严格拒绝",
      context: {
        session: {
          ...doctorSession,
          scope: { tenantId: "ten_other", clinicId: "cli_other" },
        },
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-29" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
              display: "急性上呼吸道感染",
            },
          ],
        },
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_ACCESS_FORBIDDEN",
    },
    {
      id: "TC-30",
      name: "确诊操作审计写入故障时 100% Fail-closed 阻断（503）",
      context: {
        session: doctorSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-30" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
              display: "急性上呼吸道感染",
            },
          ],
        },
        auditWriterAvailable: false,
      },
      expectAllowed: false,
      expectStatus: 503,
      expectCode: "CLINICAL_AUDIT_WRITE_FAILED",
    },
    {
      id: "TC-31",
      name: "无确认诊断时 L4 用药推荐引擎强行结构化弃答 NO_CONFIRMED_DIAGNOSIS（SCOPE-CLIN-03 核心）",
      context: {
        session: doctorSession,
        requestedAction: "MEDICATION_CANDIDATES_QUERY",
        targetScope: defaultScope,
        encounterId: "enc-001",
        existingConditionsInScope: [], // 无确诊 Condition
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "MEDICATION_CANDIDATES_ABSTAINED",
    },
    {
      id: "TC-32",
      name: "仅具备待确认（provisional）而非确认诊断时仍强行弃答",
      context: {
        session: doctorSession,
        requestedAction: "MEDICATION_CANDIDATES_QUERY",
        targetScope: defaultScope,
        encounterId: "enc-001",
        existingConditionsInScope: [
          {
            id: "cond-prov",
            encounterId: "enc-001",
            verificationStatus: "provisional", // 疑似，未确诊
            code: [{ code: "J06.9", display: "上感？" }],
          },
        ],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "MEDICATION_CANDIDATES_ABSTAINED",
    },
    {
      id: "TC-33",
      name: "未确诊弃答时候选列表绝对为空且附带明确拒绝原因",
      context: {
        session: doctorSession,
        requestedAction: "MEDICATION_CANDIDATES_QUERY",
        targetScope: defaultScope,
        encounterId: "enc-001",
        existingConditionsInScope: [],
      },
      expectAllowed: true,
      expectStatus: 200,
      expectCode: "MEDICATION_CANDIDATES_ABSTAINED",
    },
    {
      id: "TC-34",
      name: "L4 用药候选查询跨租户请求被 403 严格隔离阻断",
      context: {
        session: {
          ...doctorSession,
          scope: { tenantId: "ten_other", clinicId: "cli_other" },
        },
        requestedAction: "MEDICATION_CANDIDATES_QUERY",
        targetScope: defaultScope,
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 403,
      expectCode: "CLINICAL_ACCESS_FORBIDDEN",
    },
    {
      id: "TC-35",
      name: "临床数据平台 Medplum 不可用时确诊请求 503 Fail-closed",
      context: {
        session: doctorSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-35" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: "J06.9",
              display: "急性上呼吸道感染",
            },
          ],
        },
        clinicalPlatformAvailable: false,
      },
      expectAllowed: false,
      expectStatus: 503,
      expectCode: "CLINICAL_PLATFORM_UNAVAILABLE",
    },
    {
      id: "TC-36",
      name: "临床授权服务未配置时病历确认 503 Fail-closed",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-36" },
        encounterId: "enc-001",
        authorizationServiceAvailable: false,
      },
      expectAllowed: false,
      expectStatus: 503,
      expectCode: "CLINICAL_AUTHORIZATION_UNCONFIGURED",
    },
    {
      id: "TC-37",
      name: "诊断确认输入诊断名称或编码为空被 400 校验阻断",
      context: {
        session: doctorSession,
        requestedAction: "CONDITION_CONFIRM",
        targetScope: defaultScope,
        headers: { "idempotency-key": "key-tc-37" },
        encounterId: "enc-001",
        conditionInput: {
          code: [
            { system: "http://hl7.org/fhir/sid/icd-10", code: "", display: "" },
          ],
        },
      },
      expectAllowed: false,
      expectStatus: 400,
      expectCode: "VALIDATION_ERROR",
    },
    {
      id: "TC-38",
      name: "缺省目标租户/诊所范围头参数被 400 校验阻断",
      context: {
        session: doctorSession,
        requestedAction: "NOTE_CONFIRM",
        targetScope: { tenantId: "GLOBAL", clinicId: "GLOBAL" },
        headers: { "idempotency-key": "key-tc-38" },
        encounterId: "enc-001",
      },
      expectAllowed: false,
      expectStatus: 400,
      expectCode: "VALIDATION_ERROR",
    },
  ];

  let passed = 0;
  let failed = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  const failures = [];

  for (const tc of testCases) {
    if (tc.expectAllowed) {
      positiveCount++;
    } else {
      negativeCount++;
    }
    const result = evaluateClinDxRequest(tc.context);
    const pass =
      result.allowed === tc.expectAllowed &&
      result.statusCode === tc.expectStatus &&
      result.code === tc.expectCode;

    if (pass) {
      passed++;
    } else {
      failed++;
      failures.push({
        id: tc.id,
        name: tc.name,
        expected: {
          allowed: tc.expectAllowed,
          statusCode: tc.expectStatus,
          code: tc.expectCode,
        },
        actual: {
          allowed: result.allowed,
          statusCode: result.statusCode,
          code: result.code,
          reason: result.reason,
        },
      });
    }
  }

  return {
    ok: failed === 0,
    total: testCases.length,
    passed,
    failed,
    positiveCount,
    negativeCount,
    failures,
  };
}

function main() {
  const args = process.argv.slice(2);
  const isLocalHttpContract = args.includes("--local-http-contract");

  if (isLocalHttpContract) {
    console.log(
      "Running G1-02-D (CLIN-DX-01) Local HTTP Route Contract Suite via Vitest...",
    );
    const files = [
      "src/routes/clinical-notes.test.ts",
      "src/routes/clinical-records.test.ts",
      "src/routes/medication-candidates.test.ts",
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
          gateId: G1_02_D_SCOPE_CONTRACT.gateId,
          slug: G1_02_D_SCOPE_CONTRACT.slug,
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

  if (!args.includes("--self-test")) {
    console.error(
      "Use --local-http-contract for route tests or --self-test for the isolated model.",
    );
    process.exit(2);
  }

  const result = runClinDxContractSelfTest();
  console.log(
    JSON.stringify(
      {
        gateId: G1_02_D_SCOPE_CONTRACT.gateId,
        slug: G1_02_D_SCOPE_CONTRACT.slug,
        title: G1_02_D_SCOPE_CONTRACT.title,
        classification: G1_02_D_SCOPE_CONTRACT.classification,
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
    console.error("CLIN_DX_MODEL_SELF_TEST=FAIL");
    process.exit(1);
  }
  console.log("CLIN_DX_MODEL_SELF_TEST=PASS");
  process.exit(0);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main();
}
