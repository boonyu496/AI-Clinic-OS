/**
 * T-10 software-slice pin: current RC supply-chain evidence.
 * Historical ACI-0151/0152 prove a past tree. Image digest and SBOM
 * remain withheld unless actually produced. Do not claim PRODUCTION-READY.
 */
export const releaseSupplyChainPin = {
  catalogId: "clinic.p0.release-supply-chain",
  catalogVersion: "1",
  historicalAudit: "ACI-0151/ACI-0152",
  currentRcAudit: "REQUIRED",
  imageDigest: "WITHHELD",
  sbom: "WITHHELD",
  licenseInventory: "WITHHELD",
  productionReady: false,
} as const;

export const requiredReleaseArtifacts = [
  "IMAGE_DIGEST",
  "MIGRATION_MANIFEST",
  "SBOM",
  "LICENSE_INVENTORY",
  "SECRET_PHI_SCAN",
  "CURRENT_RC_AUDIT",
] as const;

export type ReleaseArtifactId = (typeof requiredReleaseArtifacts)[number];

export const integrationMigrationCatalog = {
  first: "0001_create_integration_id_mapping.sql",
  last: "0029_create_ops_inventory_reminder_audit.sql",
  count: 29,
  frozenProductionImage: false,
} as const;

export function evaluateReleaseArtifact(
  artifact: ReleaseArtifactId,
):
  | { outcome: "CATALOGED" }
  | { outcome: "RUNNABLE_SOFTWARE_GATE" }
  | { outcome: "REJECTED"; reason: "UNAVAILABLE_RELEASE_ARTIFACT" } {
  if (artifact === "MIGRATION_MANIFEST") {
    return { outcome: "CATALOGED" };
  }
  if (artifact === "SECRET_PHI_SCAN" || artifact === "CURRENT_RC_AUDIT") {
    return { outcome: "RUNNABLE_SOFTWARE_GATE" };
  }
  return { outcome: "REJECTED", reason: "UNAVAILABLE_RELEASE_ARTIFACT" };
}

export function evaluateHistoricalAuditClaim(
  claim: "THEN" | "CURRENT_RC",
):
  | { outcome: "HISTORICAL_ONLY"; workItems: "ACI-0151/ACI-0152" }
  | { outcome: "REJECTED"; reason: "HISTORICAL_AUDIT_NOT_CURRENT_RC" } {
  if (claim === "THEN") {
    return { outcome: "HISTORICAL_ONLY", workItems: "ACI-0151/ACI-0152" };
  }
  return { outcome: "REJECTED", reason: "HISTORICAL_AUDIT_NOT_CURRENT_RC" };
}

export function evaluateCurrentRcAudit(input: {
  ran: boolean;
  command: "pnpm audit --prod --audit-level=high";
}):
  | { outcome: "CURRENT_RC_AUDIT_TESTED"; productionReady: false }
  | { outcome: "REJECTED"; reason: "CURRENT_RC_AUDIT_NOT_RUN" } {
  if (!input.ran) {
    return { outcome: "REJECTED", reason: "CURRENT_RC_AUDIT_NOT_RUN" };
  }
  return { outcome: "CURRENT_RC_AUDIT_TESTED", productionReady: false };
}

export function evaluateT10Claim(
  claim: "CURRENT_RC_AUDIT_TESTED" | "PRODUCTION_READY" | "T10_COMPLETE",
):
  | { outcome: "CURRENT_RC_AUDIT_TESTED"; productionReady: false }
  | {
      outcome: "REJECTED";
      reason: "PRODUCTION_READY_WITHHELD" | "T10_COMPLETE_WITHHELD";
    } {
  if (claim === "CURRENT_RC_AUDIT_TESTED") {
    return { outcome: "CURRENT_RC_AUDIT_TESTED", productionReady: false };
  }
  if (claim === "T10_COMPLETE") {
    return { outcome: "REJECTED", reason: "T10_COMPLETE_WITHHELD" };
  }
  return { outcome: "REJECTED", reason: "PRODUCTION_READY_WITHHELD" };
}

export function runSyntheticReleaseCatalogDrill(): {
  ok: true;
  classification: "SYNTHETIC_TEST_ONLY";
  evidenceGrade: "TESTED";
  artifacts: readonly ReleaseArtifactId[];
  withheld: readonly string[];
  notClaimed: readonly string[];
} {
  const digest = evaluateReleaseArtifact("IMAGE_DIGEST");
  const sbom = evaluateReleaseArtifact("SBOM");
  if (
    digest.outcome !== "REJECTED" ||
    digest.reason !== "UNAVAILABLE_RELEASE_ARTIFACT" ||
    sbom.outcome !== "REJECTED"
  ) {
    throw new Error("image digest and SBOM must stay withheld unless produced");
  }
  const complete = evaluateT10Claim("T10_COMPLETE");
  const ready = evaluateT10Claim("PRODUCTION_READY");
  if (
    complete.outcome !== "REJECTED" ||
    complete.reason !== "T10_COMPLETE_WITHHELD" ||
    ready.outcome !== "REJECTED"
  ) {
    throw new Error("T-10 complete and PRODUCTION-READY must stay withheld");
  }
  return {
    ok: true,
    classification: "SYNTHETIC_TEST_ONLY",
    evidenceGrade: "TESTED",
    artifacts: requiredReleaseArtifacts,
    withheld: ["IMAGE_DIGEST", "SBOM", "LICENSE_INVENTORY"],
    notClaimed: ["PRODUCTION-READY", "INTEGRATION-VERIFIED", "E2E-VERIFIED"],
  };
}
