import { createHmac } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  assembleDispenseLabelOrThrow,
  DispenseLabelDeniedError,
  dispenseLabelCopy,
  renderDispenseLabelHtml,
} from "../domain/dispense-label.js";
import { dispenseLeafletCopy } from "../domain/dispense-leaflet.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { DispenseVerificationRepository } from "../ports/dispense-verification-repository.js";
import type { ErpNextInventoryReader } from "../ports/erpnext-inventory-reader.js";
import type { LicensedDrugLeafletProvider } from "../ports/licensed-drug-leaflet-provider.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { StockPostingRepository } from "../ports/stock-posting.js";

export interface DispenseLabelRouteOptions {
  clinicalGateway?: ClinicalGateway;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  dispenseVerificationRepository?: DispenseVerificationRepository;
  stockPostingRepository?: StockPostingRepository;
  erpNextInventoryReader?: ErpNextInventoryReader;
  licensedDrugLeafletProvider?: LicensedDrugLeafletProvider;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  clinicalRecordAuditRepository?: ClinicalRecordAuditRepository;
  clinicalAuditOperationKey?: string;
  clinicProfileReadPort?: ClinicProfileReadPort;
  now?: () => Date;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requestContext(request: FastifyRequest) {
  return requestContextSchema.parse({
    tenantId: firstHeader(request.headers["x-tenant-id"]),
    clinicId: firstHeader(request.headers["x-clinic-id"]),
  });
}

function encounterId(request: FastifyRequest): string {
  const value = (request.params as { encounterId?: string }).encounterId;
  if (!value) {
    throw new AppError(400, "VALIDATION_ERROR", "缺少就诊标识。", false);
  }
  return value;
}

function idempotencyKey(request: FastifyRequest): string {
  return idempotencyKeySchema.parse(
    firstHeader(request.headers["idempotency-key"]),
  );
}

function requireConfigured<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (!value) throw new AppError(503, code, message, false);
  return value;
}

function actorRoleOf(
  principal: AuthenticatedPrincipal,
  context: ResourceScope,
): "DOCTOR" | "NURSE" | "CLINIC_ADMIN" | "PLATFORM_ADMIN" | "UNKNOWN" {
  const assignment = principal.roleAssignments.find(
    (item) =>
      item.active &&
      item.tenantId === context.tenantId &&
      item.clinicId === context.clinicId,
  );
  return assignment?.role ?? "UNKNOWN";
}

function requireAllowed(
  authorizationService: AuthorizationService,
  principal: AuthenticatedPrincipal,
  action: AuthorizationAction,
  resourceScope: ResourceScope,
): void {
  if (
    authorizationService.authorize({
      principal,
      action,
      resourceScope,
    }).outcome === "DENY"
  ) {
    const role = actorRoleOf(principal, resourceScope);
    if (action === authorizationActionIds.DISPENSE_LEAFLET_READ) {
      throw new AppError(
        403,
        "DISPENSE_LEAFLET_FORBIDDEN",
        role === "CLINIC_ADMIN"
          ? dispenseLeafletCopy.adminCannotView
          : dispenseLeafletCopy.aiCannotView,
        false,
      );
    }
    throw new AppError(
      403,
      "DISPENSE_LABEL_FORBIDDEN",
      role === "CLINIC_ADMIN"
        ? dispenseLabelCopy.adminCannotPrint
        : dispenseLabelCopy.aiCannotPrint,
      false,
    );
  }
}

function clinicDate(now: Date, timeZone: string): string | undefined {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
        .formatToParts(now)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value]),
    );
    if (!parts.year || !parts.month || !parts.day) return undefined;
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch {
    return undefined;
  }
}

function auditActor(principal: AuthenticatedPrincipal, context: ResourceScope) {
  return {
    actorId: principal.id,
    actorRole: actorRoleOf(principal, context),
  };
}

function auditOperationId(
  operationKey: string,
  parts: {
    action: string;
    context: ResourceScope;
    patientId: string;
    uniquePart: string;
  },
): string {
  return createHmac("sha256", operationKey)
    .update(
      [
        parts.action,
        parts.context.tenantId,
        parts.context.clinicId,
        parts.patientId,
        parts.uniquePart,
      ].join(":"),
    )
    .digest("hex");
}

async function appendAuditOrThrow(
  audit: ClinicalRecordAuditRepository,
  input: ClinicalRecordAuditInput,
  failedMessage: string,
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(503, "DISPENSE_AUDIT_FAILED", failedMessage, true);
  }
}

function requireClinicalAudit(options: DispenseLabelRouteOptions) {
  return {
    audit: requireConfigured(
      options.clinicalRecordAuditRepository,
      "DISPENSE_AUDIT_UNCONFIGURED",
      "发药标签审计尚未配置。",
    ),
    operationKey: requireConfigured(
      options.clinicalAuditOperationKey,
      "DISPENSE_AUDIT_UNCONFIGURED",
      "发药标签审计密钥尚未配置。",
    ),
  };
}

export function registerDispenseLabelRoutes(
  app: FastifyInstance,
  options: DispenseLabelRouteOptions,
): void {
  async function loadLabelDocument(request: FastifyRequest) {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const resolver = requireConfigured(
      options.principalResolver,
      "IDENTITY_UNCONFIGURED",
      "身份解析尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "AUTHORIZATION_UNCONFIGURED",
      "授权服务尚未配置。",
    );
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床平台尚未配置。",
    );
    const repository = requireConfigured(
      options.prescriptionDraftRepository,
      "PRESCRIPTION_DRAFT_UNCONFIGURED",
      "处方草稿仓储尚未配置。",
    );
    const dispenseRepository = requireConfigured(
      options.dispenseVerificationRepository,
      "DISPENSE_WORKFLOW_UNCONFIGURED",
      "发药核验尚未配置。",
    );
    const stockRepository = requireConfigured(
      options.stockPostingRepository,
      "STOCK_POSTING_UNCONFIGURED",
      "库存过账尚未配置，不能打印发药标签。",
    );
    const reader = requireConfigured(
      options.erpNextInventoryReader,
      "ERPNEXT_INVENTORY_UNCONFIGURED",
      "ERP 批次读取尚未配置，不能打印发药标签。",
    );
    const clinicProfileReadPort = requireConfigured(
      options.clinicProfileReadPort,
      "DISPENSE_LABEL_CLINIC_IDENTITY_UNCONFIGURED",
      "诊所打印身份尚未配置，不能打印发药标签。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.DISPENSE_LABEL_PRINT,
      context,
    );
    const { audit, operationKey } = requireClinicalAudit(options);
    const actor = auditActor(principal, context);
    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const workspace = await gateway.getDoctorWorkspace(context, encounter.id);
    const clinicProfile = await clinicProfileReadPort.read(context);
    const draft = await repository.findDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    if (!draft) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    const verification = await dispenseRepository.findByEncounter({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    const postings = await stockRepository.listByEncounter({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    const timezone = clinicProfile.profile?.timezone ?? "UTC";
    const asOfDate = clinicDate(options.now?.() ?? new Date(), timezone);
    if (!asOfDate) {
      throw new AppError(
        503,
        "CLINIC_TIMEZONE_UNAVAILABLE",
        "诊所时区不可用，不能打印发药标签。",
        true,
      );
    }
    const uniqueCodes = [
      ...new Set((verification?.lines ?? []).map((item) => item.erpItemCode)),
    ];
    const snapshots = await Promise.all(
      uniqueCodes.map((erpItemCode) =>
        reader.readBatchInventory({
          scope: context,
          erpItemCode,
          correlationId: request.id,
        }),
      ),
    );
    try {
      const document = assembleDispenseLabelOrThrow({
        draft,
        ...(verification ? { verification } : {}),
        postings,
        snapshots,
        clinic: {
          displayName: clinicProfile.profile?.displayName ?? "",
          ...(clinicProfile.profile?.phone
            ? { phone: clinicProfile.profile.phone }
            : {}),
          ...(clinicProfile.profile?.timezone
            ? { timezone: clinicProfile.profile.timezone }
            : {}),
        },
        patient: workspace.patient,
        asOfDate,
      });
      return {
        context,
        actor,
        audit,
        operationKey,
        encounter,
        document,
        html: renderDispenseLabelHtml(document),
      };
    } catch (error) {
      if (error instanceof DispenseLabelDeniedError) {
        throw new AppError(409, error.code, error.message, false);
      }
      throw error;
    }
  }

  app.get("/v1/encounters/:encounterId/dispense-labels", async (request) => {
    const loaded = await loadLabelDocument(request);
    await appendAuditOrThrow(
      loaded.audit,
      {
        ...loaded.context,
        ...loaded.actor,
        correlationId: request.id,
        action: "DISPENSE_LABEL_PREVIEW",
        outcome: "SUCCEEDED",
        patientId: loaded.encounter.patientId,
        encounterId: loaded.encounter.id,
        resourceType: "MedicationDispense",
        ...(loaded.document.medicationDispenseIds[0]
          ? { resourceId: loaded.document.medicationDispenseIds[0] }
          : {}),
      },
      "发药标签审计写入失败，未返回打印件。",
    );
    return {
      data: {
        document: loaded.document,
        html: loaded.html,
        uiCopy: dispenseLabelCopy,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/encounters/:encounterId/dispense-labels", async (request) => {
    const loaded = await loadLabelDocument(request);
    const key = idempotencyKey(request);
    const operationId = auditOperationId(loaded.operationKey, {
      action: "DISPENSE_LABEL_PRINT",
      context: loaded.context,
      patientId: loaded.encounter.patientId,
      uniquePart: key,
    });
    await appendAuditOrThrow(
      loaded.audit,
      {
        ...loaded.context,
        ...loaded.actor,
        correlationId: request.id,
        action: "DISPENSE_LABEL_PRINT",
        outcome: "ATTEMPTED",
        patientId: loaded.encounter.patientId,
        encounterId: loaded.encounter.id,
        resourceType: "MedicationDispense",
        idempotencyKey: key,
        operationId,
      },
      "发药标签审计写入失败，未返回打印件。",
    );
    try {
      await appendAuditOrThrow(
        loaded.audit,
        {
          ...loaded.context,
          ...loaded.actor,
          correlationId: request.id,
          action: "DISPENSE_LABEL_PRINT",
          outcome: "SUCCEEDED",
          patientId: loaded.encounter.patientId,
          encounterId: loaded.encounter.id,
          resourceType: "MedicationDispense",
          ...(loaded.document.medicationDispenseIds[0]
            ? { resourceId: loaded.document.medicationDispenseIds[0] }
            : {}),
          idempotencyKey: key,
          operationId,
        },
        "发药标签审计写入失败，未返回打印件。",
      );
      return {
        data: {
          document: loaded.document,
          html: loaded.html,
          uiCopy: dispenseLabelCopy,
        },
        correlationId: request.id,
      };
    } catch (error) {
      if (error instanceof AppError && error.code === "DISPENSE_AUDIT_FAILED") {
        throw error;
      }
      throw error;
    }
  });

  app.get("/v1/encounters/:encounterId/dispense-leaflets", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const resolver = requireConfigured(
      options.principalResolver,
      "IDENTITY_UNCONFIGURED",
      "身份解析尚未配置。",
    );
    const authorizationService = requireConfigured(
      options.authorizationService,
      "AUTHORIZATION_UNCONFIGURED",
      "授权服务尚未配置。",
    );
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床平台尚未配置。",
    );
    const repository = requireConfigured(
      options.prescriptionDraftRepository,
      "PRESCRIPTION_DRAFT_UNCONFIGURED",
      "处方草稿仓储尚未配置。",
    );
    const leafletProvider = requireConfigured(
      options.licensedDrugLeafletProvider,
      "LEAFLET_PROVIDER_UNCONFIGURED",
      "合规说明书来源尚未配置。系统不会编造说明书内容。",
    );
    const principal = await resolver.resolve(request);
    requireAllowed(
      authorizationService,
      principal,
      authorizationActionIds.DISPENSE_LEAFLET_READ,
      context,
    );
    const { audit } = requireClinicalAudit(options);
    const actor = auditActor(principal, context);
    const encounter = await gateway.getEncounter(context, currentEncounterId);
    const draft = await repository.findDraft({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    if (!draft) {
      throw new AppError(
        404,
        "PRESCRIPTION_DRAFT_NOT_FOUND",
        "未找到当前接诊的处方草稿。",
        false,
      );
    }
    if (draft.status === "DRAFT_AI_GENERATED") {
      throw new AppError(
        409,
        "AI_DRAFT_NOT_SIGNED",
        dispenseLeafletCopy.aiDraftCannotView,
        false,
      );
    }
    if (draft.status !== "SIGNED") {
      throw new AppError(
        409,
        "NOT_SIGNED",
        dispenseLeafletCopy.unsignedCannotView,
        false,
      );
    }
    const leaflets = await Promise.all(
      draft.lines.map((line) =>
        leafletProvider.readLeaflet({
          tenantId: context.tenantId,
          clinicId: context.clinicId,
          drugCode: line.drugCode,
        }),
      ),
    );
    await appendAuditOrThrow(
      audit,
      {
        ...context,
        ...actor,
        correlationId: request.id,
        action: "DISPENSE_LEAFLET_VIEW",
        outcome: "SUCCEEDED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationRequest",
        ...(draft.medicationRequestIds?.[0]
          ? { resourceId: draft.medicationRequestIds[0] }
          : {}),
      },
      "说明书查阅审计写入失败，未返回说明书。",
    );
    return {
      data: {
        leaflets,
        isPatientRecord: false,
        uiCopy: dispenseLeafletCopy,
      },
      correlationId: request.id,
    };
  });
}
