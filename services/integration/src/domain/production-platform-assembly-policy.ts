/**
 * T-06 software-slice pin: Chengdu Compose platform catalog, clinic/ERP
 * mapping gate, and synthetic readiness checks. Live Chengdu assembly and
 * Beijing preview promotion remain withheld.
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
  if (target === "SYNTHETIC_CATALOG") {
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
  target: "SYNTHETIC_CATALOG" | "CHENGDU_PRODUCTION";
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
  if (input.target === "CHENGDU_PRODUCTION") {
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
