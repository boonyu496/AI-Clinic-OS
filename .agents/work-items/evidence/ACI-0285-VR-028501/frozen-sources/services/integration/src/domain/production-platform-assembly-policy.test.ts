import { describe, expect, it } from "vitest";
import {
  beijingDualHostCleanRebuildPin,
  clinicalHostRequiredComponents,
  evaluateAssemblyTarget,
  evaluateCleanRebuildRequirement,
  evaluateClinicErpMapping,
  evaluateComponentCatalog,
  evaluateCredentialRecords,
  evaluateCrossHostTransport,
  evaluateDataImport,
  evaluateDnsChange,
  evaluateHostComponentSplit,
  evaluateHostPromotion,
  evaluateStaffIdentityPlan,
  evaluateSyntheticPlatformGates,
  evaluateWriterEnablement,
  operationsHostRequiredComponents,
  productionPlatformAssemblyPin,
  requiredProductionComponents,
  runBeijingDualHostCleanRebuildDrill,
  runSyntheticProductionPlatformDrill,
  withheldPreviewTargets,
} from "./production-platform-assembly-policy.js";

const syntheticMapping = {
  tenantId: "tenant-synthetic-01",
  clinicId: "clinic-synthetic-01",
  company: "SYNTHETIC_COMPANY",
  warehouse: "SYNTHETIC_WAREHOUSE",
  customer: "SYNTHETIC_CUSTOMER",
  timezone: "Asia/Shanghai",
  classification: "SYNTHETIC_TEST_ONLY" as const,
};

const syntheticCredentials = [
  { kind: "MEDPLUM_CLIENT" as const, version: "v1" },
  { kind: "ERPNEXT_API" as const, version: "v1" },
  { kind: "DEX_OIDC" as const, version: "v1" },
  { kind: "POSTGRES_APP_ROLE" as const, version: "v1" },
];

describe("production platform assembly pin", () => {
  it("locks Chengdu Compose without claiming live assembly or DNS", () => {
    expect(productionPlatformAssemblyPin).toMatchObject({
      primaryRegion: "ap-chengdu",
      runtime: "DOCKER_COMPOSE",
      productionDomainCandidate: "clinic.boonai.cn",
      dns: "WITHHELD",
      liveAssembly: "WITHHELD",
      kubernetes: "FORBIDDEN",
    });
    expect(requiredProductionComponents).toEqual([
      "MEDPLUM",
      "ERPNEXT_MARLEY",
      "POSTGRESQL",
      "DEX",
      "INTEGRATION",
      "CLINIC_ERP_MAPPING",
    ]);
    expect(withheldPreviewTargets).toEqual([
      "82.156.85.60",
      "154.8.237.187",
      "clinic-preview.boonai.cn",
    ]);
  });
});

describe("assembly target and DNS", () => {
  it("allows the synthetic catalog and withholds Chengdu, preview promotion, and Kubernetes", () => {
    expect(evaluateAssemblyTarget("SYNTHETIC_CATALOG")).toEqual({
      outcome: "ALLOWED_SYNTHETIC_ONLY",
    });
    expect(evaluateAssemblyTarget("BEIJING_DUAL_HOST_CLEAN_REBUILD")).toEqual({
      outcome: "ALLOWED_SYNTHETIC_ONLY",
    });
    expect(evaluateAssemblyTarget("CHENGDU_PRODUCTION")).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_PRODUCTION_ASSEMBLY",
    });
    expect(evaluateAssemblyTarget("BEIJING_PREVIEW_HOST")).toEqual({
      outcome: "REJECTED",
      reason: "PREVIEW_PROMOTION_FORBIDDEN",
    });
    expect(evaluateAssemblyTarget("KUBERNETES")).toEqual({
      outcome: "REJECTED",
      reason: "KUBERNETES_FORBIDDEN",
    });
    expect(evaluateDnsChange("clinic.boonai.cn")).toEqual({
      outcome: "REJECTED",
      reason: "DNS_CHANGE_FORBIDDEN",
    });
    expect(evaluateDnsChange("clinic-preview.boonai.cn")).toEqual({
      outcome: "REJECTED",
      reason: "PREVIEW_NOT_PRODUCTION",
    });
  });
});

describe("components, mapping, credentials, and data class", () => {
  it("rejects a missing component and catalogs the full set", () => {
    expect(evaluateComponentCatalog(["MEDPLUM", "DEX"])).toMatchObject({
      outcome: "REJECTED",
      reason: "MISSING_COMPONENT",
    });
    expect(evaluateComponentCatalog(requiredProductionComponents)).toEqual({
      outcome: "COMPONENTS_CATALOGUED",
    });
  });

  it("requires a complete synthetic mapping and rejects the lab ERP fixture", () => {
    expect(
      evaluateClinicErpMapping({ ...syntheticMapping, company: "" }),
    ).toEqual({ outcome: "REJECTED", reason: "MAPPING_UNCONFIGURED" });
    expect(
      evaluateClinicErpMapping({
        ...syntheticMapping,
        company: "AI Clinic Synthetic",
      }),
    ).toEqual({ outcome: "REJECTED", reason: "LAB_FIXTURE_NOT_PRODUCTION" });
    expect(evaluateClinicErpMapping(syntheticMapping)).toEqual({
      outcome: "MAPPING_SYNTHETIC_ONLY",
    });
  });

  it("records credential versions and rejects secret material", () => {
    expect(evaluateCredentialRecords(syntheticCredentials)).toEqual({
      outcome: "CREDENTIAL_VERSIONS_RECORDED",
    });
    expect(
      evaluateCredentialRecords([
        ...syntheticCredentials.slice(0, 3),
        {
          kind: "POSTGRES_APP_ROLE",
          version: "v1",
          secretValue: "inline-secret-forbidden",
        },
      ]),
    ).toEqual({ outcome: "REJECTED", reason: "SECRET_MATERIAL_FORBIDDEN" });
  });

  it("allows synthetic data and sends real patients to T-07", () => {
    expect(evaluateDataImport("SYNTHETIC_TEST_ONLY")).toEqual({
      outcome: "ALLOWED_SYNTHETIC_ONLY",
    });
    expect(evaluateDataImport("REAL_PATIENT")).toEqual({
      outcome: "REJECTED",
      reason: "T07_REQUIRED",
    });
  });
});

describe("writer enablement and synthetic gates", () => {
  it("keeps writers fail-closed without mapping and lab-only when the catalog is complete", () => {
    const components = evaluateComponentCatalog(requiredProductionComponents);
    const mapping = evaluateClinicErpMapping(syntheticMapping);
    const credentials = evaluateCredentialRecords(syntheticCredentials);
    const dataImport = evaluateDataImport("SYNTHETIC_TEST_ONLY");
    expect(
      evaluateWriterEnablement({
        target: "SYNTHETIC_CATALOG",
        components: evaluateComponentCatalog(["MEDPLUM"]),
        mapping,
        credentials,
        dataImport,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "WRITERS_FAIL_CLOSED" });
    expect(
      evaluateWriterEnablement({
        target: "CHENGDU_PRODUCTION",
        components,
        mapping,
        credentials,
        dataImport,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_PRODUCTION_ASSEMBLY",
    });
    expect(
      evaluateWriterEnablement({
        target: "SYNTHETIC_CATALOG",
        components,
        mapping,
        credentials,
        dataImport,
      }),
    ).toEqual({
      outcome: "WRITERS_SYNTHETIC_LAB_ONLY",
      productionReady: false,
    });
  });

  it("records synthetic auth/contract/idempotency/reconcile/degradation without production-ready", () => {
    expect(
      evaluateSyntheticPlatformGates({
        auth: true,
        contract: true,
        idempotency: true,
        reconcile: true,
        degradation: false,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "SYNTHETIC_GATES_INCOMPLETE" });
    expect(
      evaluateSyntheticPlatformGates({
        auth: true,
        contract: true,
        idempotency: true,
        reconcile: true,
        degradation: true,
      }),
    ).toEqual({
      outcome: "SYNTHETIC_GATES_RECORDED",
      evidenceGrade: "TESTED",
      productionReady: false,
    });
  });
});

describe("runSyntheticProductionPlatformDrill", () => {
  it("catalogues all components, withholds Chengdu assembly, and does not claim production-ready", () => {
    const drill = runSyntheticProductionPlatformDrill();
    expect(drill.ok).toBe(true);
    expect(drill.components).toEqual([...requiredProductionComponents]);
    expect(drill.liveAssembly).toBe("WITHHELD");
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY", "INTEGRATION-VERIFIED"]),
    );
  });
});

describe("ACI-0248 Beijing dual-host clean rebuild catalog", () => {
  it("pins Debian 12, swap sizes, and withheld live rebuild", () => {
    expect(beijingDualHostCleanRebuildPin).toMatchObject({
      transitionModel: "D-02-B",
      os: "DEBIAN_12",
      clinicalSwapGiB: 8,
      operationsSwapGiB: 4,
      adHocSshTunnel: "FORBIDDEN",
      dirtyPreviewPromotion: "FORBIDDEN",
      liveRebuild: "WITHHELD",
      dns: "WITHHELD",
    });
  });

  it("rejects dirty preview promotion and records clean-rebuild requirements", () => {
    expect(
      evaluateHostPromotion({
        osReinstalledClean: false,
        baotaPresent: false,
        historicalTestDataPresent: false,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "DIRTY_PROMOTION_FORBIDDEN",
    });
    expect(
      evaluateCleanRebuildRequirement({
        clinicalOs: "DEBIAN_11",
        operationsOs: "DEBIAN_12",
        clinicalSwapGiB: 8,
        operationsSwapGiB: 4,
        baotaForbidden: true,
        historicalTestDataForbidden: true,
        consoleReinstallRequired: true,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "OS_NOT_DEBIAN_12" });
    expect(
      evaluateCleanRebuildRequirement({
        clinicalOs: "DEBIAN_12",
        operationsOs: "DEBIAN_12",
        clinicalSwapGiB: 2,
        operationsSwapGiB: 4,
        baotaForbidden: true,
        historicalTestDataForbidden: true,
        consoleReinstallRequired: true,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "SWAP_INSUFFICIENT" });
    expect(
      evaluateCleanRebuildRequirement({
        clinicalOs: "DEBIAN_12",
        operationsOs: "DEBIAN_12",
        clinicalSwapGiB: 8,
        operationsSwapGiB: 4,
        baotaForbidden: true,
        historicalTestDataForbidden: true,
        consoleReinstallRequired: true,
      }),
    ).toEqual({ outcome: "CLEAN_REBUILD_REQUIREMENTS_RECORDED" });
  });

  it("keeps clinical and operations compose split and forbids ad-hoc SSH", () => {
    expect(
      evaluateHostComponentSplit({
        clinical: ["MEDPLUM", "DEX"],
        operations: operationsHostRequiredComponents,
      }),
    ).toMatchObject({ outcome: "REJECTED", reason: "MISSING_COMPONENT" });
    expect(
      evaluateHostComponentSplit({
        clinical: [...clinicalHostRequiredComponents, "ERPNEXT_MARLEY"],
        operations: operationsHostRequiredComponents,
      }),
    ).toEqual({ outcome: "REJECTED", reason: "CROSS_HOST_MIXING_FORBIDDEN" });
    expect(
      evaluateHostComponentSplit({
        clinical: clinicalHostRequiredComponents,
        operations: operationsHostRequiredComponents,
      }),
    ).toEqual({ outcome: "HOST_SPLIT_CATALOGUED" });
    expect(evaluateCrossHostTransport("ADHOC_SSH_TUNNEL")).toEqual({
      outcome: "REJECTED",
      reason: "ADHOC_SSH_FORBIDDEN",
    });
    expect(evaluateCrossHostTransport("PUBLIC_ERP_PORT")).toEqual({
      outcome: "REJECTED",
      reason: "PUBLIC_ERP_PORT_FORBIDDEN",
    });
    expect(
      evaluateCrossHostTransport("PERSISTENT_SELF_HEALING_TUNNEL"),
    ).toEqual({ outcome: "TUNNEL_CATALOGUED" });
  });

  it("records Dex/TOTP identity placeholders and rejects lab passwords or secrets", () => {
    const base = {
      idp: "DEX" as const,
      issuer: "https://clinic.boonai.cn/dex",
      pkce: true,
      totpRequired: true,
      smsOnlyMfa: false,
      labStaticPasswords: false,
      realCredentialsPresent: false,
      nurseGrantedPhysician: false,
      plannedRoles: ["PHYSICIAN", "NURSE", "CLINIC_ADMIN"] as const,
    };
    expect(evaluateStaffIdentityPlan(base)).toEqual({
      outcome: "IDENTITY_PLAN_RECORDED",
      liveIdp: "WITHHELD",
    });
    expect(
      evaluateStaffIdentityPlan({ ...base, labStaticPasswords: true }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "LAB_STATIC_PASSWORDS_FORBIDDEN",
    });
    expect(
      evaluateStaffIdentityPlan({ ...base, realCredentialsPresent: true }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "SECRET_MATERIAL_FORBIDDEN",
    });
    expect(
      evaluateStaffIdentityPlan({ ...base, nurseGrantedPhysician: true }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "NURSE_PHYSICIAN_FORBIDDEN",
    });
  });

  it("withholds Beijing live writers and does not claim production-ready", () => {
    const components = evaluateComponentCatalog(requiredProductionComponents);
    const mapping = evaluateClinicErpMapping(syntheticMapping);
    const credentials = evaluateCredentialRecords(syntheticCredentials);
    const dataImport = evaluateDataImport("SYNTHETIC_TEST_ONLY");
    expect(
      evaluateWriterEnablement({
        target: "BEIJING_DUAL_HOST_CLEAN_REBUILD",
        components,
        mapping,
        credentials,
        dataImport,
      }),
    ).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_PRODUCTION_ASSEMBLY",
    });
    const drill = runBeijingDualHostCleanRebuildDrill();
    expect(drill.ok).toBe(true);
    expect(drill.liveRebuild).toBe("WITHHELD");
    expect(drill.dns).toBe("WITHHELD");
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY", "T-06-COMPLETE"]),
    );
  });
});
