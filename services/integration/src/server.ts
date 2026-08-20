import { Pool } from "pg";
import { createMedplumClinicalGateway } from "./adapters/medplum/medplum-clinical-gateway.js";
import { FixedDevelopmentPrincipalResolver } from "./adapters/construction/fixed-principal-resolver.js";
import { LocalTestClinicalGateway } from "./adapters/construction/local-test-clinical-gateway.js";
import { buildApp } from "./app.js";
import { parseEnvironment } from "./config.js";
import {
  PostgresEncounterNoteRepository,
  PostgresSqlDatabase,
} from "./database/encounter-note-repository.js";
import { PostgresDiagnosisDraftRepository } from "./database/diagnosis-draft-repository.js";
import { PostgresPrescriptionDraftRepository } from "./database/prescription-draft-repository.js";

import { PostgresWorkspaceAccessAuditRepository } from "./database/workspace-access-audit-repository.js";

const environment = parseEnvironment(process.env);
const clinicalGateway =
  environment.DEVELOPMENT_TEST_CLINICAL_GATEWAY
    ? new LocalTestClinicalGateway(
        environment.DEVELOPMENT_TENANT_ID ?? "tenant-test",
        environment.DEVELOPMENT_CLINIC_ID ?? "clinic-test",
      )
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
        const pool = new Pool({
          connectionString: environment.DATABASE_URL,
          connectionTimeoutMillis: environment.DATABASE_CONNECTION_TIMEOUT_MS,
          query_timeout: environment.DATABASE_QUERY_TIMEOUT_MS,
          statement_timeout: environment.DATABASE_QUERY_TIMEOUT_MS,
        });
        const database = new PostgresSqlDatabase(pool);
        return {
          pool,
          database,
          encounterNoteRepository: new PostgresEncounterNoteRepository(
            database,
          ),
          diagnosisDraftRepository: new PostgresDiagnosisDraftRepository(
            database,
          ),
          prescriptionDraftRepository: new PostgresPrescriptionDraftRepository(
            database,
          ),

          principalResolver: new FixedDevelopmentPrincipalResolver(
            environment.DEVELOPMENT_CLINICIAN_ID,
            environment.DEVELOPMENT_TENANT_ID,
            environment.DEVELOPMENT_CLINIC_ID,
          ),
          workspaceAccessAuditRepository:
            new PostgresWorkspaceAccessAuditRepository(database),
        };
      })()
    : undefined;

const app = buildApp({
  ...(clinicalGateway ? { clinicalGateway } : {}),
  ...(constructionNoteDependencies
    ? {
        encounterNoteRepository:
          constructionNoteDependencies.encounterNoteRepository,
        diagnosisDraftRepository:
          constructionNoteDependencies.diagnosisDraftRepository,
        prescriptionDraftRepository:
          constructionNoteDependencies.prescriptionDraftRepository,

        principalResolver: constructionNoteDependencies.principalResolver,
        workspaceAccessAuditRepository:
          constructionNoteDependencies.workspaceAccessAuditRepository,
      }
    : {}),
});

if (constructionNoteDependencies) {
  constructionNoteDependencies.database.setOperationalLogger(app.log);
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


