import { describe, expect, it } from "vitest";
import {
  evaluateCurrentRcAudit,
  evaluateHistoricalAuditClaim,
  evaluateReleaseArtifact,
  evaluateT10Claim,
  integrationMigrationCatalog,
  releaseSupplyChainPin,
  requiredReleaseArtifacts,
  runSyntheticReleaseCatalogDrill,
} from "./release-supply-chain-policy.js";

describe("release supply-chain pin", () => {
  it("requires a current RC audit and withholds image digest and SBOM", () => {
    expect(releaseSupplyChainPin).toMatchObject({
      historicalAudit: "ACI-0151/ACI-0152",
      currentRcAudit: "REQUIRED",
      imageDigest: "WITHHELD",
      sbom: "WITHHELD",
      productionReady: false,
    });
    expect(requiredReleaseArtifacts).toHaveLength(6);
    expect(integrationMigrationCatalog).toMatchObject({
      first: "0001_create_integration_id_mapping.sql",
      last: "0029_create_ops_inventory_reminder_audit.sql",
      count: 29,
      frozenProductionImage: false,
    });
  });
});

describe("artifact and claim gates", () => {
  it("catalogs migrations, allows software scans, and rejects unproduced artifacts", () => {
    expect(evaluateReleaseArtifact("MIGRATION_MANIFEST")).toEqual({
      outcome: "CATALOGED",
    });
    expect(evaluateReleaseArtifact("SECRET_PHI_SCAN")).toEqual({
      outcome: "RUNNABLE_SOFTWARE_GATE",
    });
    expect(evaluateReleaseArtifact("CURRENT_RC_AUDIT")).toEqual({
      outcome: "RUNNABLE_SOFTWARE_GATE",
    });
    expect(evaluateReleaseArtifact("IMAGE_DIGEST")).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_RELEASE_ARTIFACT",
    });
    expect(evaluateReleaseArtifact("SBOM")).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_RELEASE_ARTIFACT",
    });
    expect(evaluateReleaseArtifact("LICENSE_INVENTORY")).toEqual({
      outcome: "REJECTED",
      reason: "UNAVAILABLE_RELEASE_ARTIFACT",
    });
  });

  it("keeps historical audits in the past and withholds go-live claims", () => {
    expect(evaluateHistoricalAuditClaim("THEN")).toEqual({
      outcome: "HISTORICAL_ONLY",
      workItems: "ACI-0151/ACI-0152",
    });
    expect(evaluateHistoricalAuditClaim("CURRENT_RC")).toEqual({
      outcome: "REJECTED",
      reason: "HISTORICAL_AUDIT_NOT_CURRENT_RC",
    });
    expect(
      evaluateCurrentRcAudit({
        ran: true,
        command: "pnpm audit --prod --audit-level=high",
      }),
    ).toEqual({ outcome: "CURRENT_RC_AUDIT_TESTED", productionReady: false });
    expect(
      evaluateCurrentRcAudit({
        ran: false,
        command: "pnpm audit --prod --audit-level=high",
      }),
    ).toEqual({ outcome: "REJECTED", reason: "CURRENT_RC_AUDIT_NOT_RUN" });
    expect(evaluateT10Claim("PRODUCTION_READY")).toEqual({
      outcome: "REJECTED",
      reason: "PRODUCTION_READY_WITHHELD",
    });
    expect(evaluateT10Claim("T10_COMPLETE")).toEqual({
      outcome: "REJECTED",
      reason: "T10_COMPLETE_WITHHELD",
    });
  });
});

describe("runSyntheticReleaseCatalogDrill", () => {
  it("lists required artifacts without claiming a production release", () => {
    const drill = runSyntheticReleaseCatalogDrill();
    expect(drill.ok).toBe(true);
    expect(drill.artifacts).toEqual([...requiredReleaseArtifacts]);
    expect(drill.withheld).toEqual(
      expect.arrayContaining(["IMAGE_DIGEST", "SBOM"]),
    );
    expect(drill.notClaimed).toEqual(
      expect.arrayContaining(["PRODUCTION-READY"]),
    );
  });
});
