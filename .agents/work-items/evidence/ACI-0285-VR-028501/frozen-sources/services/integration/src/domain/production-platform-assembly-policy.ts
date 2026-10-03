/**
 * T-06 software-slice pin: Chengdu Compose platform catalog, clinic/ERP
 * mapping gate, and synthetic readiness checks. Live Chengdu assembly and
 * Beijing preview promotion remain withheld. ACI-0248 adds the D-02-B
 * Beijing dual-host clean-rebuild BOM as a synthetic catalog only.
 */
export const productionPlatformAssemblyPin = {
  catalogId: "clinic.p0.production-platform",
  catalogVersion: "1",
  primaryRegion: "ap-chengdu",
  runtime: "DOCKER_COMPOSE",
  productionDomainCandidate: "clinic.boonai.cn",
  previewDomain: "clinic-preview.boonai.cn",
  dns: "WITHHELD",
  liveAssembly: "WITHHELD",
  kubernetes: "FORBIDDEN",
} as const;

export const requiredProductionComponents = [
  "MEDPLUM",
  "ERPNEXT_MARLEY",
  "POSTGRESQL",
  "DEX",
  "INTEGRATION",
  "CLINIC_ERP_MAPPING",
] as const;

export type ProductionPlatformComponent =
  (typeof requiredProductionComponents)[number];

export const withheldPreviewTargets = [
  "82.156.85.60",
  "154.8.237.187",
  "clinic-preview.boonai.cn",
] as const;

export const labFixtureCompany = "AI Clinic Synthetic";

export const beijingDualHostCleanRebuildPin = {
  catalogId: "clinic.p0.beijing-dual-host-clean-rebuild",
  catalogVersion: "1",
  transitionModel: "D-02-B",
  os: "DEBIAN_12",
  runtime: "DOCKER_COMPOSE",
  clinicalSwapGiB: 8,
  operationsSwapGiB: 4,
  crossHostTransport: "PERSISTENT_SELF_HEALING_TUNNEL",
  adHocSshTunnel: "FORBIDDEN",
  dirtyPreviewPromotion: "FORBIDDEN",
  liveRebuild: "WITHHELD",
  dns: "WITHHELD",
  kubernetes: "FORBIDDEN",
} as const;

export const clinicalHostRequiredComponents = [
  "DOCTOR_WEB_STATIC",
  "NGINX_TLS",
  "INTEGRATION",
  "MEDPLUM",
  "POSTGRESQL",
  "DEX",
  "REDIS",
] as const;

export const operationsHostRequiredComponents = [
  "ERPNEXT_MARLEY",
  "MARIADB",
  "REDIS",
] as const;

export type ClinicalHostComponent =
  (typeof clinicalHostRequiredComponents)[number];
export type OperationsHostComponent =
  (typeof operationsHostRequiredComponents)[number];

export type CrossHostTransport =
  "PERSISTENT_SELF_HEALING_TUNNEL" | "ADHOC_SSH_TUNNEL" | "PUBLIC_ERP_PORT";

export type CleanRebuildRequirement = {
  clinicalOs: "DEBIAN_12" | string;
  operationsOs: "DEBIAN_12" | string;
  clinicalSwapGiB: number;
  operationsSwapGiB: number;
  baotaForbidden: boolean;
  historicalTestDataForbidden: boolean;
  consoleReinstallRequired: boolean;
};

export type HostPromotionProbe = {
  osReinstalledClean: boolean;
  baotaPresent: boolean;
  historicalTestDataPresent: boolean;
};

export type StaffIdentityPlan = {
  idp: "DEX" | string;
  issuer: string;
  pkce: boolean;
  totpRequired: boolean;
  smsOnlyMfa: boolean;
  labStaticPasswords: boolean;
  realCredentialsPresent: boolean;
  nurseGrantedPhysician: boolean;
  plannedRoles: readonly ("PHYSICIAN" | "NURSE" | "CLINIC_ADMIN")[];
};

export type ClinicErpMappingEnvelope = {
  tenantId: string;
  clinicId: string;
  company: string;
  warehouse: string;
  customer: string;
  timezone: string;
  classification: "SYNTHETIC_TEST_ONLY" | string;
};

export type CredentialRecord = {
  kind: "MEDPLUM_CLIENT" | "ERPNEXT_API" | "DEX_OIDC" | "POSTGRES_APP_ROLE";
  version: string;
  secretValue?: string;
};

export function evaluateAssemblyTarget(
  target:
    | "SYNTHETIC_CATALOG"
    | "CHENGDU_PRODUCTION"
    | "BEIJING_PREVIEW_HOST"
    | "BEIJING_DUAL_HOST_CLEAN_REBUILD"
    | "KUBERNETES",
):
  | { outcome: "ALLOWED_SYNTHETIC_ONLY" }
  | {
      outcome: "REJECTED";
      reason:
        | "UNAVAILABLE_PRODUCTION_ASSEMBLY"
        | "PREVIEW_PROMOTION_FORBIDDEN"
        | "KUBERNETES_FORBIDDEN";
    } {
  if (
    target === "SYNTHETIC_CATALOG" ||
    target === "BEIJING_DUAL_HOST_CLEAN_REBUILD"
  ) {
    return { outcome: "ALLOWED_SYNTHETIC_ONLY" };
  }
  if (target === "BEIJING_PREVIEW_HOST") {
    return { outcome: "REJECTED", reason: "PREVIEW_PROMOTION_FORBIDDEN" };
  }
  if (target === "KUBERNETES") {
    return { outcome: "REJECTED", reason: "KUBERNETES_FORBIDDEN" };
  }
  return { outcome: "REJECTED", reason: "UNAVAILABLE_PRODUCTION_ASSEMBLY" };
}

export function evaluateDnsChange(domain: string): {
  outcome: "REJECTED";
  reason: "DNS_CHANGE_FORBIDDEN" | "PREVIEW_NOT_PRODUCTION";
} {
  if (domain === productionPlatformAssemblyPin.previewDomain) {
    return { outcome: "REJECTED", reason: "PREVIEW_NOT_PRODUCTION" };
  }
  return { outcome: "REJECTED", reason: "DNS_CHANGE_FORBIDDEN" };
}

export function evaluateComponentCatalog(
  present: readonly ProductionPlatformComponent[],
):
  | { outcome: "COMPONENTS_CATALOGUED" }
  | {
      outcome: "REJECTED";
      reason: "MISSING_COMPONENT";
      missing: ProductionPlatformComponent[];
    } {
  const missing = requiredProductionComponents.filter(
    (component) => !present.includes(component),
  );
  if (missing.length > 0) {
    return { outcome: "REJECTED", reason: "MISSING_COMPONENT", missing };
  }
  return { outcome: "COMPONENTS_CATALOGUED" };
}

export function evaluateClinicErpMapping(mapping: ClinicErpMappingEnvelope):
  | { outcome: "MAPPING_SYNTHETIC_ONLY" }
  | {
      outcome: "REJECTED";
      reason:
        "MAPPING_UNCONFIGURED" | "UNCLASSIFIED" | "LAB_FIXTURE_NOT_PRODUCTION";
    } {
  if (
    !mapping.tenantId ||
    !mapping.clinicId ||
    !mapping.company ||
    !mapping.warehouse ||
    !mapping.customer ||
    !mapping.timezone
  ) {
    return { outcome: "REJECTED", reason: "MAPPING_UNCONFIGURED" };
  }
  if (mapping.classification !== "SYNTHETIC_TEST_ONLY") {
    return { outcome: "REJECTED", reason: "UNCLASSIFIED" };
  }
  if (mapping.company === labFixtureCompany) {
    return { outcome: "REJECTED", reason: "LAB_FIXTURE_NOT_PRODUCTION" };
  }
  return { outcome: "MAPPING_SYNTHETIC_ONLY" };
}

export function evaluateCredentialRecords(
  records: readonly CredentialRecord[],
):
  | { outcome: "CREDENTIAL_VERSIONS_RECORDED" }
  | {
      outcome: "REJECTED";
      reason: "SECRET_MATERIAL_FORBIDDEN" | "CREDENTIAL_SET_INCOMPLETE";
    } {
  const kinds = new Set(records.map((record) => record.kind));
  if (
    kinds.size !== 4 ||
    !kinds.has("MEDPLUM_CLIENT") ||
    !kinds.has("ERPNEXT_API") ||
    !kinds.has("DEX_OIDC") ||
    !kinds.has("POSTGRES_APP_ROLE")
  ) {
    return { outcome: "REJECTED", reason: "CREDENTIAL_SET_INCOMPLETE" };
  }
  if (records.some((record) => Boolean(record.secretValue))) {
    return { outcome: "REJECTED", reason: "SECRET_MATERIAL_FORBIDDEN" };
  }
  return { outcome: "CREDENTIAL_VERSIONS_RECORDED" };
}

export function evaluateDataImport(
  dataClass: "SYNTHETIC_TEST_ONLY" | "REAL_PATIENT",
):
  | { outcome: "ALLOWED_SYNTHETIC_ONLY" }
  | { outcome: "REJECTED"; reason: "T07_REQUIRED" } {
  if (dataClass === "REAL_PATIENT") {
    return { outcome: "REJECTED", reason: "T07_REQUIRED" };
  }
  return { outcome: "ALLOWED_SYNTHETIC_ONLY" };
}

export function evaluateSyntheticPlatformGates(input: {
  auth: boolean;
  contract: boolean;
  idempotency: boolean;
  reconcile: boolean;
  degradation: boolean;
}):
  | {
      outcome: "SYNTHETIC_GATES_RECORDED";
      evidenceGrade: "TESTED";
      productionReady: false;
    }
  | { outcome: "REJECTED"; reason: "SYNTHETIC_GATES_INCOMPLETE" } {
  if (
    !input.auth ||
    !input.contract ||
    !input.idempotency ||
    !input.reconcile ||
    !input.degradation
  ) {
    return { outcome: "REJECTED", reason: "SYNTHETIC_GATES_INCOMPLETE" };
  }
  return {
    outcome: "SYNTHETIC_GATES_RECORDED",
    evidenceGrade: "TESTED",
    productionReady: false,
  };
}

export function evaluateWriterEnablement(input: {
  target:
    | "SYNTHETIC_CATALOG"
    | "CHENGDU_PRODUCTION"
    | "BEIJING_DUAL_HOST_CLEAN_REBUILD";
  components: ReturnType<typeof evaluateComponentCatalog>;
  mapping: ReturnType<typeof evaluateClinicErpMapping>;
  credentials: ReturnType<typeof evaluateCredentialRecords>;
  dataImport: ReturnType<typeof evaluateDataImport>;
}):
  | {
      outcome: "WRITERS_SYNTHETIC_LAB_ONLY";
      productionReady: false;
    }
  | {
      outcome: "REJECTED";
      reason: "WRITERS_FAIL_CLOSED" | "UNAVAILABLE_PRODUCTION_ASSEMBLY";
    } {
  if (
    input.target === "CHENGDU_PRODUCTION" ||
    input.target === "BEIJING_DUAL_HOST_CLEAN_REBUILD"
  ) {
    return { outcome: "REJECTED", reason: "UNAVAILABLE_PRODUCTION_ASSEMBLY" };
  }
  if (
    input.components.outcome !== "COMPONENTS_CATALOGUED" ||
    input.mapping.outcome !== "MAPPING_SYNTHETIC_ONLY" ||
    input.credentials.outcome !== "CREDENTIAL_VERSIONS_RECORDED" ||
    input.dataImport.outcome !== "ALLOWED_SYNTHETIC_ONLY"
  ) {
    return { outcome: "REJECTED", reason: "WRITERS_FAIL_CLOSED" };
  }
  return { outcome: "WRITERS_SYNTHETIC_LAB_ONLY", productionReady: false };
}

const syntheticMapping: ClinicErpMappingEnvelope = {
  tenantId: "tenant-synthetic-01",
  clinicId: "clinic-synthetic-01",
  company: "SYNTHETIC_COMPANY",
  warehouse: "SYNTHETIC_WAREHOUSE",
  customer: "SYNTHETIC_CUSTOMER",
  timezone: "Asia/Shanghai",
  classification: "SYNTHETIC_TEST_ONLY",
};

const syntheticCredentials: CredentialRecord[] = [
  { kind: "MEDPLUM_CLIENT", version: "v1" },
  { kind: "ERPNEXT_API", version: "v1" },
  { kind: "DEX_OIDC", version: "v1" },
  { kind: "POSTGRES_APP_ROLE", version: "v1" },
];

export function runSyntheticProductionPlatformDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  components: readonly ProductionPlatformComponent[];
  liveAssembly: "WITHHELD";
  notClaimed: readonly string[];
} {
  const target = evaluateAssemblyTarget("SYNTHETIC_CATALOG");
  if (target.outcome !== "ALLOWED_SYNTHETIC_ONLY") {
    throw new Error("synthetic catalog must be allowed");
  }
  const live = evaluateAssemblyTarget("CHENGDU_PRODUCTION");
  if (
    live.outcome !== "REJECTED" ||
    live.reason !== "UNAVAILABLE_PRODUCTION_ASSEMBLY"
  ) {
    throw new Error("Chengdu live assembly must stay withheld");
  }
  const preview = evaluateAssemblyTarget("BEIJING_PREVIEW_HOST");
  if (
    preview.outcome !== "REJECTED" ||
    preview.reason !== "PREVIEW_PROMOTION_FORBIDDEN"
  ) {
    throw new Error("Beijing preview hosts must not be promoted");
  }
  const kube = evaluateAssemblyTarget("KUBERNETES");
  if (kube.outcome !== "REJECTED" || kube.reason !== "KUBERNETES_FORBIDDEN") {
    throw new Error("Kubernetes must stay forbidden");
  }
  const dns = evaluateDnsChange("clinic.boonai.cn");
  if (dns.reason !== "DNS_CHANGE_FORBIDDEN") {
    throw new Error("production DNS must stay locked");
  }
  const components = evaluateComponentCatalog(requiredProductionComponents);
  const mapping = evaluateClinicErpMapping(syntheticMapping);
  const credentials = evaluateCredentialRecords(syntheticCredentials);
  const dataImport = evaluateDataImport("SYNTHETIC_TEST_ONLY");
  const writers = evaluateWriterEnablement({
    target: "SYNTHETIC_CATALOG",
    components,
    mapping,
    credentials,
    dataImport,
  });
  if (writers.outcome !== "WRITERS_SYNTHETIC_LAB_ONLY") {
    throw new Error("synthetic writers must stay lab-only");
  }
  const realImport = evaluateDataImport("REAL_PATIENT");
  if (
    realImport.outcome !== "REJECTED" ||
    realImport.reason !== "T07_REQUIRED"
  ) {
    throw new Error("real patient import belongs to T-07");
  }
  const gates = evaluateSyntheticPlatformGates({
    auth: true,
    contract: true,
    idempotency: true,
    reconcile: true,
    degradation: true,
  });
  if (gates.outcome !== "SYNTHETIC_GATES_RECORDED") {
    throw new Error("synthetic platform gates must record TESTED only");
  }
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    components: requiredProductionComponents,
    liveAssembly: "WITHHELD",
    notClaimed: ["PRODUCTION-READY", "INTEGRATION-VERIFIED", "E2E-VERIFIED"],
  };
}

export function evaluateCleanRebuildRequirement(
  requirement: CleanRebuildRequirement,
):
  | { outcome: "CLEAN_REBUILD_REQUIREMENTS_RECORDED" }
  | {
      outcome: "REJECTED";
      reason:
        | "OS_NOT_DEBIAN_12"
        | "SWAP_INSUFFICIENT"
        | "DIRTY_PROMOTION_FORBIDDEN"
        | "CONSOLE_REINSTALL_REQUIRED";
    } {
  if (
    requirement.clinicalOs !== "DEBIAN_12" ||
    requirement.operationsOs !== "DEBIAN_12"
  ) {
    return { outcome: "REJECTED", reason: "OS_NOT_DEBIAN_12" };
  }
  if (
    requirement.clinicalSwapGiB <
      beijingDualHostCleanRebuildPin.clinicalSwapGiB ||
    requirement.operationsSwapGiB <
      beijingDualHostCleanRebuildPin.operationsSwapGiB
  ) {
    return { outcome: "REJECTED", reason: "SWAP_INSUFFICIENT" };
  }
  if (
    requirement.baotaForbidden !== true ||
    requirement.historicalTestDataForbidden !== true
  ) {
    return { outcome: "REJECTED", reason: "DIRTY_PROMOTION_FORBIDDEN" };
  }
  if (requirement.consoleReinstallRequired !== true) {
    return { outcome: "REJECTED", reason: "CONSOLE_REINSTALL_REQUIRED" };
  }
  return { outcome: "CLEAN_REBUILD_REQUIREMENTS_RECORDED" };
}

export function evaluateHostPromotion(
  probe: HostPromotionProbe,
):
  | { outcome: "REJECTED"; reason: "DIRTY_PROMOTION_FORBIDDEN" }
  | { outcome: "ALLOWED_AFTER_CLEAN_REINSTALL_ONLY" } {
  if (
    !probe.osReinstalledClean ||
    probe.baotaPresent ||
    probe.historicalTestDataPresent
  ) {
    return { outcome: "REJECTED", reason: "DIRTY_PROMOTION_FORBIDDEN" };
  }
  return { outcome: "ALLOWED_AFTER_CLEAN_REINSTALL_ONLY" };
}

export function evaluateCrossHostTransport(transport: CrossHostTransport):
  | { outcome: "TUNNEL_CATALOGUED" }
  | {
      outcome: "REJECTED";
      reason: "ADHOC_SSH_FORBIDDEN" | "PUBLIC_ERP_PORT_FORBIDDEN";
    } {
  if (transport === "ADHOC_SSH_TUNNEL") {
    return { outcome: "REJECTED", reason: "ADHOC_SSH_FORBIDDEN" };
  }
  if (transport === "PUBLIC_ERP_PORT") {
    return { outcome: "REJECTED", reason: "PUBLIC_ERP_PORT_FORBIDDEN" };
  }
  return { outcome: "TUNNEL_CATALOGUED" };
}

const clinicalForbiddenOnOperations = [
  "MEDPLUM",
  "DEX",
  "INTEGRATION",
  "DOCTOR_WEB_STATIC",
  "NGINX_TLS",
  "POSTGRESQL",
] as const;
const operationsForbiddenOnClinical = ["ERPNEXT_MARLEY", "MARIADB"] as const;

export function evaluateHostComponentSplit(input: {
  clinical: readonly string[];
  operations: readonly string[];
}):
  | { outcome: "HOST_SPLIT_CATALOGUED" }
  | {
      outcome: "REJECTED";
      reason: "MISSING_COMPONENT" | "CROSS_HOST_MIXING_FORBIDDEN";
      missing?: string[];
    } {
  if (
    input.clinical.some((component) =>
      (operationsForbiddenOnClinical as readonly string[]).includes(component),
    ) ||
    input.operations.some((component) =>
      (clinicalForbiddenOnOperations as readonly string[]).includes(component),
    )
  ) {
    return { outcome: "REJECTED", reason: "CROSS_HOST_MIXING_FORBIDDEN" };
  }
  const missingClinical = clinicalHostRequiredComponents.filter(
    (component) => !input.clinical.includes(component),
  );
  const missingOperations = operationsHostRequiredComponents.filter(
    (component) => !input.operations.includes(component),
  );
  const missing = [...missingClinical, ...missingOperations];
  if (missing.length > 0) {
    return { outcome: "REJECTED", reason: "MISSING_COMPONENT", missing };
  }
  return { outcome: "HOST_SPLIT_CATALOGUED" };
}

export function evaluateStaffIdentityPlan(plan: StaffIdentityPlan):
  | { outcome: "IDENTITY_PLAN_RECORDED"; liveIdp: "WITHHELD" }
  | {
      outcome: "REJECTED";
      reason:
        | "IDP_NOT_DEX"
        | "ISSUER_NOT_PRODUCTION_CANDIDATE"
        | "PKCE_OR_TOTP_REQUIRED"
        | "SMS_ONLY_MFA_FORBIDDEN"
        | "LAB_STATIC_PASSWORDS_FORBIDDEN"
        | "SECRET_MATERIAL_FORBIDDEN"
        | "NURSE_PHYSICIAN_FORBIDDEN"
        | "PHYSICIAN_ROLE_REQUIRED";
    } {
  if (plan.idp !== "DEX") {
    return { outcome: "REJECTED", reason: "IDP_NOT_DEX" };
  }
  const expectedIssuer = `https://${productionPlatformAssemblyPin.productionDomainCandidate}/dex`;
  if (plan.issuer !== expectedIssuer) {
    return { outcome: "REJECTED", reason: "ISSUER_NOT_PRODUCTION_CANDIDATE" };
  }
  if (!plan.pkce || !plan.totpRequired) {
    return { outcome: "REJECTED", reason: "PKCE_OR_TOTP_REQUIRED" };
  }
  if (plan.smsOnlyMfa) {
    return { outcome: "REJECTED", reason: "SMS_ONLY_MFA_FORBIDDEN" };
  }
  if (plan.labStaticPasswords) {
    return { outcome: "REJECTED", reason: "LAB_STATIC_PASSWORDS_FORBIDDEN" };
  }
  if (plan.realCredentialsPresent) {
    return { outcome: "REJECTED", reason: "SECRET_MATERIAL_FORBIDDEN" };
  }
  if (plan.nurseGrantedPhysician) {
    return { outcome: "REJECTED", reason: "NURSE_PHYSICIAN_FORBIDDEN" };
  }
  if (!plan.plannedRoles.includes("PHYSICIAN")) {
    return { outcome: "REJECTED", reason: "PHYSICIAN_ROLE_REQUIRED" };
  }
  return { outcome: "IDENTITY_PLAN_RECORDED", liveIdp: "WITHHELD" };
}

const syntheticCleanRebuildRequirement: CleanRebuildRequirement = {
  clinicalOs: "DEBIAN_12",
  operationsOs: "DEBIAN_12",
  clinicalSwapGiB: 8,
  operationsSwapGiB: 4,
  baotaForbidden: true,
  historicalTestDataForbidden: true,
  consoleReinstallRequired: true,
};

const syntheticStaffIdentityPlan: StaffIdentityPlan = {
  idp: "DEX",
  issuer: "https://clinic.boonai.cn/dex",
  pkce: true,
  totpRequired: true,
  smsOnlyMfa: false,
  labStaticPasswords: false,
  realCredentialsPresent: false,
  nurseGrantedPhysician: false,
  plannedRoles: ["PHYSICIAN", "NURSE", "CLINIC_ADMIN"],
};

export function runBeijingDualHostCleanRebuildDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  liveRebuild: "WITHHELD";
  dns: "WITHHELD";
  notClaimed: readonly string[];
} {
  const catalog = evaluateAssemblyTarget("BEIJING_DUAL_HOST_CLEAN_REBUILD");
  if (catalog.outcome !== "ALLOWED_SYNTHETIC_ONLY") {
    throw new Error("Beijing dual-host catalog must stay synthetic-only");
  }
  const dirty = evaluateHostPromotion({
    osReinstalledClean: false,
    baotaPresent: true,
    historicalTestDataPresent: true,
  });
  if (
    dirty.outcome !== "REJECTED" ||
    dirty.reason !== "DIRTY_PROMOTION_FORBIDDEN"
  ) {
    throw new Error("dirty preview hosts must not be promoted");
  }
  const requirement = evaluateCleanRebuildRequirement(
    syntheticCleanRebuildRequirement,
  );
  if (requirement.outcome !== "CLEAN_REBUILD_REQUIREMENTS_RECORDED") {
    throw new Error("clean rebuild requirements must be recorded");
  }
  const split = evaluateHostComponentSplit({
    clinical: clinicalHostRequiredComponents,
    operations: operationsHostRequiredComponents,
  });
  if (split.outcome !== "HOST_SPLIT_CATALOGUED") {
    throw new Error("clinical and operations compose must stay split");
  }
  const tunnel = evaluateCrossHostTransport("PERSISTENT_SELF_HEALING_TUNNEL");
  if (tunnel.outcome !== "TUNNEL_CATALOGUED") {
    throw new Error("self-healing tunnel must be catalogued");
  }
  const adHoc = evaluateCrossHostTransport("ADHOC_SSH_TUNNEL");
  if (adHoc.outcome !== "REJECTED" || adHoc.reason !== "ADHOC_SSH_FORBIDDEN") {
    throw new Error("ad-hoc SSH tunnels must stay forbidden");
  }
  const identity = evaluateStaffIdentityPlan(syntheticStaffIdentityPlan);
  if (identity.outcome !== "IDENTITY_PLAN_RECORDED") {
    throw new Error("staff identity plan must stay placeholder-only");
  }
  const writers = evaluateWriterEnablement({
    target: "BEIJING_DUAL_HOST_CLEAN_REBUILD",
    components: evaluateComponentCatalog(requiredProductionComponents),
    mapping: evaluateClinicErpMapping(syntheticMapping),
    credentials: evaluateCredentialRecords(syntheticCredentials),
    dataImport: evaluateDataImport("SYNTHETIC_TEST_ONLY"),
  });
  if (
    writers.outcome !== "REJECTED" ||
    writers.reason !== "UNAVAILABLE_PRODUCTION_ASSEMBLY"
  ) {
    throw new Error("Beijing live writers must stay withheld");
  }
  const dns = evaluateDnsChange("clinic.boonai.cn");
  if (dns.reason !== "DNS_CHANGE_FORBIDDEN") {
    throw new Error("production DNS must stay locked");
  }
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    liveRebuild: "WITHHELD",
    dns: "WITHHELD",
    notClaimed: ["PRODUCTION-READY", "T-06-COMPLETE", "CONTROLLED_PILOT_READY"],
  };
}
