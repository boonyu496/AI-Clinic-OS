import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  barcodeMatchesLine,
  buildDispenseFefoPreview,
  dispensePayloadHash,
  dispenseUiCopy,
  dispenseVerificationInputSchema,
  dispenseVerificationKindForRole,
  evaluateDispenseReadiness,
  evaluateDispenseVerification,
  fefoAllocationIdentityFromPreview,
  requestedDispensePreviewFromSignedLine,
} from "../domain/dispensing.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { ClinicalDrugErpMappingRepository } from "../ports/clinical-drug-erp-mapping-repository.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import {
  DispenseAuditWriteError,
  DispenseVerificationOutcomeUnknownError,
  type DispenseVerificationRepository,
} from "../ports/dispense-verification-repository.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
} from "../ports/erpnext-inventory-reader.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import {
  bindDispenseLineToMappedErpItem,
  resolveClinicalDrugErpMapping,
  type DispenseMappedLine,
} from "../domain/clinical-drug-erp-mapping.js";
import { checkMappedUnitSnapshot } from "../domain/clinical-drug-unit-basis.js";
import type { PrescriptionDraft } from "../domain/prescription.js";
import type { TodayTaskProjectionRepository } from "../ports/today-task-board-provider.js";
import { tryProjectDispensePending } from "../application/today-task-projection.js";

export interface DispenseRouteOptions {
  clinicalGateway?: ClinicalGateway;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  dispenseVerificationRepository?: DispenseVerificationRepository;
  erpNextInventoryReader?: ErpNextInventoryReader;
  principalResolver?: PrincipalResolver;
  authorizationService?: AuthorizationService;
  clinicalRecordAuditRepository?: ClinicalRecordAuditRepository;
  clinicalAuditOperationKey?: string;
  clinicProfileReadPort?: ClinicProfileReadPort;
  clinicalDrugErpMappingRepository?: ClinicalDrugErpMappingRepository;
  todayTaskProjectionRepository?: TodayTaskProjectionRepository;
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

function requireDispenseRole(
  role: ReturnType<typeof actorRoleOf>,
): asserts role is "DOCTOR" | "NURSE" {
  if (role === "DOCTOR" || role === "NURSE") return;
  if (role === "CLINIC_ADMIN") {
    throw new AppError(
      403,
      "DISPENSE_ACCESS_FORBIDDEN",
      dispenseUiCopy.adminCannotDispense,
      false,
    );
  }
  throw new AppError(
    403,
    "DISPENSE_ACCESS_FORBIDDEN",
    dispenseUiCopy.aiCannotDispense,
    false,
  );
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
    if (role === "CLINIC_ADMIN") {
      throw new AppError(
        403,
        "DISPENSE_ACCESS_FORBIDDEN",
        dispenseUiCopy.adminCannotDispense,
        false,
      );
    }
    throw new AppError(
      403,
      "DISPENSE_ACCESS_FORBIDDEN",
      role === "UNKNOWN"
        ? dispenseUiCopy.aiCannotDispense
        : "无权执行当前发药核验。",
      false,
    );
  }
}

function requireClinicalAudit(options: DispenseRouteOptions): {
  audit: ClinicalRecordAuditRepository;
  operationKey: string;
} {
  return {
    audit: requireConfigured(
      options.clinicalRecordAuditRepository,
      "DISPENSE_AUDIT_UNCONFIGURED",
      "发药核验审计尚未配置，系统不会完成发药核验。",
    ),
    operationKey: requireConfigured(
      options.clinicalAuditOperationKey,
      "DISPENSE_AUDIT_UNCONFIGURED",
      "发药核验审计密钥尚未配置，系统不会完成发药核验。",
    ),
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

interface BarcodeScanBinding {
  context: ResourceScope;
  actorId: string;
  encounterId: string;
  prescriptionId: string;
  prescriptionVersion: number;
  lineId: string;
  barcode: string;
}

export function createDispenseBarcodeScanProof(
  secret: string,
  binding: BarcodeScanBinding,
  issuedAt: number,
): string {
  const signature = createHmac("sha256", secret)
    .update(
      JSON.stringify([
        binding.context.tenantId,
        binding.context.clinicId,
        binding.actorId,
        binding.encounterId,
        binding.prescriptionId,
        binding.prescriptionVersion,
        binding.lineId,
        binding.barcode,
        issuedAt,
      ]),
    )
    .digest("hex");
  return `${issuedAt}.${signature}`;
}

function validDispenseBarcodeScanProof(
  secret: string,
  binding: BarcodeScanBinding,
  proof: string,
  now: number,
): boolean {
  const [issuedAtText, signature, extra] = proof.split(".");
  if (
    extra !== undefined ||
    !issuedAtText ||
    !signature ||
    !/^\d{13}$/.test(issuedAtText) ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    return false;
  const issuedAt = Number(issuedAtText);
  if (issuedAt > now || now - issuedAt > 5 * 60_000) return false;
  const expected = createDispenseBarcodeScanProof(
    secret,
    binding,
    issuedAt,
  ).split(".")[1]!;
  return timingSafeEqual(
    Buffer.from(signature, "hex"),
    Buffer.from(expected, "hex"),
  );
}

async function appendAuditOrThrow(
  audit: ClinicalRecordAuditRepository,
  input: ClinicalRecordAuditInput,
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(
      503,
      "DISPENSE_AUDIT_FAILED",
      "发药核验审计写入失败，核验未完成。",
      true,
    );
  }
}

function mapInventoryReadError(error: unknown): never {
  if (
    error instanceof Error &&
    error.message === "INVALID_OR_STALE_ERP_INVENTORY_SNAPSHOT"
  ) {
    throw new AppError(
      409,
      "FEFO_SNAPSHOT_STALE",
      dispenseUiCopy.snapshotStale,
      false,
    );
  }
  if (error instanceof ErpNextInventoryReadError) {
    if (error.code === "ERPNEXT_INVENTORY_INVALID_RESPONSE") {
      throw new AppError(
        502,
        error.code,
        "ERP 库存响应无效，无法完成发药核验。",
        false,
      );
    }
    throw new AppError(
      503,
      error.code,
      "ERP 库存服务暂不可用。",
      error.retryable,
    );
  }
  throw new AppError(
    502,
    "ERPNEXT_INVENTORY_INVALID_RESPONSE",
    "ERP 库存响应无效，无法完成发药核验。",
    false,
  );
}

function optionalResourceId(
  ids: readonly string[] | undefined,
): { resourceId: string } | Record<string, never> {
  const resourceId = ids?.[0];
  return resourceId ? { resourceId } : {};
}

function throwGate(
  gate: ReturnType<typeof evaluateDispenseVerification>,
): asserts gate is Extract<
  ReturnType<typeof evaluateDispenseVerification>,
  { allowed: true }
> {
  if (gate.allowed) return;
  throw new AppError(409, gate.code, gate.message, false);
}

async function resolveAsOfDate(
  options: DispenseRouteOptions,
  scope: ResourceScope,
): Promise<{ evaluatedAt: string; asOfDate: string }> {
  const clinicProfileReadPort = requireConfigured(
    options.clinicProfileReadPort,
    "INVENTORY_CLINIC_TIMEZONE_UNCONFIGURED",
    "诊所时区尚未配置，不能判定批次效期。",
  );
  const evaluatedAtDate = options.now?.() ?? new Date();
  const profile = await clinicProfileReadPort.read(scope);
  const timeZone = profile.profile?.timezone;
  const asOfDate = timeZone ? clinicDate(evaluatedAtDate, timeZone) : undefined;
  if (!asOfDate) {
    throw new AppError(
      503,
      "INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED",
      "诊所时区未建立，不能判定批次效期。",
      false,
    );
  }
  return { evaluatedAt: evaluatedAtDate.toISOString(), asOfDate };
}

async function fefoForLine(
  reader: ErpNextInventoryReader,
  scope: ResourceScope,
  correlationId: string,
  line: DispenseMappedLine,
  clock: { evaluatedAt: string; asOfDate: string },
) {
  try {
    const snapshot = await reader.readBatchInventory({
      scope,
      erpItemCode: line.erpItemCode,
      correlationId,
    });
    const basis = checkMappedUnitSnapshot({
      scope,
      erpItemCode: line.erpItemCode,
      baseStockUnit: line.mappingBaseStockUnit,
      unitConversionVersion: line.mappingUnitConversionVersion,
      snapshot,
      evaluatedAt: clock.evaluatedAt,
    });
    if (!basis.allowed)
      throw new AppError(
        409,
        basis.code,
        "ERP单位依据已变化，请由管理员重新核实映射。",
        false,
      );
    return buildDispenseFefoPreview({
      snapshot,
      requestedQuantity: line.requestedQuantity,
      requestedUnit: line.requestedUnit,
      evaluatedAt: clock.evaluatedAt,
      asOfDate: clock.asOfDate,
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    return mapInventoryReadError(error);
  }
}

async function encounterFefoPreview(input: {
  options: DispenseRouteOptions;
  context: ResourceScope;
  correlationId: string;
  draft?: PrescriptionDraft;
}): Promise<{
  outcome: "READY" | "NOT_READY" | "UNAVAILABLE";
  lines: Array<{
    lineId: string;
    mappingOutcome: string;
    requestedQuantity: string;
    requestedUnit: string;
    preview: ReturnType<typeof buildDispenseFefoPreview> | null;
    recommendedIdentity: ReturnType<
      typeof fefoAllocationIdentityFromPreview
    > | null;
    block: { code: string; message: string } | null;
  }>;
}> {
  if (input.draft?.status !== "SIGNED") {
    return { outcome: "NOT_READY", lines: [] };
  }
  const mappingRepository = input.options.clinicalDrugErpMappingRepository;
  const reader = input.options.erpNextInventoryReader;
  if (!mappingRepository || !reader || !input.options.clinicProfileReadPort) {
    return { outcome: "UNAVAILABLE", lines: [] };
  }
  let clock: { evaluatedAt: string; asOfDate: string };
  try {
    clock = await resolveAsOfDate(input.options, input.context);
  } catch (error) {
    const code =
      error instanceof AppError
        ? error.code
        : "INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED";
    const message =
      error instanceof AppError
        ? error.message
        : "诊所时区未建立，不能判定批次效期。";
    return {
      outcome: "UNAVAILABLE",
      lines: input.draft.lines.map((line) => ({
        lineId: line.lineId,
        mappingOutcome: "UNAVAILABLE",
        requestedQuantity: line.totalQuantity,
        requestedUnit:
          requestedDispensePreviewFromSignedLine(line).requestedUnit,
        preview: null,
        recommendedIdentity: null,
        block: { code, message },
      })),
    };
  }
  const lines = [];
  for (const signedLine of input.draft.lines) {
    const requested = requestedDispensePreviewFromSignedLine(signedLine);
    const rows = signedLine.catalogItemId
      ? await mappingRepository.listForCatalogItem(
          input.context,
          signedLine.catalogItemId,
        )
      : [];
    const resolution = resolveClinicalDrugErpMapping({
      catalogItemId: signedLine.catalogItemId ?? "",
      rows,
    });
    if (resolution.outcome !== "UNIQUE") {
      const mappingCode =
        resolution.outcome === "AMBIGUOUS"
          ? "DRUG_ERP_MAPPING_AMBIGUOUS"
          : resolution.outcome === "INACTIVE"
            ? "DRUG_ERP_MAPPING_INACTIVE"
            : "DRUG_ERP_MAPPING_NOT_ESTABLISHED";
      lines.push({
        lineId: signedLine.lineId,
        mappingOutcome: resolution.outcome,
        requestedQuantity: requested.requestedQuantity,
        requestedUnit: requested.requestedUnit,
        preview: null,
        recommendedIdentity: null,
        block: { code: mappingCode, message: resolution.message },
      });
      continue;
    }
    try {
      const snapshot = await reader.readBatchInventory({
        scope: input.context,
        erpItemCode: resolution.mapping.erpItemCode,
        correlationId: input.correlationId,
      });
      const basis = checkMappedUnitSnapshot({
        scope: input.context,
        erpItemCode: resolution.mapping.erpItemCode,
        baseStockUnit: resolution.mapping.baseStockUnit,
        unitConversionVersion: resolution.mapping.unitConversionVersion,
        snapshot,
        evaluatedAt: clock.evaluatedAt,
      });
      if (!basis.allowed)
        throw new AppError(
          409,
          basis.code,
          "ERP单位依据已变化，请由管理员重新核实映射。",
          false,
        );
      const preview = buildDispenseFefoPreview({
        snapshot,
        requestedQuantity: requested.requestedQuantity,
        requestedUnit: requested.requestedUnit,
        evaluatedAt: clock.evaluatedAt,
        asOfDate: clock.asOfDate,
      });
      const recommendedIdentity = fefoAllocationIdentityFromPreview(preview);
      let block: { code: string; message: string } | null = null;
      if (preview.conversion.outcome !== "CONVERTED") {
        block = {
          code: "UNIT_CONVERSION_NOT_ESTABLISHED",
          message: dispenseUiCopy.unitConversionNotEstablished,
        };
      } else if (preview.allocationStatus === "INSUFFICIENT_ELIGIBLE_STOCK") {
        block = {
          code: "INSUFFICIENT_ELIGIBLE_STOCK",
          message: dispenseUiCopy.insufficientStock,
        };
      } else if (preview.allocations.length !== 1) {
        block = {
          code: "MULTI_BATCH_ALLOCATION_NOT_IN_SCOPE",
          message: dispenseUiCopy.multiBatchNotInScope,
        };
      }
      lines.push({
        lineId: signedLine.lineId,
        mappingOutcome: "UNIQUE",
        requestedQuantity: requested.requestedQuantity,
        requestedUnit: requested.requestedUnit,
        preview,
        recommendedIdentity: recommendedIdentity ?? null,
        block,
      });
    } catch (error) {
      const code =
        error instanceof AppError
          ? error.code
          : error instanceof Error &&
              error.message === "INVALID_OR_STALE_ERP_INVENTORY_SNAPSHOT"
            ? "FEFO_SNAPSHOT_STALE"
            : "ERPNEXT_INVENTORY_UNAVAILABLE";
      const message =
        error instanceof AppError
          ? error.message
          : code === "FEFO_SNAPSHOT_STALE"
            ? dispenseUiCopy.snapshotStale
            : "ERP 库存服务暂不可用。";
      lines.push({
        lineId: signedLine.lineId,
        mappingOutcome: "UNIQUE",
        requestedQuantity: requested.requestedQuantity,
        requestedUnit: requested.requestedUnit,
        preview: null,
        recommendedIdentity: null,
        block: { code, message },
      });
    }
  }
  return {
    outcome: lines.some((line) => line.block !== null) ? "NOT_READY" : "READY",
    lines,
  };
}

export function registerDispenseRoutes(
  app: FastifyInstance,
  options: DispenseRouteOptions,
): void {
  app.get(
    "/v1/encounters/:encounterId/dispense-verification",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。",
      );
      const prescriptionRepository = requireConfigured(
        options.prescriptionDraftRepository,
        "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
        "处方草稿工作流尚未配置。",
      );
      const dispenseRepository = requireConfigured(
        options.dispenseVerificationRepository,
        "DISPENSE_WORKFLOW_UNCONFIGURED",
        "发药核验工作流尚未配置。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "DISPENSE_IDENTITY_UNCONFIGURED",
        "发药身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "DISPENSE_AUTHORIZATION_UNCONFIGURED",
        "发药授权服务尚未配置。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.DISPENSE_VERIFY,
        context,
      );
      const reconciliationKey =
        request.headers["idempotency-key"] === undefined
          ? undefined
          : idempotencyKey(request);
      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const draft = await prescriptionRepository.findDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      const existing = await dispenseRepository.findByEncounter({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      const keyed = reconciliationKey
        ? await dispenseRepository.findByIdempotencyKey({
            context,
            idempotencyKey: reconciliationKey,
          })
        : undefined;
      if (
        keyed &&
        reconciliationKey &&
        (keyed.encounterId !== encounter.id ||
          keyed.patientId !== encounter.patientId ||
          keyed.actorId !== principal.id)
      ) {
        await appendAuditOrThrow(requireClinicalAudit(options).audit, {
          ...context,
          actorId: principal.id,
          actorRole: actorRoleOf(principal, context),
          correlationId: request.id,
          action: "DISPENSE_VERIFICATION_READ",
          outcome: "FAILED",
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "MedicationRequest",
          idempotencyKey: reconciliationKey,
          failureCode: "IDEMPOTENCY_KEY_REUSE",
        });
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSE",
          "原操作键不属于当前操作者与接诊，不能据此确认发药核验。",
          false,
        );
      }
      const visibleVerification = reconciliationKey ? keyed : existing;
      const gate = evaluateDispenseReadiness({
        ...(draft ? { draft } : {}),
        ...(existing ? { existingVerification: existing } : {}),
      });
      const fefoPreview = reconciliationKey
        ? undefined
        : await encounterFefoPreview({
            options,
            context,
            correlationId: request.id,
            ...(draft ? { draft } : {}),
          });
      await appendAuditOrThrow(requireClinicalAudit(options).audit, {
        ...context,
        actorId: principal.id,
        actorRole: actorRoleOf(principal, context),
        correlationId: request.id,
        action: "DISPENSE_VERIFICATION_READ",
        outcome: "SUCCEEDED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationRequest",
        ...(visibleVerification
          ? { resourceId: visibleVerification.id }
          : optionalResourceId(draft?.medicationRequestIds)),
        ...(reconciliationKey ? { idempotencyKey: reconciliationKey } : {}),
      });
      return {
        data: {
          verification: visibleVerification ?? null,
          ...(reconciliationKey
            ? {
                operationReconciliationStatus: keyed
                  ? ("CONFIRMED" as const)
                  : ("UNRESOLVED" as const),
              }
            : {}),
          gate,
          uiCopy: dispenseUiCopy,
          stockPostingStatus:
            visibleVerification?.stockPostingStatus ?? "NOT_POSTED",
          stockMutated: visibleVerification?.stockMutated ?? false,
          fefoPreview,
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/dispense-barcode-scan",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。",
      );
      const prescriptionRepository = requireConfigured(
        options.prescriptionDraftRepository,
        "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
        "处方草稿工作流尚未配置。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "DISPENSE_IDENTITY_UNCONFIGURED",
        "发药身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "DISPENSE_AUTHORIZATION_UNCONFIGURED",
        "发药授权服务尚未配置。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.DISPENSE_VERIFY,
        context,
      );
      const role = actorRoleOf(principal, context);
      requireDispenseRole(role);
      const mappingRepository = requireConfigured(
        options.clinicalDrugErpMappingRepository,
        "DRUG_ERP_MAPPING_UNCONFIGURED",
        "临床药品与 ERP 商品映射尚未配置，不能做扫码复核。",
      );
      const body = z
        .object({
          rawBarcode: z.string().trim().min(1).max(128),
          lineId: z.string().trim().min(1).max(64).optional(),
        })
        .strict()
        .parse(request.body ?? {});

      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const draft = await prescriptionRepository.findDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      if (!draft || draft.status !== "SIGNED") {
        throw new AppError(
          409,
          "NOT_SIGNED",
          "处方未签署，不能进行发药条形码核对。",
          false,
        );
      }
      if (
        body.lineId &&
        !draft.lines.some((line) => line.lineId === body.lineId)
      ) {
        throw new AppError(
          404,
          "PRESCRIPTION_LINE_NOT_FOUND",
          "未找到指定处方行。",
          false,
        );
      }
      const matchingLines = [];
      for (const line of draft.lines) {
        if (!line.catalogItemId) {
          throw new AppError(
            409,
            "DRUG_ERP_MAPPING_CATALOG_REQUIRED",
            "处方行缺少目录药品标识，不能扫码核验。",
            false,
          );
        }
        const resolution = resolveClinicalDrugErpMapping({
          catalogItemId: line.catalogItemId,
          rows: await mappingRepository.listForCatalogItem(
            context,
            line.catalogItemId,
          ),
        });
        if (resolution.outcome !== "UNIQUE") {
          throw new AppError(
            409,
            "DRUG_ERP_MAPPING_NOT_ESTABLISHED",
            resolution.message,
            false,
          );
        }
        if (
          barcodeMatchesLine(
            body.rawBarcode,
            line,
            resolution.mapping.erpItemCode,
          )
        ) {
          matchingLines.push(line);
        }
      }
      if (matchingLines.length > 1) {
        throw new AppError(
          409,
          "AMBIGUOUS_BARCODE",
          dispenseUiCopy.barcodeAmbiguous,
          false,
        );
      }
      const target = matchingLines[0];
      if (!target || (body.lineId && target.lineId !== body.lineId)) {
        throw new AppError(
          409,
          "BARCODE_MISMATCH",
          dispenseUiCopy.barcodeMismatch,
          false,
        );
      }
      await appendAuditOrThrow(requireClinicalAudit(options).audit, {
        ...context,
        actorId: principal.id,
        actorRole: role,
        correlationId: request.id,
        action: "DISPENSE_BARCODE_SCAN",
        outcome: "SUCCEEDED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationRequest",
        ...optionalResourceId(draft.medicationRequestIds),
      });
      return {
        data: {
          lineId: target.lineId,
          scannedBarcode: body.rawBarcode,
          scanProof: createDispenseBarcodeScanProof(
            requireConfigured(
              options.clinicalAuditOperationKey,
              "DISPENSE_AUDIT_UNCONFIGURED",
              "扫码校验密钥尚未配置。",
            ),
            {
              context,
              actorId: principal.id,
              encounterId: encounter.id,
              prescriptionId: draft.id,
              prescriptionVersion: draft.version,
              lineId: target.lineId,
              barcode: body.rawBarcode,
            },
            (options.now?.() ?? new Date()).getTime(),
          ),
          outcome: "MATCHED",
          drugCode: target.drugCode,
          drugDisplayName: target.drugDisplayName,
          candidates: [
            {
              lineId: target.lineId,
              drugCode: target.drugCode,
              drugDisplayName: target.drugDisplayName,
            },
          ],
          message: "条形码匹配成功。",
        },
        correlationId: request.id,
      };
    },
  );

  app.post(
    "/v1/encounters/:encounterId/dispense-verification",
    async (request) => {
      const context = requestContext(request);
      const currentEncounterId = encounterId(request);
      const gateway = requireConfigured(
        options.clinicalGateway,
        "CLINICAL_PLATFORM_UNCONFIGURED",
        "临床数据平台尚未配置。",
      );
      const prescriptionRepository = requireConfigured(
        options.prescriptionDraftRepository,
        "PRESCRIPTION_WORKFLOW_UNCONFIGURED",
        "处方草稿工作流尚未配置。",
      );
      const dispenseRepository = requireConfigured(
        options.dispenseVerificationRepository,
        "DISPENSE_WORKFLOW_UNCONFIGURED",
        "发药核验工作流尚未配置。",
      );
      const reader = requireConfigured(
        options.erpNextInventoryReader,
        "ERPNEXT_INVENTORY_UNCONFIGURED",
        "ERP 批次库存读取尚未配置，系统不会完成发药核验。",
      );
      const mappingRepository = requireConfigured(
        options.clinicalDrugErpMappingRepository,
        "DRUG_ERP_MAPPING_UNCONFIGURED",
        "临床药品与 ERP 商品映射尚未配置，不能做库存发药。",
      );
      const resolver = requireConfigured(
        options.principalResolver,
        "DISPENSE_IDENTITY_UNCONFIGURED",
        "发药身份校验尚未配置。",
      );
      const authorizationService = requireConfigured(
        options.authorizationService,
        "DISPENSE_AUTHORIZATION_UNCONFIGURED",
        "发药授权服务尚未配置。",
      );
      const principal = await resolver.resolve(request);
      requireAllowed(
        authorizationService,
        principal,
        authorizationActionIds.DISPENSE_VERIFY,
        context,
      );
      const role = actorRoleOf(principal, context);
      requireDispenseRole(role);
      const { audit, operationKey } = requireClinicalAudit(options);
      const key = idempotencyKey(request);
      const confirmation = dispenseVerificationInputSchema.parse(
        request.body ?? {},
      );
      const encounter = await gateway.getEncounter(context, currentEncounterId);
      const draft = await prescriptionRepository.findDraft({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      if (!draft) {
        throw new AppError(
          404,
          "PRESCRIPTION_DRAFT_NOT_FOUND",
          "未找到当前接诊的处方。",
          false,
        );
      }
      const existing = await dispenseRepository.findByEncounter({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      const replay = await dispenseRepository.findByIdempotencyKey({
        context,
        idempotencyKey: key,
      });
      const payloadHash = dispensePayloadHash(confirmation);
      if (replay) {
        if (
          replay.payloadHash !== payloadHash ||
          replay.actorId !== principal.id ||
          replay.encounterId !== encounter.id ||
          replay.patientId !== encounter.patientId
        ) {
          throw new AppError(
            409,
            "IDEMPOTENCY_KEY_REUSE",
            "同一幂等键不能用于不同的发药核验内容。",
            false,
          );
        }
        await appendAuditOrThrow(audit, {
          ...context,
          actorId: principal.id,
          actorRole: role,
          correlationId: request.id,
          action: "DISPENSE_VERIFICATION_READ",
          outcome: "SUCCEEDED",
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "MedicationRequest",
          resourceId: replay.id,
          idempotencyKey: key,
        });
        return {
          data: {
            verification: replay,
            uiCopy: dispenseUiCopy,
            replayed: true,
            stockPostingStatus: replay.stockPostingStatus,
            stockMutated: false,
          },
          correlationId: request.id,
        };
      }
      const scanSecret = requireConfigured(
        options.clinicalAuditOperationKey,
        "DISPENSE_AUDIT_UNCONFIGURED",
        "扫码校验密钥尚未配置。",
      );
      const scanTime = (options.now?.() ?? new Date()).getTime();
      for (const line of confirmation.lines) {
        if (
          !validDispenseBarcodeScanProof(
            scanSecret,
            {
              context,
              actorId: principal.id,
              encounterId: encounter.id,
              prescriptionId: draft.id,
              prescriptionVersion: draft.version,
              lineId: line.lineId,
              barcode: line.scannedBarcode,
            },
            line.barcodeScanProof,
            scanTime,
          )
        ) {
          throw new AppError(
            409,
            "BARCODE_SCAN_REQUIRED",
            "请对当前处方逐行重新扫码核对。",
            false,
          );
        }
      }
      const boundLines = [];
      for (const line of confirmation.lines) {
        const signedLine = draft.lines.find(
          (item) => item.lineId === line.lineId,
        );
        const rows = signedLine?.catalogItemId
          ? await mappingRepository.listForCatalogItem(
              context,
              signedLine.catalogItemId,
            )
          : [];
        const bound = bindDispenseLineToMappedErpItem({
          ...(signedLine?.catalogItemId
            ? { catalogItemId: signedLine.catalogItemId }
            : {}),
          confirmation: line,
          resolution: resolveClinicalDrugErpMapping({
            catalogItemId: signedLine?.catalogItemId ?? "",
            rows,
          }),
        });
        if (!bound.allowed) {
          throw new AppError(409, bound.code, bound.message, false);
        }
        boundLines.push(bound.line);
      }
      const clock = await resolveAsOfDate(options, context);
      const fefoByLineId = new Map(
        await Promise.all(
          boundLines.map(async (line) => {
            const fefo = await fefoForLine(
              reader,
              context,
              request.id,
              line,
              clock,
            );
            return [line.lineId, fefo] as const;
          }),
        ),
      );
      const gate = evaluateDispenseVerification({
        draft,
        confirmation: { ...confirmation, lines: boundLines },
        fefoByLineId,
        ...(existing ? { existingVerification: existing } : {}),
      });
      throwGate(gate);
      const operationId = auditOperationId(operationKey, {
        action: "DISPENSE_VERIFY",
        context,
        patientId: encounter.patientId,
        uniquePart: key,
      });
      await appendAuditOrThrow(audit, {
        ...context,
        actorId: principal.id,
        actorRole: role,
        correlationId: request.id,
        action: "DISPENSE_VERIFY",
        outcome: "ATTEMPTED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationRequest",
        ...optionalResourceId(draft.medicationRequestIds),
        idempotencyKey: key,
        operationId,
      });
      try {
        const verificationKind = dispenseVerificationKindForRole(role);
        const saved = await requireConfigured(
          dispenseRepository.saveWithAudit?.bind(dispenseRepository),
          "DISPENSE_WORKFLOW_UNCONFIGURED",
          "发药核验事务审计尚未配置。",
        )(
          {
            context,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            idempotencyKey: key,
            record: {
              encounterId: encounter.id,
              patientId: encounter.patientId,
              prescriptionDraftId: draft.id,
              prescriptionVersion: draft.version,
              verificationKind,
              actorId: principal.id,
              actorRole: role,
              lines: boundLines.map((line) => ({
                ...line,
                barcodeVerificationStatus: "MATCHED" as const,
                barcodeVerifiedAt: clock.evaluatedAt,
              })),
              payloadHash,
              stockPostingStatus: "NOT_POSTED",
              stockMutated: false,
              verifiedAt: clock.evaluatedAt,
            },
          },
          {
            ...context,
            actorId: principal.id,
            actorRole: role,
            correlationId: request.id,
            action: "DISPENSE_VERIFY",
            outcome: "SUCCEEDED",
            patientId: encounter.patientId,
            encounterId: encounter.id,
            resourceType: "MedicationRequest",
            ...optionalResourceId(draft.medicationRequestIds),
            idempotencyKey: key,
            operationId,
          },
          audit,
        );
        if (options.todayTaskProjectionRepository) {
          await tryProjectDispensePending({
            repository: options.todayTaskProjectionRepository,
            context,
            dispense: {
              id: `dispense-${draft.id}`,
              encounterId: encounter.id,
              patientId: encounter.patientId,
              status: "VERIFIED",
            },
            ...(options.now ? { now: options.now() } : {}),
          });
        }
        return {
          data: {
            verification: saved,
            uiCopy: dispenseUiCopy,
            replayed: false,
            stockPostingStatus: saved.stockPostingStatus,
            stockMutated: false,
          },
          correlationId: request.id,
        };
      } catch (error) {
        if (error instanceof DispenseAuditWriteError) {
          throw new AppError(
            503,
            "DISPENSE_AUDIT_FAILED",
            "发药核验审计写入失败，核验未完成。",
            true,
          );
        }
        if (error instanceof DispenseVerificationOutcomeUnknownError) {
          let resolved;
          try {
            resolved = await dispenseRepository.findByIdempotencyKey({
              context,
              idempotencyKey: key,
            });
          } catch {
            // A failed read cannot turn an uncertain commit into a known failure.
          }
          if (
            resolved &&
            resolved.payloadHash === payloadHash &&
            resolved.actorId === principal.id &&
            resolved.encounterId === encounter.id &&
            resolved.patientId === encounter.patientId
          ) {
            await appendAuditOrThrow(audit, {
              ...context,
              actorId: principal.id,
              actorRole: role,
              correlationId: request.id,
              action: "DISPENSE_VERIFICATION_READ",
              outcome: "SUCCEEDED",
              patientId: encounter.patientId,
              encounterId: encounter.id,
              resourceType: "MedicationRequest",
              resourceId: resolved.id,
              idempotencyKey: key,
            });
            return {
              data: {
                verification: resolved,
                uiCopy: dispenseUiCopy,
                replayed: true,
                stockPostingStatus: resolved.stockPostingStatus,
                stockMutated: false,
              },
              correlationId: request.id,
            };
          }
          if (resolved) {
            throw new AppError(
              409,
              "IDEMPOTENCY_KEY_REUSE",
              "同一幂等键不能用于不同的发药核验内容。",
              false,
            );
          }
          throw new AppError(
            503,
            "DISPENSE_VERIFICATION_OUTCOME_UNKNOWN",
            "发药核验结果尚未确认，请用原操作键只读核对，暂勿发起新核验。",
            false,
          );
        }
        if (error instanceof AppError) throw error;
        await appendAuditOrThrow(audit, {
          ...context,
          actorId: principal.id,
          actorRole: role,
          correlationId: request.id,
          action: "DISPENSE_VERIFY",
          outcome: "FAILED",
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "MedicationRequest",
          ...optionalResourceId(draft.medicationRequestIds),
          idempotencyKey: key,
          operationId,
          failureCode: "DISPENSE_VERIFICATION_FAILED",
        });
        throw new AppError(
          503,
          "DISPENSE_VERIFICATION_FAILED",
          "发药核验未能完成。",
          true,
        );
      }
    },
  );
}
