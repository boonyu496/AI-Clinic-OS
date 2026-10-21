import { randomUUID } from "node:crypto";
import { FilePhysicianCatalogCosignProvider } from "./adapters/diagnosis-code-catalog/physician-cosign-file.js";
import { FileSourceUseReceiptProvider } from "./adapters/diagnosis-code-catalog/source-use-receipt-file.js";
import { ErpNextRestDrugImportWriter } from "./adapters/erpnext/erpnext-rest-drug-import-writer.js";
import { PurchaseDrugIntakeStore } from "./database/purchase-drug-intake-store.js";
import { Pool } from "pg";
import { DeepSeekProviderAdapter } from "./adapters/deepseek/deepseek-provider-adapter.js";
import { createMedplumClinicalGateway } from "./adapters/medplum/medplum-clinical-gateway.js";
import { AiDraftApplicationService } from "./application/ai-draft-application-service.js";
import { ClinicalScribeApplicationService } from "./application/clinical-scribe-application-service.js";
import { ClinicalWriteReconciler } from "./application/clinical-write-reconciler.js";
import { FixedDevelopmentPrincipalResolver } from "./adapters/construction/fixed-principal-resolver.js";
import { IdentityDomainPrincipalResolver } from "./adapters/construction/identity-domain-principal-resolver.js";
import { ImplicitWorkspaceCapabilityScopeReader } from "./adapters/construction/implicit-workspace-capability-scope-reader.js";
import { CookieResumePrincipalResolver } from "./adapters/construction/cookie-resume-principal-resolver.js";
import { StaffIdentityPolicyPrincipalResolver } from "./adapters/construction/staff-identity-policy-principal-resolver.js";
import { UnconfiguredBillingProvider } from "./adapters/construction/unconfigured-billing-provider.js";
import { UnconfiguredClinicOpsDeviceProvider } from "./adapters/construction/unconfigured-clinic-ops-device-provider.js";
import { UnconfiguredTodayTaskBoardProvider } from "./adapters/construction/unconfigured-today-task-board-provider.js";
import { UnconfiguredClinicProfileReadPort } from "./adapters/construction/unconfigured-clinic-profile-read-port.js";
import { OidcVerifiedIdentityResolver } from "./adapters/oidc/oidc-verified-identity-resolver.js";
import { buildApp } from "./app.js";
import { parseEnvironment } from "./config.js";
import {
  resolveErpNextCredentialPair,
  resolveErpNextRestRuntime,
} from "./erpnext-runtime.js";
import { createMedplumErpFormalPaperEvidenceReader } from "./adapters/stop-write/medplum-erp-formal-paper-evidence-reader.js";
import { resolveClinicErpHttpRuntime } from "./clinic-erp-http-runtime.js";
import { resolveClinicalWriteRuntime } from "./clinical-write-runtime.js";
import { resolvePatientConfirmationRuntime } from "./patient-confirmation-runtime.js";
import { tryListFollowUpOverlay } from "./application/today-task-follow-up-overlay.js";
import { resolveTodayBoardRuntime } from "./today-board-runtime.js";
import { BillingProviderReconciliationGateway } from "./adapters/today-board/billing-reconciliation-gateway.js";
import { PostgresAiDraftRepository } from "./database/ai-draft-repository.js";
import { PostgresSqlDatabase } from "./database/encounter-note-repository.js";
import { PostgresDiagnosisMaterialDraftRepository } from "./database/diagnosis-material-draft-repository.js";
import { PostgresPlatformDrugReferenceStore } from "./database/platform-drug-reference-store.js";
import { LocalSafetyRulePackProvider } from "./adapters/safety/local-safety-rule-pack-provider.js";
import { loadSignedClinicP0CoreRulePack } from "./adapters/safety/signed-clinic-rule-pack-loader.js";
import { clinicP0CoreV1ContentHash } from "./adapters/safety/clinic-p0-core-rule-pack.js";
import { KnowledgeBasedMedicationCandidateProposer } from "./adapters/medication-candidates/knowledge-based-medication-candidate-proposer.js";
import { PostgresMedicationCandidateStore } from "./database/medication-candidate-store.js";
import { PostgresPrescriptionSafetyAuditRepository } from "./database/prescription-safety-audit-repository.js";
import { PostgresEncounterAccessAuditRepository } from "./database/encounter-access-audit-repository.js";
import { PostgresClinicalAccessAuditRepository } from "./database/clinical-access-audit-repository.js";
import { PostgresClinicalRecordAuditRepository } from "./database/clinical-record-audit-repository.js";
import { PostgresClinicalWriteIntentRepository } from "./database/clinical-write-intent-repository.js";
import { PostgresWorkspaceAccessAuditRepository } from "./database/workspace-access-audit-repository.js";
import { PostgresIdentityDomainRepository } from "./database/identity-domain-repository.js";
import { PostgresProviderSecretCustody } from "./database/provider-secret-custody.js";
import { PostgresScribeConsentMaterialStore } from "./database/scribe-consent-material-store.js";
import { PostgresStaffIdentityLifecycleRepository } from "./database/staff-identity-lifecycle-repository.js";
import { PostgresIdentityOnboardingRepository } from "./database/identity-onboarding-repository.js";
import { PostgresDisplayPreferencesRepository } from "./database/display-preferences-repository.js";
import { PostgresAppointmentAuditRepository } from "./database/appointment-audit-repository.js";
import { PostgresFollowUpAuditRepository } from "./database/follow-up-audit-repository.js";
import { PostgresInventoryReminderAuditRepository } from "./database/inventory-reminder-audit-repository.js";
import { AuditedPrincipalResolver } from "./adapters/construction/audited-principal-resolver.js";
import { selectRuntimeResolver } from "./runtime-resolver-selection.js";
import { PostgresPlatformClinicRegistry } from "./database/platform-clinic-registry.js";
import { PostgresClinicMedicalProfileRepository } from "./database/clinic-medical-profile-repository.js";
import { PostgresClinicalScribeRepository } from "./database/clinical-scribe-repository.js";
import { PostgresClinicalScribeCaptureRepository } from "./database/clinical-scribe-capture-repository.js";
import { PostgresClinicalScribeTranscriptRepository } from "./database/clinical-scribe-transcript-repository.js";
import { PostgresClinicalScribeAudioStorage } from "./database/clinical-scribe-audio-storage.js";
import { CustodiedClinicalScribeProviderRuntime } from "./application/clinical-scribe-provider-runtime.js";
import { CustodiedStructuredAiProvider } from "./application/custodied-structured-ai-provider.js";
import {
  PostgresStopWriteRepository,
  PostgresStopWriteAuditRepository,
} from "./database/stop-write-repository.js";
import { DefaultAuthoritativeReconciliationVerifier } from "./adapters/stop-write/default-authoritative-reconciliation-verifier.js";
import { LocalDrugCatalogWriter } from "./database/local-drug-catalog-writer.js";

const environment = parseEnvironment(process.env);
const clinicalGateway =
  environment.MEDPLUM_BASE_URL &&
  environment.MEDPLUM_CLIENT_ID &&
  environment.MEDPLUM_CLIENT_SECRET
    ? createMedplumClinicalGateway({
        baseUrl: environment.MEDPLUM_BASE_URL,
        clientId: environment.MEDPLUM_CLIENT_ID,
        clientSecret: environment.MEDPLUM_CLIENT_SECRET,
        patientNumberSystem: environment.MEDPLUM_PATIENT_NUMBER_SYSTEM,
      })
    : undefined;

const databaseDependencies = environment.DATABASE_URL
  ? (() => {
      const pool = new Pool({ connectionString: environment.DATABASE_URL });
      return { pool, database: new PostgresSqlDatabase(pool) };
    })()
  : undefined;

// 认证/登录审计仓储只依赖数据库连接；无论开发还是生产模式，
// 只要数据库可用就装配，使认证事件始终可审计。
const workspaceAccessAuditRepository = databaseDependencies
  ? new PostgresWorkspaceAccessAuditRepository(databaseDependencies.database)
  : undefined;
const staffIdentityRepository = databaseDependencies
  ? new PostgresStaffIdentityLifecycleRepository(databaseDependencies.database)
  : undefined;
const identityOnboardingRepository = databaseDependencies
  ? new PostgresIdentityOnboardingRepository(databaseDependencies.database)
  : undefined;
const displayPreferencesRepository = databaseDependencies
  ? new PostgresDisplayPreferencesRepository(databaseDependencies.database)
  : undefined;
const appointmentAuditRepository = databaseDependencies
  ? new PostgresAppointmentAuditRepository(databaseDependencies.database)
  : undefined;
const followUpAuditRepository = databaseDependencies
  ? new PostgresFollowUpAuditRepository(databaseDependencies.database)
  : undefined;
const inventoryReminderAuditRepository = databaseDependencies
  ? new PostgresInventoryReminderAuditRepository(databaseDependencies.database)
  : undefined;
const stopWriteLatchRepository = databaseDependencies
  ? new PostgresStopWriteRepository(databaseDependencies.database)
  : undefined;
const stopWriteAuditRepository = databaseDependencies
  ? new PostgresStopWriteAuditRepository(databaseDependencies.database)
  : undefined;
const productionIdentityDomainRepository = databaseDependencies
  ? new PostgresIdentityDomainRepository(databaseDependencies.database)
  : undefined;
const providerSecretCustody = databaseDependencies
  ? new PostgresProviderSecretCustody(databaseDependencies.database)
  : undefined;
const scribeConsentMaterialStore = databaseDependencies
  ? new PostgresScribeConsentMaterialStore(databaseDependencies.database)
  : undefined;
const platformClinicRegistry = databaseDependencies
  ? new PostgresPlatformClinicRegistry(databaseDependencies.database)
  : undefined;
const clinicMedicalProfileRepository = databaseDependencies
  ? new PostgresClinicMedicalProfileRepository(databaseDependencies.database)
  : undefined;
const drugImportErpWriter = resolveDrugImportWriter();
const drugCatalogWriter = databaseDependencies
  ? new LocalDrugCatalogWriter(
      databaseDependencies.database,
      drugImportErpWriter,
    )
  : undefined;
function resolveDrugImportWriter() {
  const credentials = resolveErpNextCredentialPair(environment, "inventory");
  if (
    !credentials ||
    !environment.ERPNEXT_BASE_URL ||
    !environment.ERPNEXT_SITE_HOST ||
    !environment.ERPNEXT_COMPANY ||
    !environment.ERPNEXT_WAREHOUSE ||
    !environment.CLINIC_ERP_TENANT_ID ||
    !environment.CLINIC_ERP_CLINIC_ID ||
    !environment.CLINIC_TIMEZONE
  )
    return undefined;
  return new ErpNextRestDrugImportWriter({
    baseUrl: environment.ERPNEXT_BASE_URL,
    siteHost: environment.ERPNEXT_SITE_HOST,
    ...credentials,
    company: environment.ERPNEXT_COMPANY,
    warehouseCode: environment.ERPNEXT_WAREHOUSE,
    timezone: environment.CLINIC_TIMEZONE,
    scope: {
      tenantId: environment.CLINIC_ERP_TENANT_ID,
      clinicId: environment.CLINIC_ERP_CLINIC_ID,
    },
    timeoutMs: environment.ERPNEXT_TIMEOUT_MS,
  });
}
const clinicalScribeRepository = databaseDependencies
  ? new PostgresClinicalScribeRepository(databaseDependencies.database)
  : undefined;
const clinicalScribeCaptureRepository =
  databaseDependencies && environment.SCRIBE_AUDIO_ENCRYPTION_KEY_HEX
    ? new PostgresClinicalScribeCaptureRepository(
        databaseDependencies.database,
        environment.SCRIBE_AUDIO_ENCRYPTION_KEY_HEX,
      )
    : undefined;
const clinicalScribeTranscriptRepository = databaseDependencies
  ? new PostgresClinicalScribeTranscriptRepository(
      databaseDependencies.database,
    )
  : undefined;
const clinicalScribeAudioStorage =
  databaseDependencies && environment.SCRIBE_AUDIO_ENCRYPTION_KEY_HEX
    ? new PostgresClinicalScribeAudioStorage(
        databaseDependencies.database,
        environment.SCRIBE_AUDIO_ENCRYPTION_KEY_HEX,
      )
    : undefined;
const clinicalScribeProviderRuntime =
  providerSecretCustody &&
  clinicalScribeAudioStorage &&
  environment.PROVIDER_SECRET_ENCRYPTION_KEY_HEX
    ? new CustodiedClinicalScribeProviderRuntime({
        custody: providerSecretCustody,
        audioStorage: clinicalScribeAudioStorage,
        wrappingKeyHex: environment.PROVIDER_SECRET_ENCRYPTION_KEY_HEX,
        timeoutMs: environment.AI_PROVIDER_TIMEOUT_MS,
        endpointPolicy: {
          allowedCustomHosts: environment.SCRIBE_PROVIDER_ALLOWED_HOSTS,
          allowTestHosts: environment.SCRIBE_PROVIDER_TEST_ENDPOINTS_ENABLED,
        },
      })
    : undefined;
const clinicalScribeRetentionService =
  clinicalGateway &&
  clinicalScribeRepository &&
  clinicalScribeAudioStorage &&
  clinicalScribeCaptureRepository
    ? new ClinicalScribeApplicationService({
        clinicalGateway,
        repository: clinicalScribeRepository,
        audioStorage: clinicalScribeAudioStorage,
        captureRepository: clinicalScribeCaptureRepository,
      })
    : undefined;

const encounterAccessAuditRepository = databaseDependencies
  ? new PostgresEncounterAccessAuditRepository(databaseDependencies.database)
  : undefined;

const clinicalAccessAuditRepository = databaseDependencies
  ? new PostgresClinicalAccessAuditRepository(databaseDependencies.database)
  : undefined;

const clinicalWriteIntentRepository = databaseDependencies
  ? new PostgresClinicalWriteIntentRepository(databaseDependencies.database)
  : undefined;

const clinicalRecordAuditRepository = databaseDependencies
  ? new PostgresClinicalRecordAuditRepository(databaseDependencies.database)
  : undefined;

const prescriptionSafetyAuditRepository = databaseDependencies
  ? new PostgresPrescriptionSafetyAuditRepository(databaseDependencies.database)
  : undefined;

const medicationCandidateStore = databaseDependencies
  ? new PostgresMedicationCandidateStore(databaseDependencies.database)
  : undefined;
const medicationCandidateProposer =
  new KnowledgeBasedMedicationCandidateProposer();

const safetyRulePackProvider = new LocalSafetyRulePackProvider(
  loadSignedClinicP0CoreRulePack({
    expectedContentHash: clinicP0CoreV1ContentHash,
  }),
);

const clinicalWriteRuntime = resolveClinicalWriteRuntime({
  ...(databaseDependencies ? { database: databaseDependencies.database } : {}),
});

const patientConfirmationRuntime = resolvePatientConfirmationRuntime({
  ...(databaseDependencies ? { database: databaseDependencies.database } : {}),
});

const constructionNoteDependencies =
  environment.DEVELOPMENT_CLINICAL_WRITES &&
  databaseDependencies &&
  environment.DEVELOPMENT_CLINICIAN_ID &&
  environment.DEVELOPMENT_TENANT_ID &&
  environment.DEVELOPMENT_CLINIC_ID
    ? {
        principalResolver: new FixedDevelopmentPrincipalResolver(
          environment.DEVELOPMENT_CLINICIAN_ID,
          environment.DEVELOPMENT_TENANT_ID,
          environment.DEVELOPMENT_CLINIC_ID,
        ),
      }
    : undefined;

const aiDraftRepository =
  clinicalWriteRuntime && databaseDependencies
    ? new PostgresAiDraftRepository(
        databaseDependencies.database,
        clinicalWriteRuntime.encounterNoteRepository,
      )
    : undefined;
const syntheticAiProvider =
  environment.AI_SYNTHETIC_PROVIDER_ENABLED && environment.DEEPSEEK_API_KEY
    ? new DeepSeekProviderAdapter({
        apiKey: environment.DEEPSEEK_API_KEY,
        baseUrl: environment.DEEPSEEK_BASE_URL,
        timeoutMs: environment.AI_PROVIDER_TIMEOUT_MS,
      })
    : undefined;
const custodiedAiProvider =
  providerSecretCustody && environment.PROVIDER_SECRET_ENCRYPTION_KEY_HEX
    ? new CustodiedStructuredAiProvider({
        custody: providerSecretCustody,
        wrappingKeyHex: environment.PROVIDER_SECRET_ENCRYPTION_KEY_HEX,
        timeoutMs: environment.AI_PROVIDER_TIMEOUT_MS,
        endpointPolicy: {
          allowedCustomHosts: environment.SCRIBE_PROVIDER_ALLOWED_HOSTS,
          allowTestHosts: environment.SCRIBE_PROVIDER_TEST_ENDPOINTS_ENABLED,
        },
      })
    : undefined;
const aiDraftApplicationService =
  aiDraftRepository && (syntheticAiProvider || custodiedAiProvider)
    ? new AiDraftApplicationService({
        repository: aiDraftRepository,
        atomicApplyPort: aiDraftRepository,
        ...(syntheticAiProvider
          ? {
              provider: syntheticAiProvider,
              model: environment.DEEPSEEK_MODEL,
            }
          : {
              resolveProvider: (input) => custodiedAiProvider!.resolve(input),
            }),
      })
    : undefined;

const billingProvider = new UnconfiguredBillingProvider();
const clinicOpsDeviceProvider = new UnconfiguredClinicOpsDeviceProvider();
const unconfiguredTodayTaskBoardProvider =
  new UnconfiguredTodayTaskBoardProvider();
const followUpOverlayGateway = clinicalGateway;
const erpNextRuntime = resolveErpNextRestRuntime(environment);
const formalBillingCredentials = resolveErpNextCredentialPair(
  environment,
  "billing",
);
const formalInventoryCredentials = resolveErpNextCredentialPair(
  environment,
  "inventory",
);
const formalEvidenceReader = createMedplumErpFormalPaperEvidenceReader({
  ...(environment.MEDPLUM_BASE_URL &&
  environment.MEDPLUM_CLIENT_ID &&
  environment.MEDPLUM_CLIENT_SECRET
    ? {
        medplum: {
          baseUrl: environment.MEDPLUM_BASE_URL,
          clientId: environment.MEDPLUM_CLIENT_ID,
          clientSecret: environment.MEDPLUM_CLIENT_SECRET,
        },
      }
    : {}),
  ...(environment.ERPNEXT_BASE_URL &&
  environment.ERPNEXT_SITE_HOST &&
  formalBillingCredentials &&
  formalInventoryCredentials
    ? {
        erp: {
          baseUrl: environment.ERPNEXT_BASE_URL,
          siteHost: environment.ERPNEXT_SITE_HOST,
          billingAuthorization: `token ${formalBillingCredentials.apiKey}:${formalBillingCredentials.apiSecret}`,
          inventoryAuthorization: `token ${formalInventoryCredentials.apiKey}:${formalInventoryCredentials.apiSecret}`,
        },
      }
    : {}),
});
const clinicErpHttpRuntime = resolveClinicErpHttpRuntime({
  environment,
  ...(databaseDependencies ? { database: databaseDependencies.database } : {}),
});
const clinicProfileReadPort =
  clinicErpHttpRuntime?.clinicProfileReadPort ??
  new UnconfiguredClinicProfileReadPort();

const effectiveBillingProvider =
  clinicErpHttpRuntime?.billingProvider ?? billingProvider;
const reconciliationGateway = new BillingProviderReconciliationGateway(
  effectiveBillingProvider,
);

const todayBoardRuntime = resolveTodayBoardRuntime({
  ...(databaseDependencies ? { database: databaseDependencies.database } : {}),
  reconciliationGateway,
  ...(environment.FOLLOW_UP_MODULE_ENABLED
    ? {
        extraOpenTasks: (context, businessDate) =>
          tryListFollowUpOverlay({
            ...(followUpOverlayGateway
              ? { gateway: followUpOverlayGateway }
              : {}),
            context,
            businessDate,
          }),
      }
    : {}),
});

const productionVerifiedIdentityResolver =
  environment.OIDC_ISSUER && environment.OIDC_AUDIENCE
    ? new OidcVerifiedIdentityResolver({
        issuer: environment.OIDC_ISSUER,
        audience: environment.OIDC_AUDIENCE,
      })
    : undefined;

const productionPrincipalResolver =
  productionVerifiedIdentityResolver && productionIdentityDomainRepository
    ? new IdentityDomainPrincipalResolver(
        productionVerifiedIdentityResolver,
        productionIdentityDomainRepository,
      )
    : undefined;

const runtimeSelection = selectRuntimeResolver({
  environment,
  developmentResolverFactory: () => {
    if (!constructionNoteDependencies) {
      throw new Error("Development resolver dependencies are unavailable.");
    }
    return constructionNoteDependencies.principalResolver;
  },
  ...(productionPrincipalResolver
    ? {
        productionResolverFactory: () => productionPrincipalResolver,
      }
    : {}),
});

// 认证成功必须写入审计：组合根用审计装饰器包装运行时解析器；
// 审计仓储不可用时生产受保护流量保持 fail-closed（不就绪）。
const authenticatedResolver =
  runtimeSelection.principalResolver &&
  staffIdentityRepository &&
  productionIdentityDomainRepository
    ? new CookieResumePrincipalResolver(
        runtimeSelection.principalResolver,
        staffIdentityRepository,
        productionIdentityDomainRepository,
        { mfaEnforcementEnabled: environment.MFA_ENFORCEMENT_ENABLED },
      )
    : runtimeSelection.principalResolver;

const staffPolicyPrincipalResolver =
  authenticatedResolver && staffIdentityRepository
    ? new StaffIdentityPolicyPrincipalResolver(
        authenticatedResolver,
        staffIdentityRepository,
        { mfaEnforcementEnabled: environment.MFA_ENFORCEMENT_ENABLED },
      )
    : authenticatedResolver;
const principalResolver =
  staffPolicyPrincipalResolver && workspaceAccessAuditRepository
    ? new AuditedPrincipalResolver(
        staffPolicyPrincipalResolver,
        workspaceAccessAuditRepository,
      )
    : staffPolicyPrincipalResolver;
const staffSessionBootstrapPrincipalResolver =
  runtimeSelection.principalResolver && workspaceAccessAuditRepository
    ? new AuditedPrincipalResolver(
        runtimeSelection.principalResolver,
        workspaceAccessAuditRepository,
      )
    : runtimeSelection.principalResolver;

const authoritativeReconciliationVerifier =
  new DefaultAuthoritativeReconciliationVerifier({
    ...(formalEvidenceReader ? { formalEvidenceReader } : {}),
    ...(clinicalGateway ? { clinicalGateway } : {}),
    ...(clinicalWriteRuntime?.prescriptionDraftRepository
      ? {
          prescriptionDraftRepository:
            clinicalWriteRuntime.prescriptionDraftRepository,
        }
      : {}),
    ...(effectiveBillingProvider
      ? { billingProvider: effectiveBillingProvider }
      : {}),
    ...(clinicErpHttpRuntime?.dispenseVerificationRepository
      ? {
          dispenseVerificationRepository:
            clinicErpHttpRuntime.dispenseVerificationRepository,
        }
      : {}),
    ...(clinicErpHttpRuntime?.stockPostingRepository
      ? {
          stockPostingRepository: clinicErpHttpRuntime.stockPostingRepository,
        }
      : {}),
  });

const app = buildApp({
  logger: true,
  appointmentModuleEnabled: environment.APPOINTMENT_MODULE_ENABLED,
  followUpModuleEnabled: environment.FOLLOW_UP_MODULE_ENABLED,
  ...(clinicalGateway ? { clinicalGateway } : {}),
  ...(clinicalGateway ? { clinicalRecordGateway: clinicalGateway } : {}),
  runtimeResolverMode: runtimeSelection.mode,
  protectedTrafficReady:
    runtimeSelection.protectedTrafficReady &&
    Boolean(workspaceAccessAuditRepository) &&
    Boolean(staffIdentityRepository),
  billingProvider: clinicErpHttpRuntime?.billingProvider ?? billingProvider,
  clinicOpsDeviceProvider,
  todayTaskBoardProvider:
    todayBoardRuntime?.todayTaskBoardProvider ??
    unconfiguredTodayTaskBoardProvider,
  clinicProfileReadPort,
  workspaceCapabilityScopeReader: new ImplicitWorkspaceCapabilityScopeReader(),
  ...(erpNextRuntime
    ? {
        erpNextInventoryWriter: erpNextRuntime.inventoryWriter,
        erpNextBillingWriter: erpNextRuntime.billingWriter,
      }
    : {}),
  ...(clinicErpHttpRuntime
    ? {
        billingAuditRepository: clinicErpHttpRuntime.billingAuditRepository,
        stockPostingRepository: clinicErpHttpRuntime.stockPostingRepository,
        erpNextInventoryReader: clinicErpHttpRuntime.erpNextInventoryReader,
        dispenseVerificationRepository:
          clinicErpHttpRuntime.dispenseVerificationRepository,
        clinicErpHttpRuntime: "configured" as const,
      }
    : {}),
  ...(todayBoardRuntime
    ? {
        todayTaskBoardAuditRepository:
          todayBoardRuntime.todayTaskBoardAuditRepository,
        todayTaskProjectionRepository:
          todayBoardRuntime.todayTaskProjectionRepository,
        todayBoardRuntime: "configured" as const,
      }
    : {}),
  ...(principalResolver ? { principalResolver } : {}),
  ...(staffSessionBootstrapPrincipalResolver
    ? { staffSessionBootstrapPrincipalResolver }
    : {}),
  ...(productionVerifiedIdentityResolver
    ? { verifiedIdentityResolver: productionVerifiedIdentityResolver }
    : {}),
  ...(staffIdentityRepository ? { staffIdentityRepository } : {}),
  ...(identityOnboardingRepository ? { identityOnboardingRepository } : {}),
  identityOnboardingBootstrapEnabled:
    environment.IDENTITY_ONBOARDING_BOOTSTRAP_ENABLED,
  ...(displayPreferencesRepository ? { displayPreferencesRepository } : {}),
  ...(appointmentAuditRepository ? { appointmentAuditRepository } : {}),
  ...(followUpAuditRepository ? { followUpAuditRepository } : {}),
  ...(inventoryReminderAuditRepository
    ? { inventoryReminderAuditRepository }
    : {}),
  inventoryReminderErpItemCodes: environment.INVENTORY_REMINDER_ERP_ITEM_CODES,
  ...(environment.MFA_ENCRYPTION_KEY_HEX
    ? { mfaEncryptionKeyHex: environment.MFA_ENCRYPTION_KEY_HEX }
    : {}),
  ...(environment.PROVIDER_SECRET_ENCRYPTION_KEY_HEX
    ? {
        providerSecretWrappingKeyHex:
          environment.PROVIDER_SECRET_ENCRYPTION_KEY_HEX,
      }
    : {}),
  providerAllowedHosts: environment.SCRIBE_PROVIDER_ALLOWED_HOSTS,
  providerTestEndpointsEnabled:
    environment.SCRIBE_PROVIDER_TEST_ENDPOINTS_ENABLED,
  ...(providerSecretCustody ? { providerSecretCustody } : {}),
  ...(platformClinicRegistry ? { platformClinicRegistry } : {}),
  ...(clinicMedicalProfileRepository ? { clinicMedicalProfileRepository } : {}),
  ...(scribeConsentMaterialStore
    ? {
        scribeConsentMaterialStore,
        clinicalScribeConsentMaterialProvider: scribeConsentMaterialStore,
      }
    : {}),
  ...(clinicalScribeRepository ? { clinicalScribeRepository } : {}),
  ...(clinicalScribeCaptureRepository
    ? { clinicalScribeCaptureRepository }
    : {}),
  ...(clinicalScribeTranscriptRepository
    ? { clinicalScribeTranscriptRepository }
    : {}),
  ...(clinicalScribeAudioStorage ? { clinicalScribeAudioStorage } : {}),
  ...(clinicalScribeProviderRuntime ? { clinicalScribeProviderRuntime } : {}),
  mfaEnforcementEnabled: environment.MFA_ENFORCEMENT_ENABLED,
  ...(workspaceAccessAuditRepository ? { workspaceAccessAuditRepository } : {}),
  ...(encounterAccessAuditRepository ? { encounterAccessAuditRepository } : {}),
  ...(clinicalAccessAuditRepository ? { clinicalAccessAuditRepository } : {}),
  ...(clinicalRecordAuditRepository ? { clinicalRecordAuditRepository } : {}),
  ...(prescriptionSafetyAuditRepository
    ? { prescriptionSafetyAuditRepository }
    : {}),
  ...(medicationCandidateStore
    ? {
        medicationCandidateAuditRepository: medicationCandidateStore,
        medicationCandidateRunRepository: medicationCandidateStore,
        medicationCandidateApplyReceiptRepository: medicationCandidateStore,
        medicationCandidateApplyWriter: medicationCandidateStore,
      }
    : {}),
  medicationCandidateProposer,
  safetyRulePackProvider,
  clinicalAuditOperationKey:
    process.env.CLINICAL_AUDIT_OPERATION_KEY ||
    "managed-clinical-audit-operation-key",
  ...(clinicalWriteIntentRepository ? { clinicalWriteIntentRepository } : {}),
  ...(databaseDependencies
    ? {
        diagnosisMaterialDraftRepository:
          new PostgresDiagnosisMaterialDraftRepository(
            databaseDependencies.database,
          ),
        platformDrugReferenceStore: new PostgresPlatformDrugReferenceStore(
          databaseDependencies.database,
        ),
      }
    : {}),
  ...(clinicalWriteRuntime
    ? {
        encounterNoteRepository: clinicalWriteRuntime.encounterNoteRepository,
        prescriptionDraftRepository:
          clinicalWriteRuntime.prescriptionDraftRepository,
        drugCatalogReader: clinicalWriteRuntime.drugCatalogReader,
        inventoryStatusReader: clinicalWriteRuntime.inventoryStatusReader,
        clinicalDrugErpMappingRepository:
          clinicalWriteRuntime.clinicalDrugErpMappingRepository,
        knowledgeSourceCatalogRepository:
          clinicalWriteRuntime.knowledgeSourceCatalogRepository,
        platformKnowledgeSourceCatalogRepository:
          clinicalWriteRuntime.platformKnowledgeSourceCatalogRepository,
        clinicPlatformSourceAdoptionStore:
          clinicalWriteRuntime.clinicPlatformSourceAdoptionStore,
        knowledgeReferenceCatalogRepository:
          clinicalWriteRuntime.knowledgeReferenceCatalogRepository,
        knowledgeRetrievalChunkRepository:
          clinicalWriteRuntime.knowledgeRetrievalChunkRepository,
        diagnosisCatalogReleaseRepository:
          clinicalWriteRuntime.diagnosisCatalogReleaseRepository,
        ...(process.env.DIAGNOSIS_PHYSICIAN_COSIGN_FILE ||
        process.env.DIAGNOSIS_PHYSICIAN_COSIGN_SHA256
          ? {
              diagnosisPhysicianCatalogCosignProvider:
                new FilePhysicianCatalogCosignProvider(
                  process.env.DIAGNOSIS_PHYSICIAN_COSIGN_FILE ?? "",
                  process.env.DIAGNOSIS_PHYSICIAN_COSIGN_SHA256 ?? "",
                ),
            }
          : {}),
        // A partial/bad configuration blocks catalog approval on use, never manual care startup.
        ...(process.env.DIAGNOSIS_SOURCE_USE_RECEIPT_FILE ||
        process.env.DIAGNOSIS_SOURCE_USE_RECEIPT_SHA256
          ? {
              diagnosisSourceUseReceiptProvider:
                new FileSourceUseReceiptProvider(
                  process.env.DIAGNOSIS_SOURCE_USE_RECEIPT_FILE ?? "",
                  process.env.DIAGNOSIS_SOURCE_USE_RECEIPT_SHA256 ?? "",
                ),
            }
          : {}),
      }
    : {}),
  ...(patientConfirmationRuntime
    ? {
        patientConfirmationGate:
          patientConfirmationRuntime.patientConfirmationGate,
        patientConfirmationAuditRepository:
          patientConfirmationRuntime.patientConfirmationAuditRepository,
      }
    : {}),
  ...(aiDraftRepository ? { aiDraftRepository } : {}),
  ...(aiDraftApplicationService ? { aiDraftApplicationService } : {}),
  ...(stopWriteLatchRepository ? { stopWriteLatchRepository } : {}),
  ...(stopWriteAuditRepository ? { stopWriteAuditRepository } : {}),
  ...(drugCatalogWriter
    ? {
        drugCatalogWriter,
        drugIntakeDraftStore:
          drugImportErpWriter && databaseDependencies
            ? new PurchaseDrugIntakeStore(
                drugCatalogWriter,
                databaseDependencies.database,
                drugImportErpWriter,
              )
            : drugCatalogWriter,
        ...(drugImportErpWriter ? { drugImportErpWriter } : {}),
      }
    : {}),
  authoritativeReconciliationVerifier,
});

const clinicalWriteReconciler =
  clinicalGateway && clinicalWriteIntentRepository
    ? new ClinicalWriteReconciler(
        clinicalGateway,
        clinicalWriteIntentRepository,
      )
    : undefined;
let reconciliationTimer: ReturnType<typeof setInterval> | undefined;
let reconciliationRunning = false;
let scribeRetentionTimer: ReturnType<typeof setInterval> | undefined;
let scribeRetentionRunning = false;

async function reconcileClinicalWrites(): Promise<void> {
  if (!clinicalWriteReconciler || reconciliationRunning) return;
  reconciliationRunning = true;
  const correlationId = randomUUID();
  try {
    const result =
      await clinicalWriteReconciler.reconcileOutstanding(correlationId);
    if (result.reconciled > 0 || result.failed > 0) {
      app.log[result.failed > 0 ? "warn" : "info"](
        {
          correlationId,
          examined: result.examined,
          reconciled: result.reconciled,
          failed: result.failed,
        },
        "Clinical write reconciliation completed",
      );
    }
  } catch {
    app.log.error(
      {
        correlationId,
        errorCode: "CLINICAL_WRITE_RECONCILIATION_FAILED",
      },
      "Clinical write reconciliation failed",
    );
  } finally {
    reconciliationRunning = false;
  }
}

if (clinicalWriteReconciler) {
  app.addHook("onReady", async () => {
    void reconcileClinicalWrites();
    reconciliationTimer = setInterval(() => {
      void reconcileClinicalWrites();
    }, 30_000);
    reconciliationTimer.unref();
  });
}

async function reconcileClinicalScribeRetention(): Promise<void> {
  if (!clinicalScribeRetentionService || scribeRetentionRunning) return;
  scribeRetentionRunning = true;
  const correlationId = randomUUID();
  try {
    const result = await clinicalScribeRetentionService.deleteExpiredSessions({
      correlationId,
      limit: 50,
    });
    if (result.claimed > 0 || result.pending > 0) {
      app.log[result.pending > 0 ? "warn" : "info"](
        { correlationId, ...result },
        "Clinical scribe retention reconciliation completed",
      );
    }
  } catch {
    app.log.error(
      {
        correlationId,
        errorCode: "CLINICAL_SCRIBE_RETENTION_RECONCILIATION_FAILED",
      },
      "Clinical scribe retention reconciliation failed",
    );
  } finally {
    scribeRetentionRunning = false;
  }
}

if (clinicalScribeRetentionService) {
  app.addHook("onReady", async () => {
    void reconcileClinicalScribeRetention();
    scribeRetentionTimer = setInterval(() => {
      void reconcileClinicalScribeRetention();
    }, 5 * 60_000);
    scribeRetentionTimer.unref();
  });
}

if (databaseDependencies) {
  app.addHook("onClose", async () => {
    if (reconciliationTimer) clearInterval(reconciliationTimer);
    if (scribeRetentionTimer) clearInterval(scribeRetentionTimer);
    await databaseDependencies.pool.end();
  });
}

try {
  await app.listen({
    host: environment.INTEGRATION_HOST,
    port: environment.INTEGRATION_PORT,
  });
} catch (error) {
  app.log.error(error, "Integration service failed to start");
  process.exitCode = 1;
}
