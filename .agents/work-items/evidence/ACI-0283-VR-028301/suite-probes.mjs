import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
const snapshot =
  process.env.ACI0283_SNAPSHOT ||
  path.join(path.dirname(fileURLToPath(import.meta.url)), "snapshot");
const {
  evaluatePlatformAdminAccess,
  evaluateProviderSecretPolicy,
  redactSensitiveLogging,
} = await import(
  pathToFileURL(
    path.join(
      snapshot,
      "infra/operations/pre-pilot-gates/verify-platform-admin-custody-e2e.mjs",
    ),
  )
);
const principal = {
  roleAssignments: [
    {
      role: "PLATFORM_ADMIN",
      tenantId: "ten_review",
      clinicId: "cli_one",
      active: true,
    },
  ],
};
console.log(
  JSON.stringify(
    {
      classification: "TEST_HELPER_ONLY_NOT_PRODUCTION_EXPLOIT",
      crossClinicAllowed: evaluatePlatformAdminAccess({
        principal,
        requestedAction: "PROVIDER_SECRET_PUT",
        targetScope: { tenantId: "ten_review", clinicId: "cli_other" },
      }).allowed,
      unknownActionAllowed: evaluatePlatformAdminAccess({
        principal,
        requestedAction: "UNKNOWN_ACTION",
      }).allowed,
      httpEndpointAllowed: evaluateProviderSecretPolicy({
        kind: "LLM_NOTE_DRAFT",
        vendor: "OPENAI_COMPATIBLE",
        processingRegion: "CN",
        endpoint: "http://example.test/v1",
      }).valid,
      shortBearerUnredacted:
        redactSensitiveLogging("Bearer synthetic") === "Bearer synthetic",
    },
    null,
    2,
  ),
);
