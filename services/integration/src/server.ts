import { Pool } from "pg";
import { DeepSeekProviderAdapter } from "./adapters/deepseek/deepseek-provider-adapter.js";
import { createMedplumClinicalGateway } from "./adapters/medplum/medplum-clinical-gateway.js";
import { AiDraftApplicationService } from "./application/ai-draft-application-service.js";
import { FixedDevelopmentPrincipalResolver } from "./adapters/construction/fixed-principal-resolver.js";
import { ImplicitWorkspaceCapabilityScopeReader } from "./adapters/construction/implicit-workspace-capability-scope-reader.js";
import { UnconfiguredBillingProvider } from "./adapters/construction/unconfigured-billing-provider.js";
import { UnconfiguredClinicProfileReadPort } from "./adapters/construction/unconfigured-clinic-profile-read-port.js";
import { buildApp } from "./app.js";
import { parseEnvironment } from "./config.js";
import { PostgresAiDraftRepository } from "./database/ai-draft-repository.js";
import {
  PostgresEncounterNoteRepository,
  PostgresSqlDatabase,
} from "./database/encounter-note-repository.js";
import { LocalDrugCatalogProvider } from "./database/local-drug-catalog-provider.js";
import { LocalInventoryStatusProvider } from "./database/local-inventory-status-provider.js";
import { PostgresWorkspaceAccessAuditRepository } from "./database/workspace-access-audit-repository.js";
import { PostgresClinicalRecordAuditRepository } from "./database/clinical-record-audit-repository.js";
import { PostgresIdentityDomainRepository } from "./database/identity-domain-repository.js";
import { PostgresStaffIdentityLifecycleRepository } from "./database/staff-identity-lifecycle-repository.js";
import { PostgresDisplayPreferencesRepository } from "./database/display-preferences-repository.js";
import { AuditedPrincipalResolver } from "./adapters/construction/audited-principal-resolver.js";
import { StaffIdentityPolicyPrincipalResolver } from "./adapters/construction/staff-identity-policy-principal-resolver.js";
import { createProductionIdentityRuntime } from "./adapters/construction/production-principal-resolver-construction.js";
import { selectRuntimeResolver } from "./runtime-resolver-selection.js";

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
const clinicalRecordAuditRepository = databaseDependencies
  ? new PostgresClinicalRecordAuditRepository(databaseDependencies.database)
  : undefined;
const staffIdentityRepository = databaseDependencies
  ? new PostgresStaffIdentityLifecycleRepository(databaseDependencies.database)
  : undefined;
const displayPreferencesRepository = databaseDependencies
  ? new PostgresDisplayPreferencesRepository(databaseDependencies.database)
  : undefined;
const productionIdentityDomainRepository = databaseDependencies
  ? new PostgresIdentityDomainRepository(databaseDependencies.database)
  : undefined;

const constructionNoteDependencies =
  environment.DEVELOPMENT_CLINICAL_WRITES &&
  databaseDependencies &&
  environment.DEVELOPMENT_CLINICIAN_ID &&
  environment.DEVELOPMENT_TENANT_ID &&
  environment.DEVELOPMENT_CLINIC_ID
    ? (() => {
        const { database } = databaseDependencies;
        return {
          encounterNoteRepository: new PostgresEncounterNoteRepository(
            database,
          ),
          principalResolver: new FixedDevelopmentPrincipalResolver(
            environment.DEVELOPMENT_CLINICIAN_ID,
            environment.DEVELOPMENT_TENANT_ID,
            environment.DEVELOPMENT_CLINIC_ID,
          ),
          drugCatalogReader: new LocalDrugCatalogProvider(database),
          inventoryStatusReader: new LocalInventoryStatusProvider(database),
        };
      })()
    : undefined;

const aiDraftDependencies =
  constructionNoteDependencies &&
  databaseDependencies &&
  environment.AI_SYNTHETIC_PROVIDER_ENABLED &&
  environment.DEEPSEEK_API_KEY
    ? (() => {
        const repository = new PostgresAiDraftRepository(
          databaseDependencies.database,
          constructionNoteDependencies.encounterNoteRepository,
        );
        const provider = new DeepSeekProviderAdapter({
          apiKey: environment.DEEPSEEK_API_KEY,
          baseUrl: environment.DEEPSEEK_BASE_URL,
          timeoutMs: environment.AI_PROVIDER_TIMEOUT_MS,
        });
        return {
          repository,
          applicationService: new AiDraftApplicationService({
            provider,
            repository,
            atomicApplyPort: repository,
            model: environment.DEEPSEEK_MODEL,
          }),
        };
      })()
    : undefined;

const billingProvider = new UnconfiguredBillingProvider();

const productionIdentityRuntime =
  environment.OIDC_ISSUER &&
  environment.OIDC_AUDIENCE &&
  productionIdentityDomainRepository
    ? createProductionIdentityRuntime({
        oidc: {
          issuer: environment.OIDC_ISSUER,
          audience: environment.OIDC_AUDIENCE,
        },
        identityDomainRepository: productionIdentityDomainRepository,
      })
    : undefined;

const runtimeSelection = selectRuntimeResolver({
  environment,
  developmentResolverFactory: () => {
    if (!constructionNoteDependencies) {
      throw new Error("Development resolver dependencies are unavailable.");
    }
    return constructionNoteDependencies.principalResolver;
  },
  ...(productionIdentityRuntime
    ? {
        productionResolverFactory: () =>
          productionIdentityRuntime.principalResolver,
      }
    : {}),
});

// 认证成功必须写入审计：组合根用审计装饰器包装运行时解析器；
// 审计仓储不可用时生产受保护流量保持 fail-closed（不就绪）。
const staffPolicyPrincipalResolver =
  runtimeSelection.principalResolver && staffIdentityRepository
    ? new StaffIdentityPolicyPrincipalResolver(
        runtimeSelection.principalResolver,
        staffIdentityRepository,
        { mfaEnforcementEnabled: environment.MFA_ENFORCEMENT_ENABLED },
      )
    : runtimeSelection.principalResolver;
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

const app = buildApp({
  logger: true,
  ...(clinicalGateway ? { clinicalGateway } : {}),
  runtimeResolverMode: runtimeSelection.mode,
  protectedTrafficReady:
    runtimeSelection.protectedTrafficReady &&
    Boolean(workspaceAccessAuditRepository) &&
    Boolean(staffIdentityRepository),
  billingProvider,
  clinicProfileReadPort: new UnconfiguredClinicProfileReadPort(),
  workspaceCapabilityScopeReader: new ImplicitWorkspaceCapabilityScopeReader(),
  ...(principalResolver ? { principalResolver } : {}),
  ...(staffSessionBootstrapPrincipalResolver
    ? { staffSessionBootstrapPrincipalResolver }
    : {}),
  ...(productionIdentityRuntime
    ? {
        verifiedIdentityResolver:
          productionIdentityRuntime.verifiedIdentityResolver,
      }
    : {}),
  ...(staffIdentityRepository ? { staffIdentityRepository } : {}),
  ...(displayPreferencesRepository ? { displayPreferencesRepository } : {}),
  ...(environment.MFA_ENCRYPTION_KEY_HEX
    ? { mfaEncryptionKeyHex: environment.MFA_ENCRYPTION_KEY_HEX }
    : {}),
  ...(workspaceAccessAuditRepository ? { workspaceAccessAuditRepository } : {}),
  ...(clinicalRecordAuditRepository && environment.CLINICAL_AUDIT_HASH_KEY
    ? {
        clinicalRecordAuditRepository,
        clinicalAuditOperationKey: environment.CLINICAL_AUDIT_HASH_KEY,
      }
    : {}),
  ...(constructionNoteDependencies
    ? {
        encounterNoteRepository:
          constructionNoteDependencies.encounterNoteRepository,
        drugCatalogReader: constructionNoteDependencies.drugCatalogReader,
        inventoryStatusReader:
          constructionNoteDependencies.inventoryStatusReader,
      }
    : {}),
  ...(aiDraftDependencies
    ? {
        aiDraftRepository: aiDraftDependencies.repository,
        aiDraftApplicationService: aiDraftDependencies.applicationService,
      }
    : {}),
});

if (databaseDependencies) {
  app.addHook("onClose", async () => {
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
