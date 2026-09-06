import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadUntrackedLabEnv(): void {
  const file = resolve(process.cwd(), "../../.env.integration-lab");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const key = line.slice(0, idx);
    const value = line.slice(idx + 1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadUntrackedLabEnv();

export function liveIntegrationEnabled(): boolean {
  return process.env.ACI0139_LIVE_INTEGRATION === "true";
}

export function requireLiveLabEnv() {
  const databaseUrl = process.env.DATABASE_URL;
  const medplumBaseUrl = process.env.MEDPLUM_BASE_URL;
  const medplumClientId = process.env.MEDPLUM_CLIENT_ID;
  const medplumClientSecret = process.env.MEDPLUM_CLIENT_SECRET;
  const practitionerRoleId = process.env.MEDPLUM_LAB_PRACTITIONER_ROLE_ID;
  const tenantId = process.env.ACI0139_TENANT_ID ?? "tenant-lab";
  const clinicId = process.env.ACI0139_CLINIC_ID ?? "clinic-lab";

  if (
    !databaseUrl ||
    !medplumBaseUrl ||
    !medplumClientId ||
    !medplumClientSecret ||
    !practitionerRoleId
  ) {
    throw new Error(
      "ACI-0139 live tests require DATABASE_URL, MEDPLUM_BASE_URL, MEDPLUM_CLIENT_ID, MEDPLUM_CLIENT_SECRET and MEDPLUM_LAB_PRACTITIONER_ROLE_ID from the untracked .env.integration-lab.",
    );
  }

  return {
    databaseUrl,
    medplumBaseUrl,
    medplumClientId,
    medplumClientSecret,
    practitionerRoleId,
    tenantId,
    clinicId,
    patientNumberSystem:
      process.env.MEDPLUM_PATIENT_NUMBER_SYSTEM ??
      "https://ai-clinic.local/fhir/identifier/patient-number",
  };
}
