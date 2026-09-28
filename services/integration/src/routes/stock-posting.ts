import { createHmac } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { authorizationActionIds } from "../domain/authorization-actions.js";
import type {
  AuthenticatedPrincipal,
  AuthorizationAction,
  ResourceScope,
} from "../domain/authorization.js";
import {
  buildDispenseFefoPreview,
  evaluateLiveFefoForStockPosting,
  fefoAllocationIdentityFromPreview,
  type DispenseLineConfirmation,
} from "../domain/dispensing.js";
import {
  idempotencyKeySchema,
  requestContextSchema,
} from "../domain/patient.js";
import {
  buildStockLedger,
  evaluateStockPosting,
  resultingPostingStatus,
  stockPostingInputSchema,
  stockPostingPayloadHash,
  stockPostingUiCopy,
  type StockPostingInput,
  type StockPostingRecord,
  type StockPostingStatus,
} from "../domain/stock-posting.js";
import { AppError } from "../errors.js";
import type { AuthorizationService } from "../ports/authorization-service.js";
import type { ClinicProfileReadPort } from "../ports/clinic-profile-read-port.js";
import type { ClinicalGateway } from "../ports/clinical-gateway.js";
import type {
  ClinicalRecordAuditInput,
  ClinicalRecordAuditRepository,
} from "../ports/clinical-record-audit-repository.js";
import type { DispenseVerificationRepository } from "../ports/dispense-verification-repository.js";
import {
  ErpNextInventoryReadError,
  type ErpNextInventoryReader,
} from "../ports/erpnext-inventory-reader.js";
import type { ErpNextInventoryWriter } from "../ports/erpnext-inventory-writer.js";
import type { PrescriptionDraftRepository } from "../ports/prescription-draft-repository.js";
import type { PrincipalResolver } from "../ports/principal-resolver.js";
import type { StockPostingRepository } from "../ports/stock-posting.js";

export interface StockPostingRouteOptions {
  clinicalGateway?: ClinicalGateway;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  dispenseVerificationRepository?: DispenseVerificationRepository;
  stockPostingRepository?: StockPostingRepository;
  erpNextInventoryReader?: ErpNextInventoryReader;
  erpNextInventoryWriter?: ErpNextInventoryWriter;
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
      stockPostingUiCopy.adminCannotPost,
      false,
    );
  }
  throw new AppError(
    403,
    "DISPENSE_ACCESS_FORBIDDEN",
    stockPostingUiCopy.aiCannotPost,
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
    throw new AppError(
      403,
      "DISPENSE_ACCESS_FORBIDDEN",
      role === "CLINIC_ADMIN"
        ? stockPostingUiCopy.adminCannotPost
        : role === "UNKNOWN"
          ? stockPostingUiCopy.aiCannotPost
          : "无权执行当前库存过账。",
      false,
    );
  }
}

function auditAction(
  operation: StockPostingInput["operation"],
): "DISPENSE_STOCK_POST" | "DISPENSE_STOCK_RETURN" | "DISPENSE_STOCK_CANCEL" {
  if (operation === "RETURN") return "DISPENSE_STOCK_RETURN";
  if (operation === "CANCEL_REMAINDER") return "DISPENSE_STOCK_CANCEL";
  return "DISPENSE_STOCK_POST";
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
): Promise<void> {
  try {
    await audit.append(input);
  } catch {
    throw new AppError(
      503,
      "DISPENSE_AUDIT_FAILED",
      "库存过账审计写入失败，过账未完成。",
      true,
    );
  }
}

function throwGate(
  gate: ReturnType<typeof evaluateStockPosting>,
): asserts gate is Extract<
  ReturnType<typeof evaluateStockPosting>,
  { allowed: true }
> {
  if (gate.allowed) return;
  throw new AppError(409, gate.code, gate.message, false);
}

const REPLAYABLE_SUCCESS = new Set<StockPostingStatus>([
  "POSTED",
  "PARTIALLY_DISPENSED",
  "RETURNED",
  "CANCELLED",
]);

function replayFailureMessage(code: string): string {
  if (code === "NEGATIVE_STOCK_FORBIDDEN") {
    return stockPostingUiCopy.negativeStockForbidden;
  }
  if (code === "IDEMPOTENCY_CONFLICT") {
    return "ERP 已存在同一幂等引用但内容不同的库存事务，已拒绝重复过账。";
  }
  return "库存过账未能完成。";
}

function rejectUnsuccessfulReplay(record: StockPostingRecord): void {
  if (
    record.status === "POSTING" ||
    record.status === "PENDING_RECONCILIATION" ||
    !REPLAYABLE_SUCCESS.has(record.status)
  ) {
    if (record.status === "FAILED") {
      const code = record.failureCode ?? "STOCK_POSTING_FAILED";
      throw new AppError(409, code, replayFailureMessage(code), false);
    }
    if (record.status === "COMPENSATED") {
      throw new AppError(
        503,
        record.failureCode ?? "MEDICATION_DISPENSE_SYNC_UNCONFIGURED",
        "MedicationDispense 同步尚未配置，已阻止或补偿库存过账。",
        true,
      );
    }
    throw new AppError(
      503,
      "STOCK_POSTING_OUTCOME_UNKNOWN",
      "库存过账结果尚未核对，请保留原操作键并先对账。",
      true,
    );
  }
}

async function readMovementOrUnknown(
  writer: ErpNextInventoryWriter,
  input: Parameters<ErpNextInventoryWriter["queryMovement"]>[0],
): Promise<Awaited<ReturnType<ErpNextInventoryWriter["postMovement"]>>> {
  try {
    return (await writer.queryMovement(input)) ?? { outcome: "UNKNOWN" };
  } catch {
    return { outcome: "UNKNOWN" };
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
      stockPostingUiCopy.snapshotStale,
      false,
    );
  }
  if (error instanceof ErpNextInventoryReadError) {
    if (error.code === "ERPNEXT_INVENTORY_INVALID_RESPONSE") {
      throw new AppError(
        502,
        error.code,
        "ERP 库存响应无效，无法完成库存过账。",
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
    "ERP 库存响应无效，无法完成库存过账。",
    false,
  );
}

async function resolveAsOfDate(
  options: StockPostingRouteOptions,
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

async function assertLiveFefo(
  options: StockPostingRouteOptions,
  scope: ResourceScope,
  correlationId: string,
  verificationLine: DispenseLineConfirmation,
  postingQuantity: string,
  clock: { evaluatedAt: string; asOfDate: string },
): Promise<{ warehouseCode: string; baseStockUnit: string }> {
  const reader = requireConfigured(
    options.erpNextInventoryReader,
    "ERPNEXT_INVENTORY_UNCONFIGURED",
    "ERP 批次库存读取尚未配置，系统不会扣减库存。",
  );
  try {
    const snapshot = await reader.readBatchInventory({
      scope,
      erpItemCode: verificationLine.erpItemCode,
      correlationId,
    });
    const fefo = buildDispenseFefoPreview({
      snapshot,
      requestedQuantity: postingQuantity,
      requestedUnit: verificationLine.requestedUnit,
      evaluatedAt: clock.evaluatedAt,
      asOfDate: clock.asOfDate,
    });
    const deny = evaluateLiveFefoForStockPosting({
      verifiedLine: verificationLine,
      postingQuantity,
      fefo,
    });
    if (deny) throw new AppError(409, deny.code, deny.message, false);
    const live = fefoAllocationIdentityFromPreview(fefo);
    if (!live) {
      throw new AppError(
        409,
        "INSUFFICIENT_ELIGIBLE_STOCK",
        stockPostingUiCopy.nothingRemaining,
        false,
      );
    }
    return {
      warehouseCode: live.warehouseCode,
      baseStockUnit: live.baseStockUnit,
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    return mapInventoryReadError(error);
  }
}

export function registerStockPostingRoutes(
  app: FastifyInstance,
  options: StockPostingRouteOptions,
): void {
  app.get("/v1/encounters/:encounterId/stock-postings", async (request) => {
    const context = requestContext(request);
    const currentEncounterId = encounterId(request);
    const gateway = requireConfigured(
      options.clinicalGateway,
      "CLINICAL_PLATFORM_UNCONFIGURED",
      "临床数据平台尚未配置。",
    );
    const dispenseRepository = requireConfigured(
      options.dispenseVerificationRepository,
      "DISPENSE_WORKFLOW_UNCONFIGURED",
      "发药核验工作流尚未配置。",
    );
    const stockRepository = requireConfigured(
      options.stockPostingRepository,
      "STOCK_POSTING_UNCONFIGURED",
      "库存过账工作流尚未配置。",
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
    const encounter = await gateway.getEncounter(context, currentEncounterId);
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
    const ledger = verification
      ? buildStockLedger(verification, postings)
      : undefined;
    const gate = evaluateStockPosting({
      ...(verification ? { verification } : {}),
      postings,
    });
    return {
      data: {
        verification: verification ?? null,
        postings,
        ledger: ledger ?? null,
        gate,
        uiCopy: stockPostingUiCopy,
        stockPostingStatus: ledger?.aggregateStatus ?? "NOT_POSTED",
        stockMutated: ledger?.stockMutated ?? false,
      },
      correlationId: request.id,
    };
  });

  app.post("/v1/encounters/:encounterId/stock-postings", async (request) => {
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
    const stockRepository = requireConfigured(
      options.stockPostingRepository,
      "STOCK_POSTING_UNCONFIGURED",
      "库存过账工作流尚未配置。",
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
    const audit = requireConfigured(
      options.clinicalRecordAuditRepository,
      "DISPENSE_AUDIT_UNCONFIGURED",
      "库存过账审计尚未配置，系统不会完成过账。",
    );
    const operationKey = requireConfigured(
      options.clinicalAuditOperationKey,
      "DISPENSE_AUDIT_UNCONFIGURED",
      "库存过账审计密钥尚未配置，系统不会完成过账。",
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
    const key = idempotencyKey(request);
    const command = stockPostingInputSchema.parse(request.body ?? {});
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
        stockPostingUiCopy.unsignedCannotPost,
        false,
      );
    }
    const verification = await dispenseRepository.findByEncounter({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    const replay = await stockRepository.findByIdempotencyKey({
      context,
      idempotencyKey: key,
    });
    const payloadHash = stockPostingPayloadHash(command);
    if (replay) {
      if (
        replay.encounterId !== encounter.id ||
        replay.patientId !== encounter.patientId ||
        replay.payloadHash !== payloadHash
      ) {
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSE",
          "同一幂等键不能用于不同的库存过账内容。",
          false,
        );
      }
      rejectUnsuccessfulReplay(replay);
      return {
        data: {
          posting: replay,
          replayed: true,
          stockPostingStatus: replay.status,
          stockMutated: replay.stockMutated,
          uiCopy: stockPostingUiCopy,
        },
        correlationId: request.id,
      };
    }
    let existing = await stockRepository.listByEncounter({
      context,
      encounterId: encounter.id,
      patientId: encounter.patientId,
    });
    const gate = evaluateStockPosting({
      ...(verification ? { verification } : {}),
      postings: existing,
      command,
    });
    throwGate(gate);
    if (!verification) {
      throw new AppError(
        409,
        "NOT_VERIFIED",
        stockPostingUiCopy.notVerified,
        false,
      );
    }
    const clock = await resolveAsOfDate(options, context);
    const action = auditAction(command.operation);
    const operationId = auditOperationId(operationKey, {
      action,
      context,
      patientId: encounter.patientId,
      uniquePart: key,
    });
    const sourceEventId = `stock:${context.tenantId}:${context.clinicId}:${key}`;
    await appendAuditOrThrow(audit, {
      ...context,
      actorId: principal.id,
      actorRole: role,
      correlationId: request.id,
      action,
      outcome: "ATTEMPTED",
      patientId: encounter.patientId,
      encounterId: encounter.id,
      resourceType: "MedicationDispense",
      idempotencyKey: key,
      operationId,
    });

    const reservation = await stockRepository
      .reserve({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        idempotencyKey: key,
        verification,
        command,
        record: {
          encounterId: encounter.id,
          patientId: encounter.patientId,
          verificationId: verification.id,
          operation: command.operation,
          ...(command.postingKind ? { postingKind: command.postingKind } : {}),
          ...(command.relatedPostingId
            ? { relatedPostingId: command.relatedPostingId }
            : {}),
          ...(command.reasonCode ? { reasonCode: command.reasonCode } : {}),
          actorId: principal.id,
          actorRole: role,
          lines: command.lines,
          payloadHash,
          status: "POSTING",
          stockMutated: false,
          sourceEventId,
          mappingVersion: "aci0127-stock-posting-v1",
          createdAt: clock.evaluatedAt,
          updatedAt: clock.evaluatedAt,
        },
      })
      .catch((error: unknown) => {
        if (error instanceof AppError) throw error;
        throw new AppError(
          503,
          "STOCK_POSTING_OUTCOME_UNKNOWN",
          "库存过账预约结果尚未核对，请保留原操作键并先对账。",
          true,
        );
      });
    if (reservation.kind === "REPLAY") {
      if (
        reservation.record.encounterId !== encounter.id ||
        reservation.record.patientId !== encounter.patientId
      ) {
        throw new AppError(
          409,
          "IDEMPOTENCY_KEY_REUSE",
          "同一幂等键不能用于不同就诊。",
          false,
        );
      }
      rejectUnsuccessfulReplay(reservation.record);
      return {
        data: {
          posting: reservation.record,
          replayed: true,
          stockPostingStatus: reservation.record.status,
          stockMutated: reservation.record.stockMutated,
          uiCopy: stockPostingUiCopy,
        },
        correlationId: request.id,
      };
    }
    const saved = reservation.record;
    existing = reservation.existing;

    let erpRequestStarted = false;
    try {
      let erpDocumentId: string | undefined;
      let fhirMedicationDispenseId: string | undefined;
      let compensationErpDocumentId: string | undefined;
      let stockMutated = false;

      if (command.operation !== "CANCEL_REMAINDER") {
        const writer = requireConfigured(
          options.erpNextInventoryWriter,
          "ERPNEXT_INVENTORY_WRITE_UNCONFIGURED",
          "ERP 库存写入尚未配置，系统不会扣减库存。",
        );
        const movementLines = await Promise.all(
          command.lines.map(async (line) => {
            const verified = verification.lines.find(
              (item) => item.lineId === line.lineId,
            );
            if (!verified) {
              throw new AppError(
                409,
                "LINE_IDENTITY_MISMATCH",
                stockPostingUiCopy.lineMismatch,
                false,
              );
            }
            if (command.operation === "DEDUCT") {
              const live = await assertLiveFefo(
                options,
                context,
                request.id,
                verified,
                line.actualBaseQuantity,
                clock,
              );
              return {
                erpItemCode: line.erpItemCode,
                batchId: line.selectedBatchId,
                warehouseCode: live.warehouseCode,
                expiryDate: line.selectedExpiryDate,
                baseQuantity: line.actualBaseQuantity,
                baseStockUnit: live.baseStockUnit,
              };
            }
            const reader = requireConfigured(
              options.erpNextInventoryReader,
              "ERPNEXT_INVENTORY_UNCONFIGURED",
              "ERP 批次库存读取尚未配置，系统不会退药。",
            );
            const snapshot = await reader.readBatchInventory({
              scope: context,
              erpItemCode: line.erpItemCode,
              correlationId: request.id,
            });
            const batch = snapshot.batches.find(
              (item) => item.batchId === line.selectedBatchId,
            );
            if (!batch) {
              throw new AppError(
                409,
                "BATCH_MISMATCH",
                stockPostingUiCopy.batchMismatch,
                false,
              );
            }
            return {
              erpItemCode: line.erpItemCode,
              batchId: line.selectedBatchId,
              warehouseCode: batch.warehouseCode,
              expiryDate: line.selectedExpiryDate,
              baseQuantity: line.actualBaseQuantity,
              baseStockUnit: batch.baseStockUnit,
            };
          }),
        );
        erpRequestStarted = true;
        let posted: Awaited<ReturnType<ErpNextInventoryWriter["postMovement"]>>;
        try {
          posted = await writer.postMovement({
            scope: context,
            correlationId: request.id,
            sourceEventId,
            idempotencyKey: key,
            operation: command.operation,
            lines: movementLines,
          });
        } catch {
          // A thrown receipt does not prove the stock entry is absent.
          posted = await readMovementOrUnknown(writer, {
            scope: context,
            correlationId: request.id,
            sourceEventId,
            idempotencyKey: key,
          });
        }
        let receipt = posted;
        if (receipt.outcome === "UNKNOWN") {
          receipt = (await writer.queryMovement({
            scope: context,
            correlationId: request.id,
            sourceEventId,
            idempotencyKey: key,
          })) ?? { outcome: "UNKNOWN" };
        }
        if (receipt.outcome === "UNKNOWN") {
          await stockRepository.update({
            context,
            postingId: saved.id,
            patch: {
              status: "PENDING_RECONCILIATION",
              stockMutated: true,
              updatedAt: clock.evaluatedAt,
            },
          });
          await appendAuditOrThrow(audit, {
            ...context,
            actorId: principal.id,
            actorRole: role,
            correlationId: request.id,
            action,
            outcome: "OUTCOME_UNKNOWN",
            patientId: encounter.patientId,
            encounterId: encounter.id,
            resourceType: "MedicationDispense",
            idempotencyKey: key,
            operationId,
            failureCode: "STOCK_POSTING_OUTCOME_UNKNOWN",
          });
          await dispenseRepository.updateStockFlags?.({
            context,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            stockPostingStatus: "PENDING_RECONCILIATION",
            stockMutated: true,
          });
          throw new AppError(
            503,
            "STOCK_POSTING_OUTCOME_UNKNOWN",
            "ERP 库存过账结果未知，已进入待对账，不会重复扣减。",
            true,
          );
        }
        if (receipt.outcome === "REJECTED") {
          erpRequestStarted = false; // ERP returned a definitive no-write rejection.
          const rejectionCode =
            receipt.rejectionCode ?? "NEGATIVE_STOCK_FORBIDDEN";
          await stockRepository.update({
            context,
            postingId: saved.id,
            patch: {
              status: "FAILED",
              stockMutated: false,
              failureCode: rejectionCode,
              updatedAt: clock.evaluatedAt,
            },
          });
          await appendAuditOrThrow(audit, {
            ...context,
            actorId: principal.id,
            actorRole: role,
            correlationId: request.id,
            action,
            outcome: "FAILED",
            patientId: encounter.patientId,
            encounterId: encounter.id,
            resourceType: "MedicationDispense",
            idempotencyKey: key,
            operationId,
            failureCode: rejectionCode,
          });
          throw new AppError(
            409,
            rejectionCode,
            replayFailureMessage(rejectionCode),
            false,
          );
        }
        erpDocumentId = receipt.erpDocumentId;
        stockMutated = true;
        const sync = gateway.syncMedicationDispense?.bind(gateway);
        if (!sync) {
          const compensate = await writer.postMovement({
            scope: context,
            correlationId: request.id,
            sourceEventId: `${sourceEventId}:compensate`,
            idempotencyKey: `${key}:compensate`,
            operation: command.operation === "DEDUCT" ? "RETURN" : "DEDUCT",
            lines: movementLines,
          });
          compensationErpDocumentId = compensate.erpDocumentId;
          await stockRepository.update({
            context,
            postingId: saved.id,
            patch: {
              status:
                compensate.outcome === "POSTED"
                  ? "COMPENSATED"
                  : "PENDING_RECONCILIATION",
              stockMutated: compensate.outcome !== "POSTED",
              ...(compensate.outcome === "POSTED"
                ? { failureCode: "MEDICATION_DISPENSE_SYNC_UNCONFIGURED" }
                : {}),
              ...(erpDocumentId ? { erpDocumentId } : {}),
              ...(compensationErpDocumentId
                ? { compensationErpDocumentId }
                : {}),
              updatedAt: clock.evaluatedAt,
            },
          });
          await appendAuditOrThrow(audit, {
            ...context,
            actorId: principal.id,
            actorRole: role,
            correlationId: request.id,
            action,
            outcome:
              compensate.outcome === "POSTED" ? "FAILED" : "OUTCOME_UNKNOWN",
            patientId: encounter.patientId,
            encounterId: encounter.id,
            resourceType: "MedicationDispense",
            idempotencyKey: key,
            operationId,
            failureCode: "MEDICATION_DISPENSE_SYNC_UNCONFIGURED",
          });
          throw new AppError(
            503,
            "MEDICATION_DISPENSE_SYNC_UNCONFIGURED",
            "MedicationDispense 同步尚未配置，已阻止或补偿库存过账。",
            true,
          );
        }
        try {
          const fhir = await sync({
            context,
            encounterId: encounter.id,
            patientId: encounter.patientId,
            authorId: principal.id,
            operation: command.operation,
            medicationRequestIds: draft.medicationRequestIds ?? [],
            lines: draft.lines,
            sourceEventId,
            erpDocumentId: erpDocumentId ?? "",
            idempotencyReference: key,
          });
          fhirMedicationDispenseId = fhir.medicationDispenseId;
        } catch {
          // A failed response does not prove the FHIR write failed. Never undo
          // confirmed ERP stock while that clinical outcome is uncertain.
          let reconciled: Awaited<
            ReturnType<NonNullable<ClinicalGateway["queryMedicationDispense"]>>
          >;
          try {
            reconciled = await gateway.queryMedicationDispense?.({
              context,
              encounterId: encounter.id,
              patientId: encounter.patientId,
              sourceEventId,
              idempotencyReference: key,
            });
          } catch {
            reconciled = undefined;
          }
          if (reconciled) {
            fhirMedicationDispenseId = reconciled.medicationDispenseId;
          } else {
            await stockRepository.update({
              context,
              postingId: saved.id,
              patch: {
                status: "PENDING_RECONCILIATION",
                stockMutated: true,
                ...(erpDocumentId ? { erpDocumentId } : {}),
                updatedAt: clock.evaluatedAt,
              },
            });
            await appendAuditOrThrow(audit, {
              ...context,
              actorId: principal.id,
              actorRole: role,
              correlationId: request.id,
              action,
              outcome: "OUTCOME_UNKNOWN",
              patientId: encounter.patientId,
              encounterId: encounter.id,
              resourceType: "MedicationDispense",
              idempotencyKey: key,
              operationId,
              failureCode: "MEDICATION_DISPENSE_OUTCOME_UNKNOWN",
            });
            await dispenseRepository.updateStockFlags?.({
              context,
              encounterId: encounter.id,
              patientId: encounter.patientId,
              stockPostingStatus: "PENDING_RECONCILIATION",
              stockMutated: true,
            });
            throw new AppError(
              503,
              "STOCK_POSTING_OUTCOME_UNKNOWN",
              "临床发药记录结果未知，已保留原操作键待对账。",
              true,
            );
          }
        }
      }

      const after = buildStockLedger(verification, [
        ...existing,
        {
          ...saved,
          status:
            command.operation === "CANCEL_REMAINDER"
              ? "CANCELLED"
              : command.operation === "RETURN"
                ? "RETURNED"
                : "POSTED",
          stockMutated,
        },
      ]);
      const status = resultingPostingStatus({
        operation: command.operation,
        ledgerAfter: after,
      });
      try {
        await appendAuditOrThrow(audit, {
          ...context,
          actorId: principal.id,
          actorRole: role,
          correlationId: request.id,
          action,
          outcome: "SUCCEEDED",
          patientId: encounter.patientId,
          encounterId: encounter.id,
          resourceType: "MedicationDispense",
          resourceId: fhirMedicationDispenseId ?? saved.id,
          idempotencyKey: key,
          operationId,
        });
      } catch (auditError) {
        // POSTING itself blocks new keys even if this update cannot be persisted.
        await stockRepository.update({
          context,
          postingId: saved.id,
          patch: {
            status: "PENDING_RECONCILIATION",
            stockMutated,
            updatedAt: clock.evaluatedAt,
          },
        });
        throw auditError;
      }
      const completed = await stockRepository.update({
        context,
        postingId: saved.id,
        patch: {
          status,
          stockMutated,
          updatedAt: clock.evaluatedAt,
          ...(erpDocumentId ? { erpDocumentId } : {}),
          ...(fhirMedicationDispenseId ? { fhirMedicationDispenseId } : {}),
          ...(compensationErpDocumentId ? { compensationErpDocumentId } : {}),
        },
      });
      const all = await stockRepository.listByEncounter({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
      });
      const ledger = buildStockLedger(verification, all);
      await dispenseRepository.updateStockFlags?.({
        context,
        encounterId: encounter.id,
        patientId: encounter.patientId,
        stockPostingStatus: ledger.aggregateStatus,
        stockMutated: ledger.stockMutated,
      });
      return {
        data: {
          posting: completed,
          ledger,
          replayed: false,
          stockPostingStatus: ledger.aggregateStatus,
          stockMutated: ledger.stockMutated,
          uiCopy: stockPostingUiCopy,
        },
        correlationId: request.id,
      };
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === "STOCK_POSTING_OUTCOME_UNKNOWN" ||
          error.code === "DISPENSE_AUDIT_FAILED" ||
          error.code === "MEDICATION_DISPENSE_SYNC_FAILED" ||
          error.code === "MEDICATION_DISPENSE_SYNC_UNCONFIGURED")
      )
        throw error;
      const failureCode =
        error instanceof AppError ? error.code : "STOCK_POSTING_FAILED";
      await stockRepository.update({
        context,
        postingId: saved.id,
        patch: {
          status: erpRequestStarted ? "PENDING_RECONCILIATION" : "FAILED",
          stockMutated: erpRequestStarted,
          ...(!erpRequestStarted ? { failureCode } : {}),
          updatedAt: clock.evaluatedAt,
        },
      });
      await appendAuditOrThrow(audit, {
        ...context,
        actorId: principal.id,
        actorRole: role,
        correlationId: request.id,
        action,
        outcome: erpRequestStarted ? "OUTCOME_UNKNOWN" : "FAILED",
        patientId: encounter.patientId,
        encounterId: encounter.id,
        resourceType: "MedicationDispense",
        idempotencyKey: key,
        operationId,
        failureCode: erpRequestStarted
          ? "STOCK_POSTING_OUTCOME_UNKNOWN"
          : "STOCK_POSTING_FAILED",
      });
      if (error instanceof AppError && !erpRequestStarted) throw error;
      throw new AppError(
        503,
        erpRequestStarted
          ? "STOCK_POSTING_OUTCOME_UNKNOWN"
          : "STOCK_POSTING_FAILED",
        erpRequestStarted
          ? "库存过账结果尚未核对，请保留原操作键并先对账。"
          : "库存过账未能完成。",
        true,
      );
    }
  });
}
