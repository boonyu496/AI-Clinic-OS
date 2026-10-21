import type { ErpNextPurchaseReceiptWriter } from "./ports/erpnext-item-intake-writer.js";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import type { FastifyServerOptions } from "fastify";
import type { AiDraftApplicationService } from "./application/ai-draft-application-service.js";
import {
  emitOperationalLog,
  sanitizeUnexpectedError,
} from "./observability/operational-logger.js";
import { createRedactingLoggerOptions } from "./observability/redacting-logger-options.js";
import { ZodError } from "zod";
import { DefaultAuthorizationService } from "./domain/default-authorization-service.js";
import { AppError } from "./errors.js";
import type { AiDraftRepository } from "./ports/ai-draft-repository.js";
import type { AuthorizationService } from "./ports/authorization-service.js";
import type { BillingProvider } from "./ports/billing-provider.js";
import type { BillingAuditRepository } from "./ports/billing-audit-repository.js";
import type { ClinicOpsAuditRepository } from "./ports/clinic-ops-audit-repository.js";
import type { ClinicOpsDeviceProvider } from "./ports/clinic-ops-device-provider.js";
import type { InventoryReminderAuditRepository } from "./ports/inventory-reminder-audit-repository.js";
import type { TodayTaskBoardAuditRepository } from "./ports/today-task-board-audit-repository.js";
import type {
  TodayTaskBoardProvider,
  TodayTaskProjectionRepository,
} from "./ports/today-task-board-provider.js";
import type { ClinicProfileReadPort } from "./ports/clinic-profile-read-port.js";
import type { ClinicalGateway } from "./ports/clinical-gateway.js";
import type { ClinicalRecordGateway } from "./ports/clinical-record-gateway.js";
import type { ClinicalRecordAuditRepository } from "./ports/clinical-record-audit-repository.js";
import type { ClinicalAccessAuditRepository } from "./ports/clinical-access-audit-repository.js";
import type { ClinicalWriteIntentRepository } from "./ports/clinical-write-intent-repository.js";
import type { ClinicalScribeAudioStorage } from "./ports/clinical-scribe-audio-storage.js";
import type { ClinicalScribeConsentMaterialProvider } from "./ports/clinical-scribe-consent-material.js";
import type { ScribeConsentMaterialStore } from "./ports/clinical-scribe-consent-material.js";
import type { ProviderSecretCustody } from "./ports/provider-secret-custody.js";
import type { ClinicalScribeRepository } from "./ports/clinical-scribe-repository.js";
import type { ClinicalScribeCaptureRepository } from "./ports/clinical-scribe-capture-repository.js";
import type { ClinicalScribeTranscriptRepository } from "./ports/clinical-scribe-transcript-repository.js";
import type { AsrBatchTranscriptionProvider } from "./ports/asr-batch-transcription-provider.js";
import type { ScribeNoteDraftGenerator } from "./ports/scribe-note-draft-generator.js";
import type { ClinicalDrugErpMappingRepository } from "./ports/clinical-drug-erp-mapping-repository.js";
import type { DrugCatalogReader } from "./ports/drug-catalog-reader.js";
import type {
  DrugCatalogWriter,
  DrugIntakeDraftStore,
} from "./ports/drug-catalog-writer.js";
import type { DispenseVerificationRepository } from "./ports/dispense-verification-repository.js";
import type { EncounterAccessAuditRepository } from "./ports/encounter-access-audit-repository.js";
import type { EncounterNoteRepository } from "./ports/encounter-note-repository.js";
import type { ErpNextInventoryReader } from "./ports/erpnext-inventory-reader.js";
import type { KnowledgeSourceCatalogRepository } from "./ports/knowledge-source-catalog-repository.js";
import type { PlatformKnowledgeSourceCatalogRepository } from "./ports/platform-knowledge-source-catalog-repository.js";
import type { KnowledgeReferenceCatalogRepository } from "./ports/knowledge-reference-catalog-repository.js";
import type { KnowledgeRetrievalChunkRepository } from "./ports/knowledge-retrieval-chunk-repository.js";
import type { KnowledgeEmbeddingProvider } from "./ports/knowledge-embedding-provider.js";
import type { MedicationCandidateProposer } from "./ports/medication-candidate-proposer.js";
import type {
  MedicationCandidateApplyReceiptRepository,
  MedicationCandidateApplyWriter,
  MedicationCandidateAuditRepository,
  MedicationCandidateRunRepository,
} from "./ports/medication-candidate-audit-repository.js";
import type { LicensedDrugLeafletProvider } from "./ports/licensed-drug-leaflet-provider.js";
import type { ErpNextBillingWriter } from "./ports/erpnext-billing-writer.js";
import type { ErpNextInventoryWriter } from "./ports/erpnext-inventory-writer.js";
import type { InventoryStatusReader } from "./ports/inventory-status-reader.js";
import type { PatientConfirmationAuditRepository } from "./ports/patient-confirmation-audit-repository.js";
import type { PatientConfirmationGate } from "./ports/patient-confirmation-gate.js";
import type { PrincipalResolver } from "./ports/principal-resolver.js";
import type { PrescriptionDraftRepository } from "./ports/prescription-draft-repository.js";
import type { PrescriptionSafetyAuditRepository } from "./ports/prescription-safety-audit-repository.js";
import type { SafetyRulePackProvider } from "./ports/safety-rule-pack-provider.js";
import type { StaffIdentityLifecycleRepository } from "./ports/staff-identity-lifecycle-repository.js";
import type { IdentityOnboardingRepository } from "./ports/identity-onboarding-repository.js";
import type { VerifiedIdentityResolver } from "./ports/verified-identity-resolver.js";
import type { StaffRosterViewReader } from "./ports/staff-roster-view-reader.js";
import type { StockPostingRepository } from "./ports/stock-posting.js";
import type { WorkspaceAccessAuditRepository } from "./ports/workspace-access-audit-repository.js";
import type { WorkspaceCapabilityScopeReader } from "./ports/workspace-capability-scope-reader.js";
import type { DisplayPreferencesRepository } from "./ports/display-preferences-repository.js";
import type { AppointmentAuditRepository } from "./ports/appointment-audit-repository.js";
import type { FollowUpAuditRepository } from "./ports/follow-up-audit-repository.js";
import type { PlatformClinicRegistry } from "./ports/platform-clinic-registry.js";
import type { ClinicMedicalProfileRepository } from "./ports/clinic-medical-profile-repository.js";
import type { ClinicalScribeProviderRuntime } from "./application/clinical-scribe-provider-runtime.js";
import { registerAiDraftRoutes } from "./routes/ai-drafts.js";
import { registerBillingRoutes } from "./routes/billing.js";
import { registerClinicOpsDeviceRoutes } from "./routes/clinic-ops-devices.js";
import { registerTodayBoardRoutes } from "./routes/today-board.js";
import { registerInventoryReminderRoutes } from "./routes/inventory-reminders.js";
import { registerClinicAdminRoutes } from "./routes/clinic-admin.js";
import { registerClinicMedicalProfileRoutes } from "./routes/clinic-medical-profile.js";
import { registerPlatformAdminRoutes } from "./routes/platform-admin.js";
import { registerDiagnosisCatalogReleaseRoutes } from "./routes/diagnosis-catalog-releases.js";
import { registerDiagnosisMaterialDraftRoutes } from "./routes/diagnosis-material-drafts.js";
import type { DiagnosisMaterialDraftRepository } from "./ports/diagnosis-material-draft-repository.js";
import type {
  DiagnosisCatalogReleaseRepository,
  SourceUseReceiptProvider,
} from "./ports/diagnosis-catalog-release-repository.js";
import { registerClinicalNoteRoutes } from "./routes/clinical-notes.js";
import { DiagnosisCatalogFormalService } from "./application/diagnosis-catalog-formal-service.js";
import type { PhysicianCatalogCosignProvider } from "./ports/diagnosis-catalog-release-repository.js";
import { registerClinicalRecordRoutes } from "./routes/clinical-records.js";
import { registerClinicalScribeRoutes } from "./routes/clinical-scribe.js";
import { registerDoctorWorkspaceRoutes } from "./routes/doctor-workspace.js";
import { registerDrugCatalogRoutes } from "./routes/drug-catalog.js";
import { registerKnowledgeSourceRoutes } from "./routes/knowledge-sources.js";
import { registerKnowledgeReleaseRoutes } from "./routes/knowledge-releases.js";
import { registerKnowledgeClinicFormulaRoutes } from "./routes/knowledge-clinic-formulas.js";
import { registerKnowledgeDrugInstructionRoutes } from "./routes/knowledge-drug-instructions.js";
import { registerPlatformDrugReferenceRoutes } from "./routes/platform-drug-references.js";
import type { PlatformDrugReferenceStore } from "./ports/platform-drug-reference-store.js";
import { registerClinicPlatformSourceAdoptionRoutes } from "./routes/clinic-platform-source-adoptions.js";
import type { ClinicPlatformSourceAdoptionStore } from "./ports/clinic-platform-source-adoption-store.js";
import { registerKnowledgeRetrievalRoutes } from "./routes/knowledge-retrieval.js";
import { registerMedicationCandidateRoutes } from "./routes/medication-candidates.js";
import { registerEncounterRoutes } from "./routes/encounters.js";
import { registerInventoryBatchRoutes } from "./routes/inventory-batches.js";
import { registerInventoryStatusRoutes } from "./routes/inventory-status.js";
import { registerPatientRoutes } from "./routes/patients.js";
import { registerPrescriptionRoutes } from "./routes/prescriptions.js";
import { registerPrescriptionSafetyRoutes } from "./routes/prescription-safety.js";
import { registerDispenseRoutes } from "./routes/dispensing.js";
import { registerDispenseLabelRoutes } from "./routes/dispense-labels.js";
import { registerStockPostingRoutes } from "./routes/stock-posting.js";
import { registerStaffIdentityRoutes } from "./routes/staff-identity.js";
import { registerDisplayPreferencesRoutes } from "./routes/display-preferences.js";
import { registerInternalWorkspaceRoutes } from "./routes/internal-workspaces.js";
import { registerAppointmentRoutes } from "./routes/appointments.js";
import { registerFollowUpRoutes } from "./routes/follow-ups.js";
import type {
  AuthoritativeReconciliationVerifier,
  StopWriteLatchRepository,
} from "./ports/stop-write-latch-repository.js";
import type { StopWriteAuditRepository } from "./ports/stop-write-audit-repository.js";
import { registerStopWriteRoutes } from "./routes/stop-write.js";

const SERVICE_NAME = "clinic-integration";
const SERVICE_VERSION = "0.2.0";
const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export interface BuildAppOptions {
  logger?: FastifyServerOptions["logger"];
  clinicalGateway?: ClinicalGateway;
  clinicalRecordGateway?: ClinicalRecordGateway;
  clinicalAccessAuditRepository?: ClinicalAccessAuditRepository;
  clinicalRecordAuditRepository?: ClinicalRecordAuditRepository;
  clinicalAuditOperationKey?: string;
  clinicalWriteIntentRepository?: ClinicalWriteIntentRepository;
  clinicalScribeRepository?: ClinicalScribeRepository;
  clinicalScribeCaptureRepository?: ClinicalScribeCaptureRepository;
  clinicalScribeConsentMaterialProvider?: ClinicalScribeConsentMaterialProvider;
  providerSecretCustody?: ProviderSecretCustody;
  scribeConsentMaterialStore?: ScribeConsentMaterialStore;
  providerSecretWrappingKeyHex?: string;
  providerAllowedHosts?: readonly string[];
  providerTestEndpointsEnabled?: boolean;
  clinicalScribeAudioStorage?: ClinicalScribeAudioStorage;
  clinicalScribeTranscriptRepository?: ClinicalScribeTranscriptRepository;
  asrBatchTranscriptionProvider?: AsrBatchTranscriptionProvider;
  scribeNoteDraftGenerator?: ScribeNoteDraftGenerator;
  clinicalScribeProviderRuntime?: ClinicalScribeProviderRuntime;
  encounterNoteRepository?: EncounterNoteRepository;
  prescriptionDraftRepository?: PrescriptionDraftRepository;
  dispenseVerificationRepository?: DispenseVerificationRepository;
  stockPostingRepository?: StockPostingRepository;
  erpNextInventoryWriter?: ErpNextInventoryWriter;
  erpNextBillingWriter?: ErpNextBillingWriter;
  aiDraftRepository?: AiDraftRepository;
  aiDraftApplicationService?: AiDraftApplicationService;
  principalResolver?: PrincipalResolver;
  staffSessionBootstrapPrincipalResolver?: PrincipalResolver;
  verifiedIdentityResolver?: VerifiedIdentityResolver;
  authorizationService?: AuthorizationService;
  safetyRulePackProvider?: SafetyRulePackProvider;
  prescriptionSafetyAuditRepository?: PrescriptionSafetyAuditRepository;
  patientConfirmationGate?: PatientConfirmationGate;
  patientConfirmationAuditRepository?: PatientConfirmationAuditRepository;
  encounterAccessAuditRepository?: EncounterAccessAuditRepository;
  workspaceAccessAuditRepository?: WorkspaceAccessAuditRepository;
  drugCatalogReader?: DrugCatalogReader;
  clinicalDrugErpMappingRepository?: ClinicalDrugErpMappingRepository;
  knowledgeSourceCatalogRepository?: KnowledgeSourceCatalogRepository;
  platformKnowledgeSourceCatalogRepository?: PlatformKnowledgeSourceCatalogRepository;
  knowledgeReferenceCatalogRepository?: KnowledgeReferenceCatalogRepository;
  knowledgeRetrievalChunkRepository?: KnowledgeRetrievalChunkRepository;
  diagnosisCatalogReleaseRepository?: DiagnosisCatalogReleaseRepository;
  diagnosisMaterialDraftRepository?: DiagnosisMaterialDraftRepository;
  diagnosisSourceUseReceiptProvider?: SourceUseReceiptProvider;
  diagnosisPhysicianCatalogCosignProvider?: PhysicianCatalogCosignProvider;
  knowledgeEmbeddingProvider?: KnowledgeEmbeddingProvider;
  medicationCandidateProposer?: MedicationCandidateProposer;
  medicationCandidateRunRepository?: MedicationCandidateRunRepository;
  medicationCandidateAuditRepository?: MedicationCandidateAuditRepository;
  medicationCandidateApplyReceiptRepository?: MedicationCandidateApplyReceiptRepository;
  medicationCandidateApplyWriter?: MedicationCandidateApplyWriter;
  inventoryStatusReader?: InventoryStatusReader;
  erpNextInventoryReader?: ErpNextInventoryReader;
  inventoryReminderErpItemCodes?: readonly string[];
  inventoryReminderAuditRepository?: InventoryReminderAuditRepository;
  licensedDrugLeafletProvider?: LicensedDrugLeafletProvider;
  inventoryBatchNow?: () => Date;
  billingProvider?: BillingProvider;
  billingAuditRepository?: BillingAuditRepository;
  clinicOpsDeviceProvider?: ClinicOpsDeviceProvider;
  clinicOpsAuditRepository?: ClinicOpsAuditRepository;
  todayTaskBoardProvider?: TodayTaskBoardProvider;
  todayTaskBoardAuditRepository?: TodayTaskBoardAuditRepository;
  todayTaskProjectionRepository?: TodayTaskProjectionRepository;
  todayBoardRuntime?: "configured" | "unconfigured";
  clinicProfileReadPort?: ClinicProfileReadPort;
  staffRosterViewReader?: StaffRosterViewReader;
  workspaceCapabilityScopeReader?: WorkspaceCapabilityScopeReader;
  staffIdentityRepository?: StaffIdentityLifecycleRepository;
  identityOnboardingRepository?: IdentityOnboardingRepository;
  identityOnboardingBootstrapEnabled?: boolean;
  displayPreferencesRepository?: DisplayPreferencesRepository;
  appointmentAuditRepository?: AppointmentAuditRepository;
  appointmentModuleEnabled?: boolean;
  followUpAuditRepository?: FollowUpAuditRepository;
  followUpModuleEnabled?: boolean;
  mfaEncryptionKeyHex?: string;
  mfaEnforcementEnabled?: boolean;
  /** Trusted server clock override (tests); never derived from requests. */
  now?: () => Date;
  runtimeResolverMode?: string;
  protectedTrafficReady?: boolean;
  clinicErpHttpRuntime?: "configured" | "unconfigured";
  platformClinicRegistry?: PlatformClinicRegistry;
  clinicMedicalProfileRepository?: ClinicMedicalProfileRepository;
  stopWriteLatchRepository?: StopWriteLatchRepository;
  authoritativeReconciliationVerifier?: AuthoritativeReconciliationVerifier;
  stopWriteAuditRepository?: StopWriteAuditRepository;
  drugCatalogWriter?: DrugCatalogWriter;
  drugIntakeDraftStore?: DrugIntakeDraftStore;
  drugImportErpWriter?: ErpNextPurchaseReceiptWriter;
  platformDrugReferenceStore?: PlatformDrugReferenceStore;
  clinicPlatformSourceAdoptionStore?: ClinicPlatformSourceAdoptionStore;
}

function erpPlatformCheck(
  options: BuildAppOptions,
): "configured" | "unconfigured" {
  return options.erpNextInventoryWriter && options.erpNextBillingWriter
    ? "configured"
    : "unconfigured";
}

function clinicErpHttpCheck(
  options: BuildAppOptions,
): "configured" | "unconfigured" {
  return options.clinicErpHttpRuntime === "configured"
    ? "configured"
    : "unconfigured";
}

function clinicalWriteStoresCheck(
  options: BuildAppOptions,
): "configured" | "unconfigured" {
  return options.encounterNoteRepository &&
    options.prescriptionDraftRepository &&
    options.drugCatalogReader &&
    options.inventoryStatusReader
    ? "configured"
    : "unconfigured";
}

function patientConfirmationCheck(
  options: BuildAppOptions,
): "configured" | "unconfigured" {
  return options.patientConfirmationGate &&
    options.patientConfirmationAuditRepository
    ? "configured"
    : "unconfigured";
}

function todayBoardCheck(
  options: BuildAppOptions,
): "configured" | "unconfigured" {
  return options.todayBoardRuntime === "configured"
    ? "configured"
    : "unconfigured";
}

function requestIdFromHeader(header: string | string[] | undefined): string {
  if (typeof header === "string" && CORRELATION_ID_PATTERN.test(header)) {
    return header;
  }

  return randomUUID();
}

function resolveLogger(
  logger: FastifyServerOptions["logger"] | undefined,
): Exclude<FastifyServerOptions["logger"], undefined> {
  if (logger === true) {
    return createRedactingLoggerOptions();
  }
  return logger ?? false;
}

export function buildApp(options: BuildAppOptions = {}) {
  const logger = resolveLogger(options.logger);
  const app = Fastify({
    logger,
    genReqId: (request) =>
      requestIdFromHeader(request.headers["x-correlation-id"]),
  });
  const authorizationService =
    options.authorizationService ?? new DefaultAuthorizationService();
  const protectedTrafficReady =
    options.protectedTrafficReady ?? Boolean(options.principalResolver);

  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-correlation-id", request.id);
    return payload;
  });

  app.addHook("preHandler", async (request) => {
    if (!requiresOperationalClinic(request)) {
      return;
    }
    const tenantId = firstHeader(request.headers["x-tenant-id"]);
    const clinicId = firstHeader(request.headers["x-clinic-id"]);
    if (!tenantId || !clinicId) return;

    if (options.platformClinicRegistry) {
      const clinic = await options.platformClinicRegistry.find({
        tenantId,
        clinicId,
      });
      if (!clinic || clinic.status !== "ACTIVE") {
        throw new AppError(
          423,
          "CLINIC_NOT_OPERATIONAL",
          clinic?.status === "SUSPENDED"
            ? "诊所已停用，业务写入已阻断；仍可执行合规只读操作。"
            : "诊所尚未完成外部系统绑定与激活，业务写入已阻断。",
          false,
        );
      }
    }

    if (options.stopWriteLatchRepository) {
      try {
        const state = await options.stopWriteLatchRepository.getState({
          tenantId,
          clinicId,
        });
        if (state.mode === "STOP_WRITE") {
          throw new AppError(
            423,
            "RB_STOP_WRITE_LATCHED",
            "系统已触发停写熔断（RB-STOP-WRITE），全业务写入已锁定；请切换至纸质连续性模式（详见 docs/18-PAPER-CONTINUITY.md），只读查询不受影响。",
            false,
          );
        }
        if (state.mode === "READ_ONLY") {
          throw new AppError(
            423,
            "RB_READ_ONLY_RECONCILING",
            "系统处于恢复只读对账状态（READ_ONLY），常规业务写入已暂停；请在完成纸质单据补录与医生对账会签后解除锁定。",
            false,
          );
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(
          503,
          "STOP_WRITE_LATCH_ERROR",
          "停写熔断状态检查失败（Fail-Closed），业务写入已阻断。",
          false,
        );
      }
    } else if (process.env.NODE_ENV === "production") {
      throw new AppError(
        503,
        "STOP_WRITE_LATCH_UNCONFIGURED",
        "生产环境必须装配停写熔断仓储，未配置时业务写入阻断（Fail-Closed）。",
        false,
      );
    }
  });

  if (logger) {
    app.addHook("onRequest", async (request) => {
      emitOperationalLog(request.log, "info", "http.request.started", {
        service: SERVICE_NAME,
        correlation_id: request.id,
        request_id: request.id,
        method: request.method,
        route: request.routeOptions.url ?? request.url,
      });
    });
    app.addHook("onResponse", async (request, reply) => {
      emitOperationalLog(request.log, "info", "http.request.completed", {
        service: SERVICE_NAME,
        correlation_id: request.id,
        request_id: request.id,
        method: request.method,
        route: request.routeOptions.url ?? request.url,
        status_code: reply.statusCode,
      });
    });
  }

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof ZodError) {
      await reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: error.issues[0]?.message ?? "请求参数不正确。",
          correlationId: request.id,
          retryable: false,
        },
      });
      return;
    }

    if (error instanceof AppError) {
      const cause =
        error.cause !== undefined
          ? sanitizeUnexpectedError(error.cause)
          : undefined;
      const causeCode =
        error.cause &&
        typeof error.cause === "object" &&
        "code" in error.cause &&
        typeof error.cause.code === "string"
          ? error.cause.code
          : undefined;
      request.log.warn(
        {
          correlationId: request.id,
          errorCode: error.code,
          ...(cause
            ? { causeName: cause.errorName, causeMessage: cause.errorMessage }
            : {}),
          ...(causeCode ? { causeCode } : {}),
        },
        "Handled application error",
      );
      await reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          correlationId: request.id,
          retryable: error.retryable,
        },
      });
      return;
    }

    const unexpectedError = sanitizeUnexpectedError(error);
    request.log.error(
      {
        correlationId: request.id,
        errorName: unexpectedError.errorName,
        errorMessage: unexpectedError.errorMessage,
      },
      "Unhandled request error",
    );
    await reply.status(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "服务暂时无法完成请求。",
        correlationId: request.id,
        retryable: false,
      },
    });
  });

  app.get("/health/live", async (request) => ({
    service: SERVICE_NAME,
    status: "ok" as const,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString(),
    correlationId: request.id,
  }));

  app.get("/health/ready", async (request, reply) => {
    if (!options.clinicalGateway || !protectedTrafficReady) {
      return reply.status(503).send({
        service: SERVICE_NAME,
        status: "not_ready",
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        correlationId: request.id,
        checks: {
          clinicalPlatform: options.clinicalGateway
            ? "configured"
            : "unconfigured",
          identityRuntime: protectedTrafficReady
            ? "ok"
            : (options.runtimeResolverMode ?? "disabled"),
          erpPlatform: erpPlatformCheck(options),
          clinicErpHttp: clinicErpHttpCheck(options),
          clinicalWriteStores: clinicalWriteStoresCheck(options),
          patientConfirmation: patientConfirmationCheck(options),
          todayBoard: todayBoardCheck(options),
        },
      });
    }

    try {
      await options.clinicalGateway.checkReady();
      return {
        service: SERVICE_NAME,
        status: "ok" as const,
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        correlationId: request.id,
        checks: {
          clinicalPlatform: "ok" as const,
          identityRuntime: options.runtimeResolverMode ?? "test_injected",
          erpPlatform: erpPlatformCheck(options),
          clinicErpHttp: clinicErpHttpCheck(options),
          clinicalWriteStores: clinicalWriteStoresCheck(options),
          patientConfirmation: patientConfirmationCheck(options),
          todayBoard: todayBoardCheck(options),
        },
      };
    } catch {
      return reply.status(503).send({
        service: SERVICE_NAME,
        status: "not_ready",
        version: SERVICE_VERSION,
        timestamp: new Date().toISOString(),
        correlationId: request.id,
        checks: {
          clinicalPlatform: "unavailable",
          identityRuntime: options.runtimeResolverMode ?? "unknown",
          erpPlatform: erpPlatformCheck(options),
          clinicErpHttp: clinicErpHttpCheck(options),
          clinicalWriteStores: clinicalWriteStoresCheck(options),
          patientConfirmation: patientConfirmationCheck(options),
          todayBoard: todayBoardCheck(options),
        },
      });
    }
  });

  registerPatientRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.patientConfirmationGate
      ? { patientConfirmationGate: options.patientConfirmationGate }
      : {}),
    ...(options.patientConfirmationAuditRepository
      ? {
          patientConfirmationAuditRepository:
            options.patientConfirmationAuditRepository,
        }
      : {}),
    authorizationService,
  });
  registerEncounterRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.clinicalRecordGateway
      ? { clinicalRecordGateway: options.clinicalRecordGateway }
      : {}),
    ...(options.clinicalWriteIntentRepository
      ? { clinicalWriteIntentRepository: options.clinicalWriteIntentRepository }
      : {}),
    ...(options.encounterNoteRepository
      ? { encounterNoteRepository: options.encounterNoteRepository }
      : {}),
    ...(options.prescriptionDraftRepository
      ? { prescriptionDraftRepository: options.prescriptionDraftRepository }
      : {}),
    ...(options.billingProvider
      ? { billingProvider: options.billingProvider }
      : {}),
    ...(options.dispenseVerificationRepository
      ? {
          dispenseVerificationRepository:
            options.dispenseVerificationRepository,
        }
      : {}),
    ...(options.stockPostingRepository
      ? { stockPostingRepository: options.stockPostingRepository }
      : {}),
    ...(options.patientConfirmationGate
      ? { patientConfirmationGate: options.patientConfirmationGate }
      : {}),
    ...(options.patientConfirmationAuditRepository
      ? {
          patientConfirmationAuditRepository:
            options.patientConfirmationAuditRepository,
        }
      : {}),
    ...(options.encounterAccessAuditRepository
      ? {
          encounterAccessAuditRepository:
            options.encounterAccessAuditRepository,
        }
      : {}),
    ...(options.todayTaskProjectionRepository
      ? {
          todayTaskProjectionRepository: options.todayTaskProjectionRepository,
        }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerClinicalNoteRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.encounterNoteRepository
      ? { encounterNoteRepository: options.encounterNoteRepository }
      : {}),
    ...(options.clinicalRecordAuditRepository
      ? { clinicalRecordAuditRepository: options.clinicalRecordAuditRepository }
      : {}),
    ...(options.clinicalAuditOperationKey
      ? { clinicalAuditOperationKey: options.clinicalAuditOperationKey }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.todayTaskProjectionRepository
      ? {
          todayTaskProjectionRepository: options.todayTaskProjectionRepository,
        }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  const diagnosisCatalogFormalService =
    options.diagnosisCatalogReleaseRepository
      ? new DiagnosisCatalogFormalService(
          options.diagnosisCatalogReleaseRepository,
          options.diagnosisSourceUseReceiptProvider,
          options.diagnosisPhysicianCatalogCosignProvider,
          options.clinicMedicalProfileRepository,
        )
      : undefined;
  registerClinicalRecordRoutes(app, {
    ...(diagnosisCatalogFormalService ? { diagnosisCatalogFormalService } : {}),
    ...(options.clinicalRecordGateway
      ? { clinicalRecordGateway: options.clinicalRecordGateway }
      : {}),
    ...(options.clinicalAccessAuditRepository
      ? {
          clinicalAccessAuditRepository: options.clinicalAccessAuditRepository,
        }
      : {}),
    ...(options.clinicalWriteIntentRepository
      ? { clinicalWriteIntentRepository: options.clinicalWriteIntentRepository }
      : {}),
    ...(options.clinicMedicalProfileRepository
      ? {
          clinicMedicalProfileRepository:
            options.clinicMedicalProfileRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerClinicalScribeRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.clinicalScribeRepository
      ? { clinicalScribeRepository: options.clinicalScribeRepository }
      : {}),
    ...(options.clinicalScribeCaptureRepository
      ? {
          clinicalScribeCaptureRepository:
            options.clinicalScribeCaptureRepository,
        }
      : {}),
    ...(options.clinicalScribeConsentMaterialProvider
      ? {
          clinicalScribeConsentMaterialProvider:
            options.clinicalScribeConsentMaterialProvider,
        }
      : {}),
    ...(options.providerSecretCustody
      ? { providerSecretCustody: options.providerSecretCustody }
      : {}),
    ...(options.clinicalScribeAudioStorage
      ? { clinicalScribeAudioStorage: options.clinicalScribeAudioStorage }
      : {}),
    ...(options.clinicalScribeTranscriptRepository
      ? {
          clinicalScribeTranscriptRepository:
            options.clinicalScribeTranscriptRepository,
        }
      : {}),
    ...(options.asrBatchTranscriptionProvider
      ? {
          asrBatchTranscriptionProvider: options.asrBatchTranscriptionProvider,
        }
      : {}),
    ...(options.scribeNoteDraftGenerator
      ? { scribeNoteDraftGenerator: options.scribeNoteDraftGenerator }
      : {}),
    ...(options.clinicalScribeProviderRuntime
      ? {
          clinicalScribeProviderRuntime: options.clinicalScribeProviderRuntime,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerAiDraftRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.encounterNoteRepository
      ? { encounterNoteRepository: options.encounterNoteRepository }
      : {}),
    ...(options.aiDraftRepository
      ? { aiDraftRepository: options.aiDraftRepository }
      : {}),
    ...(options.aiDraftApplicationService
      ? { aiDraftApplicationService: options.aiDraftApplicationService }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerDrugCatalogRoutes(app, {
    ...(options.drugCatalogReader
      ? { drugCatalogReader: options.drugCatalogReader }
      : {}),
    ...(options.clinicalDrugErpMappingRepository
      ? {
          clinicalDrugErpMappingRepository:
            options.clinicalDrugErpMappingRepository,
        }
      : {}),
    ...(options.drugCatalogWriter
      ? { drugCatalogWriter: options.drugCatalogWriter }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerKnowledgeSourceRoutes(app, {
    ...(options.knowledgeSourceCatalogRepository
      ? {
          knowledgeSourceCatalogRepository:
            options.knowledgeSourceCatalogRepository,
        }
      : {}),
    ...(options.platformKnowledgeSourceCatalogRepository
      ? {
          platformKnowledgeSourceCatalogRepository:
            options.platformKnowledgeSourceCatalogRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerKnowledgeReleaseRoutes(app, {
    ...(options.knowledgeReferenceCatalogRepository
      ? {
          knowledgeReferenceCatalogRepository:
            options.knowledgeReferenceCatalogRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerKnowledgeDrugInstructionRoutes(app, {
    ...(options.knowledgeReferenceCatalogRepository
      ? {
          knowledgeReferenceCatalogRepository:
            options.knowledgeReferenceCatalogRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerPlatformDrugReferenceRoutes(app, {
    ...(options.platformDrugReferenceStore
      ? { platformDrugReferenceStore: options.platformDrugReferenceStore }
      : {}),
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerClinicPlatformSourceAdoptionRoutes(app, {
    ...(options.clinicPlatformSourceAdoptionStore
      ? {
          clinicPlatformSourceAdoptionStore:
            options.clinicPlatformSourceAdoptionStore,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerKnowledgeClinicFormulaRoutes(app, {
    ...(options.knowledgeReferenceCatalogRepository
      ? {
          knowledgeReferenceCatalogRepository:
            options.knowledgeReferenceCatalogRepository,
        }
      : {}),
    ...(options.clinicMedicalProfileRepository
      ? {
          clinicMedicalProfileRepository:
            options.clinicMedicalProfileRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerKnowledgeRetrievalRoutes(app, {
    ...(options.knowledgeReferenceCatalogRepository
      ? {
          knowledgeReferenceCatalogRepository:
            options.knowledgeReferenceCatalogRepository,
        }
      : {}),
    ...(options.knowledgeRetrievalChunkRepository
      ? {
          knowledgeRetrievalChunkRepository:
            options.knowledgeRetrievalChunkRepository,
        }
      : {}),
    ...(options.knowledgeEmbeddingProvider
      ? { knowledgeEmbeddingProvider: options.knowledgeEmbeddingProvider }
      : {}),
    ...(options.clinicMedicalProfileRepository
      ? {
          clinicMedicalProfileRepository:
            options.clinicMedicalProfileRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerMedicationCandidateRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.clinicalRecordGateway
      ? { clinicalRecordGateway: options.clinicalRecordGateway }
      : {}),
    ...(options.clinicProfileReadPort
      ? { clinicProfileReadPort: options.clinicProfileReadPort }
      : {}),
    ...(options.clinicMedicalProfileRepository
      ? {
          clinicMedicalProfileRepository:
            options.clinicMedicalProfileRepository,
        }
      : {}),
    ...(options.clinicPlatformSourceAdoptionStore
      ? {
          clinicPlatformSourceAdoptionStore:
            options.clinicPlatformSourceAdoptionStore,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.safetyRulePackProvider
      ? { safetyRulePackProvider: options.safetyRulePackProvider }
      : {}),
    ...(options.knowledgeReferenceCatalogRepository
      ? {
          knowledgeReferenceCatalogRepository:
            options.knowledgeReferenceCatalogRepository,
        }
      : {}),
    ...(options.knowledgeRetrievalChunkRepository
      ? {
          knowledgeRetrievalChunkRepository:
            options.knowledgeRetrievalChunkRepository,
        }
      : {}),
    ...(options.knowledgeEmbeddingProvider
      ? { knowledgeEmbeddingProvider: options.knowledgeEmbeddingProvider }
      : {}),
    ...(options.medicationCandidateProposer
      ? {
          medicationCandidateProposer: options.medicationCandidateProposer,
        }
      : {}),
    ...(options.medicationCandidateRunRepository
      ? {
          medicationCandidateRunRepository:
            options.medicationCandidateRunRepository,
        }
      : {}),
    ...(options.medicationCandidateAuditRepository
      ? {
          medicationCandidateAuditRepository:
            options.medicationCandidateAuditRepository,
        }
      : {}),
    ...(options.medicationCandidateApplyReceiptRepository
      ? {
          medicationCandidateApplyReceiptRepository:
            options.medicationCandidateApplyReceiptRepository,
        }
      : {}),
    ...(options.medicationCandidateApplyWriter
      ? {
          medicationCandidateApplyWriter:
            options.medicationCandidateApplyWriter,
        }
      : {}),
    ...(options.prescriptionDraftRepository
      ? { prescriptionDraftRepository: options.prescriptionDraftRepository }
      : {}),
    ...(options.drugCatalogReader
      ? { drugCatalogReader: options.drugCatalogReader }
      : {}),
    ...(options.now ? { now: options.now } : {}),
  });
  registerPrescriptionSafetyRoutes(app, {
    ...(options.safetyRulePackProvider
      ? { safetyRulePackProvider: options.safetyRulePackProvider }
      : {}),
    ...(options.prescriptionSafetyAuditRepository
      ? {
          prescriptionSafetyAuditRepository:
            options.prescriptionSafetyAuditRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerPrescriptionRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.prescriptionDraftRepository
      ? { prescriptionDraftRepository: options.prescriptionDraftRepository }
      : {}),
    ...(options.encounterNoteRepository
      ? { encounterNoteRepository: options.encounterNoteRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.clinicalRecordAuditRepository
      ? {
          clinicalRecordAuditRepository: options.clinicalRecordAuditRepository,
        }
      : {}),
    ...(options.clinicalAuditOperationKey
      ? { clinicalAuditOperationKey: options.clinicalAuditOperationKey }
      : {}),
    ...(options.safetyRulePackProvider
      ? { safetyRulePackProvider: options.safetyRulePackProvider }
      : {}),
    ...(options.prescriptionSafetyAuditRepository
      ? {
          prescriptionSafetyAuditRepository:
            options.prescriptionSafetyAuditRepository,
        }
      : {}),
    ...(options.clinicProfileReadPort
      ? { clinicProfileReadPort: options.clinicProfileReadPort }
      : {}),
    ...(options.clinicalRecordGateway
      ? { clinicalRecordGateway: options.clinicalRecordGateway }
      : {}),
    ...(options.drugCatalogReader
      ? { drugCatalogReader: options.drugCatalogReader }
      : {}),
    ...(options.todayTaskProjectionRepository
      ? {
          todayTaskProjectionRepository: options.todayTaskProjectionRepository,
        }
      : {}),
    ...(options.now ? { now: options.now } : {}),
  });
  registerInventoryStatusRoutes(app, {
    ...(options.drugCatalogReader
      ? { drugCatalogReader: options.drugCatalogReader }
      : {}),
    ...(options.inventoryStatusReader
      ? { inventoryStatusReader: options.inventoryStatusReader }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerInventoryBatchRoutes(app, {
    ...(options.erpNextInventoryReader
      ? { erpNextInventoryReader: options.erpNextInventoryReader }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.clinicProfileReadPort
      ? { clinicProfileReadPort: options.clinicProfileReadPort }
      : {}),
    ...(options.inventoryBatchNow ? { now: options.inventoryBatchNow } : {}),
    authorizationService,
  });
  registerDispenseRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.prescriptionDraftRepository
      ? { prescriptionDraftRepository: options.prescriptionDraftRepository }
      : {}),
    ...(options.dispenseVerificationRepository
      ? {
          dispenseVerificationRepository:
            options.dispenseVerificationRepository,
        }
      : {}),
    ...(options.erpNextInventoryReader
      ? { erpNextInventoryReader: options.erpNextInventoryReader }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.clinicalRecordAuditRepository
      ? {
          clinicalRecordAuditRepository: options.clinicalRecordAuditRepository,
        }
      : {}),
    ...(options.clinicalAuditOperationKey
      ? { clinicalAuditOperationKey: options.clinicalAuditOperationKey }
      : {}),
    ...(options.clinicProfileReadPort
      ? { clinicProfileReadPort: options.clinicProfileReadPort }
      : {}),
    ...(options.clinicalDrugErpMappingRepository
      ? {
          clinicalDrugErpMappingRepository:
            options.clinicalDrugErpMappingRepository,
        }
      : {}),
    ...(options.todayTaskProjectionRepository
      ? {
          todayTaskProjectionRepository: options.todayTaskProjectionRepository,
        }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.inventoryBatchNow ? { now: options.inventoryBatchNow } : {}),
  });
  registerStockPostingRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.prescriptionDraftRepository
      ? { prescriptionDraftRepository: options.prescriptionDraftRepository }
      : {}),
    ...(options.dispenseVerificationRepository
      ? {
          dispenseVerificationRepository:
            options.dispenseVerificationRepository,
        }
      : {}),
    ...(options.stockPostingRepository
      ? { stockPostingRepository: options.stockPostingRepository }
      : {}),
    ...(options.erpNextInventoryReader
      ? { erpNextInventoryReader: options.erpNextInventoryReader }
      : {}),
    ...(options.erpNextInventoryWriter
      ? { erpNextInventoryWriter: options.erpNextInventoryWriter }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.clinicalRecordAuditRepository
      ? {
          clinicalRecordAuditRepository: options.clinicalRecordAuditRepository,
        }
      : {}),
    ...(options.clinicalAuditOperationKey
      ? { clinicalAuditOperationKey: options.clinicalAuditOperationKey }
      : {}),
    ...(options.clinicProfileReadPort
      ? { clinicProfileReadPort: options.clinicProfileReadPort }
      : {}),
    ...(options.inventoryBatchNow ? { now: options.inventoryBatchNow } : {}),
  });
  registerDispenseLabelRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.prescriptionDraftRepository
      ? { prescriptionDraftRepository: options.prescriptionDraftRepository }
      : {}),
    ...(options.dispenseVerificationRepository
      ? {
          dispenseVerificationRepository:
            options.dispenseVerificationRepository,
        }
      : {}),
    ...(options.stockPostingRepository
      ? { stockPostingRepository: options.stockPostingRepository }
      : {}),
    ...(options.erpNextInventoryReader
      ? { erpNextInventoryReader: options.erpNextInventoryReader }
      : {}),
    ...(options.licensedDrugLeafletProvider
      ? {
          licensedDrugLeafletProvider: options.licensedDrugLeafletProvider,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.clinicalRecordAuditRepository
      ? {
          clinicalRecordAuditRepository: options.clinicalRecordAuditRepository,
        }
      : {}),
    ...(options.clinicalAuditOperationKey
      ? { clinicalAuditOperationKey: options.clinicalAuditOperationKey }
      : {}),
    ...(options.clinicProfileReadPort
      ? { clinicProfileReadPort: options.clinicProfileReadPort }
      : {}),
    ...(options.inventoryBatchNow ? { now: options.inventoryBatchNow } : {}),
  });
  registerBillingRoutes(app, {
    ...(options.billingProvider
      ? { billingProvider: options.billingProvider }
      : {}),
    ...(options.billingAuditRepository
      ? { billingAuditRepository: options.billingAuditRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.todayTaskProjectionRepository
      ? {
          todayTaskProjectionRepository: options.todayTaskProjectionRepository,
        }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerClinicOpsDeviceRoutes(app, {
    ...(options.clinicOpsDeviceProvider
      ? { clinicOpsDeviceProvider: options.clinicOpsDeviceProvider }
      : {}),
    ...(options.clinicOpsAuditRepository
      ? { clinicOpsAuditRepository: options.clinicOpsAuditRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerTodayBoardRoutes(app, {
    ...(options.todayTaskBoardProvider
      ? { todayTaskBoardProvider: options.todayTaskBoardProvider }
      : {}),
    ...(options.todayTaskBoardAuditRepository
      ? {
          todayTaskBoardAuditRepository: options.todayTaskBoardAuditRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerInventoryReminderRoutes(app, {
    ...(options.erpNextInventoryReader
      ? { erpNextInventoryReader: options.erpNextInventoryReader }
      : {}),
    ...(options.inventoryReminderErpItemCodes
      ? {
          inventoryReminderErpItemCodes: options.inventoryReminderErpItemCodes,
        }
      : {}),
    ...(options.inventoryReminderAuditRepository
      ? {
          inventoryReminderAuditRepository:
            options.inventoryReminderAuditRepository,
        }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    authorizationService,
  });
  registerClinicAdminRoutes(app, {
    ...(options.erpNextInventoryReader
      ? { erpNextInventoryReader: options.erpNextInventoryReader }
      : {}),
    ...(options.clinicProfileReadPort
      ? { clinicProfileReadPort: options.clinicProfileReadPort }
      : {}),
    ...(options.staffRosterViewReader
      ? { staffRosterViewReader: options.staffRosterViewReader }
      : {}),
    ...(options.workspaceCapabilityScopeReader
      ? {
          workspaceCapabilityScopeReader:
            options.workspaceCapabilityScopeReader,
        }
      : {}),
    ...(options.providerSecretCustody
      ? { providerSecretCustody: options.providerSecretCustody }
      : {}),
    ...(options.scribeConsentMaterialStore
      ? { scribeConsentMaterialStore: options.scribeConsentMaterialStore }
      : {}),
    ...(options.providerSecretWrappingKeyHex
      ? { providerSecretWrappingKeyHex: options.providerSecretWrappingKeyHex }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.drugCatalogReader
      ? { drugCatalogReader: options.drugCatalogReader }
      : {}),
    ...(options.clinicalDrugErpMappingRepository
      ? {
          clinicalDrugErpMappingRepository:
            options.clinicalDrugErpMappingRepository,
        }
      : {}),
    ...(options.drugCatalogWriter
      ? { drugCatalogWriter: options.drugCatalogWriter }
      : {}),
    ...(options.drugIntakeDraftStore
      ? { drugIntakeDraftStore: options.drugIntakeDraftStore }
      : {}),
    ...(options.drugImportErpWriter
      ? { drugImportErpWriter: options.drugImportErpWriter }
      : {}),
    authorizationService,
  });
  registerDiagnosisCatalogReleaseRoutes(app, {
    ...(diagnosisCatalogFormalService ? { diagnosisCatalogFormalService } : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.diagnosisCatalogReleaseRepository
      ? {
          diagnosisCatalogReleaseRepository:
            options.diagnosisCatalogReleaseRepository,
        }
      : {}),
    ...(options.diagnosisSourceUseReceiptProvider
      ? {
          diagnosisSourceUseReceiptProvider:
            options.diagnosisSourceUseReceiptProvider,
        }
      : {}),
    authorizationService,
  });
  registerDiagnosisMaterialDraftRoutes(app, {
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.diagnosisMaterialDraftRepository
      ? {
          diagnosisMaterialDraftRepository:
            options.diagnosisMaterialDraftRepository,
        }
      : {}),
    authorizationService,
  });
  registerPlatformAdminRoutes(app, {
    ...(options.providerSecretCustody
      ? { providerSecretCustody: options.providerSecretCustody }
      : {}),
    ...(options.providerSecretWrappingKeyHex
      ? { providerSecretWrappingKeyHex: options.providerSecretWrappingKeyHex }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.platformClinicRegistry
      ? { platformClinicRegistry: options.platformClinicRegistry }
      : {}),
    ...(options.providerAllowedHosts
      ? { providerAllowedHosts: options.providerAllowedHosts }
      : {}),
    ...(options.providerTestEndpointsEnabled
      ? { providerTestEndpointsEnabled: true }
      : {}),
    authorizationService,
  });
  registerClinicMedicalProfileRoutes(app, {
    ...(options.clinicMedicalProfileRepository
      ? {
          clinicMedicalProfileRepository:
            options.clinicMedicalProfileRepository,
        }
      : {}),
    ...(options.platformClinicRegistry
      ? { platformClinicRegistry: options.platformClinicRegistry }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerDoctorWorkspaceRoutes(app, {
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.encounterNoteRepository
      ? { encounterNoteRepository: options.encounterNoteRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.workspaceAccessAuditRepository
      ? {
          workspaceAccessAuditRepository:
            options.workspaceAccessAuditRepository,
        }
      : {}),
    ...(options.patientConfirmationGate
      ? { patientConfirmationGate: options.patientConfirmationGate }
      : {}),
  });
  registerStaffIdentityRoutes(app, {
    ...(options.staffIdentityRepository
      ? { staffIdentityRepository: options.staffIdentityRepository }
      : {}),
    ...(options.identityOnboardingRepository
      ? { identityOnboardingRepository: options.identityOnboardingRepository }
      : {}),
    identityOnboardingBootstrapEnabled:
      options.identityOnboardingBootstrapEnabled ?? false,
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    ...(options.staffSessionBootstrapPrincipalResolver
      ? {
          staffSessionBootstrapPrincipalResolver:
            options.staffSessionBootstrapPrincipalResolver,
        }
      : {}),
    ...(options.verifiedIdentityResolver
      ? { verifiedIdentityResolver: options.verifiedIdentityResolver }
      : {}),
    authorizationService,
    ...(options.mfaEncryptionKeyHex
      ? { mfaEncryptionKeyHex: options.mfaEncryptionKeyHex }
      : {}),
    mfaEnforcementEnabled: options.mfaEnforcementEnabled ?? false,
    ...(options.now ? { now: options.now } : {}),
  });
  registerDisplayPreferencesRoutes(app, {
    ...(options.displayPreferencesRepository
      ? { displayPreferencesRepository: options.displayPreferencesRepository }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.now ? { now: options.now } : {}),
  });
  registerAppointmentRoutes(app, {
    enabled: options.appointmentModuleEnabled ?? false,
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.patientConfirmationGate
      ? { patientConfirmationGate: options.patientConfirmationGate }
      : {}),
    ...(options.patientConfirmationAuditRepository
      ? {
          patientConfirmationAuditRepository:
            options.patientConfirmationAuditRepository,
        }
      : {}),
    ...(options.appointmentAuditRepository
      ? { appointmentAuditRepository: options.appointmentAuditRepository }
      : {}),
    ...(options.now ? { now: options.now } : {}),
  });
  registerFollowUpRoutes(app, {
    enabled: options.followUpModuleEnabled ?? false,
    ...(options.clinicalGateway
      ? { clinicalGateway: options.clinicalGateway }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.followUpAuditRepository
      ? { auditRepository: options.followUpAuditRepository }
      : {}),
    ...(options.now ? { now: options.now } : {}),
  });
  registerInternalWorkspaceRoutes(app, {
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
  });
  registerStopWriteRoutes(app, {
    ...(options.stopWriteLatchRepository
      ? { stopWriteLatchRepository: options.stopWriteLatchRepository }
      : {}),
    ...(options.stopWriteAuditRepository
      ? { stopWriteAuditRepository: options.stopWriteAuditRepository }
      : {}),
    ...(options.authoritativeReconciliationVerifier
      ? { authoritativeVerifier: options.authoritativeReconciliationVerifier }
      : {}),
    ...(options.principalResolver
      ? { principalResolver: options.principalResolver }
      : {}),
    authorizationService,
    ...(options.now ? { now: options.now } : {}),
  });

  return app;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function requiresOperationalClinic(request: {
  method: string;
  url: string;
  body?: unknown;
}): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  if (
    request.url.startsWith("/v1/platform-admin/") ||
    request.url.startsWith("/v1/staff-identity/sessions") ||
    request.url.startsWith("/v1/staff-identity/mfa/") ||
    request.url === "/v1/staff-identity/clinics/onboard" ||
    request.url.endsWith("/delete-audio") ||
    request.url.startsWith("/v1/ops/stop-write/") ||
    request.url.startsWith("/v1/ops/paper-reconciliation/")
  ) {
    return false;
  }
  if (
    request.url.includes("/clinical-scribe/") &&
    request.url.endsWith("/actions") &&
    typeof request.body === "object" &&
    request.body !== null &&
    ["STOP", "WITHDRAW_CONSENT"].includes(
      String((request.body as Record<string, unknown>).action),
    )
  ) {
    return false;
  }
  return true;
}
