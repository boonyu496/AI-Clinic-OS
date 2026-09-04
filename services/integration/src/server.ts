import { Pool } from "pg";
import { DeepSeekProviderAdapter } from "./adapters/deepseek/deepseek-provider-adapter.js";
import { createMedplumClinicalGateway } from "./adapters/medplum/medplum-clinical-gateway.js";
import { AiDraftApplicationService } from "./application/ai-draft-application-service.js";
import { FixedDevelopmentPrincipalResolver } from "./adapters/construction/fixed-principal-resolver.js";
import { InMemoryPatientConfirmationGate } from "./adapters/construction/in-memory-patient-confirmation-gate.js";
import { SyntheticClinicalGateway } from "./adapters/construction/synthetic-clinical-gateway.js";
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
import { PostgresPatientConfirmationAuditRepository } from "./database/patient-confirmation-audit-repository.js";
import { PostgresWorkspaceAccessAuditRepository } from "./database/workspace-access-audit-repository.js";
import { selectRuntimeResolver } from "./runtime-resolver-selection.js";

const environment = parseEnvironment(process.env);
const clinicalGateway =
  environment.CLINICAL_GATEWAY_MODE === "synthetic"
    ? new SyntheticClinicalGateway()
    : environment.MEDPLUM_BASE_URL &&
        environment.MEDPLUM_CLIENT_ID &&
        environment.MEDPLUM_CLIENT_SECRET
      ? createMedplumClinicalGateway({
          baseUrl: environment.MEDPLUM_BASE_URL,
          clientId: environment.MEDPLUM_CLIENT_ID,
          clientSecret: environment.MEDPLUM_CLIENT_SECRET,
          patientNumberSystem: environment.MEDPLUM_PATIENT_NUMBER_SYSTEM,
        })
      : undefined;

const constructionNoteDependencies =
  environment.DEVELOPMENT_CLINICAL_WRITES &&
  environment.DATABASE_URL &&
  environment.DEVELOPMENT_CLINICIAN_ID &&
  environment.DEVELOPMENT_TENANT_ID &&
  environment.DEVELOPMENT_CLINIC_ID
    ? (() => {
        const pool = new Pool({ connectionString: environment.DATABASE_URL });
        const database = new PostgresSqlDatabase(pool);
        return {
          pool,
          database,
          encounterNoteRepository: new PostgresEncounterNoteRepository(
            database,
          ),
          principalResolver: new FixedDevelopmentPrincipalResolver(
            environment.DEVELOPMENT_CLINICIAN_ID,
            environment.DEVELOPMENT_TENANT_ID,
            environment.DEVELOPMENT_CLINIC_ID,
          ),
          workspaceAccessAuditRepository:
            new PostgresWorkspaceAccessAuditRepository(database),
          patientConfirmationGate: new InMemoryPatientConfirmationGate(),
          patientConfirmationAuditRepository:
            new PostgresPatientConfirmationAuditRepository(database),
          drugCatalogReader: new LocalDrugCatalogProvider(database),
          inventoryStatusReader: new LocalInventoryStatusProvider(database),
        };
      })()
    : undefined;

const aiDraftDependencies =
  constructionNoteDependencies &&
  environment.AI_SYNTHETIC_PROVIDER_ENABLED &&
  environment.DEEPSEEK_API_KEY
    ? (() => {
        const repository = new PostgresAiDraftRepository(
          constructionNoteDependencies.database,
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

const runtimeSelection = selectRuntimeResolver({
  environment,
  developmentResolverFactory: () => {
    if (!constructionNoteDependencies) {
      throw new Error("Development resolver dependencies are unavailable.");
    }
    return constructionNoteDependencies.principalResolver;
  },
});

const app = buildApp({
  logger: true,
  ...(clinicalGateway ? { clinicalGateway } : {}),
  runtimeResolverMode: runtimeSelection.mode,
  protectedTrafficReady: runtimeSelection.protectedTrafficReady,
  billingProvider,
  clinicProfileReadPort: new UnconfiguredClinicProfileReadPort(),
  workspaceCapabilityScopeReader: new ImplicitWorkspaceCapabilityScopeReader(),
  ...(runtimeSelection.principalResolver
    ? { principalResolver: runtimeSelection.principalResolver }
    : {}),
  ...(constructionNoteDependencies
    ? {
        encounterNoteRepository:
          constructionNoteDependencies.encounterNoteRepository,
        workspaceAccessAuditRepository:
          constructionNoteDependencies.workspaceAccessAuditRepository,
        patientConfirmationGate:
          constructionNoteDependencies.patientConfirmationGate,
        patientConfirmationAuditRepository:
          constructionNoteDependencies.patientConfirmationAuditRepository,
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

if (constructionNoteDependencies) {
  app.addHook("onClose", async () => {
    await constructionNoteDependencies.pool.end();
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
