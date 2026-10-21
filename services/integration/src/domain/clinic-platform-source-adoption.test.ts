import { describe, expect, it } from "vitest";
import type { PlatformKnowledgeSourceVersion } from "./platform-knowledge-source.js";
import {
  applyAdoptionDecision,
  assertCasMatch,
  clinicPlatformSourceAdoptionCopy,
  clinicPlatformSourceAdoptionOperationPayload,
  defaultPendingAdoption,
  evaluateSelectedPlatformSourceForAdoption,
  hashClinicPlatformSourceAdoptionPayload,
  mapCatalogKindToSourceKind,
  nextAdoptionStatus,
  projectPublicAdoption,
  validateAdoptionDecisionInput,
} from "./clinic-platform-source-adoption.js";

const SHA = "a".repeat(64);
const NOW = new Date("2026-10-21T12:00:00.000Z");

function readySource(
  overrides: Partial<PlatformKnowledgeSourceVersion> = {},
): PlatformKnowledgeSourceVersion {
  return {
    sourceId: "src-pharma-1",
    versionId: "ver-pharma-1",
    sourceKind: "PHARMACOPOEIA",
    title: "假设药典元数据（单元测试）",
    publisher: "AI Clinic OS assumed first-party unit fixture",
    versionLabel: "aci0482-assumed-v1",
    effectiveDate: "2026-01-01",
    validUntil: "2027-01-01T00:00:00.000Z",
    applicability: "假设单元测试出处元数据，不替代法定正文或剂量",
    contentSha256: SHA,
    chapter: "通则",
    pageOrParagraph: "p.1",
    sourceUrl: "https://example.invalid/docs/pharmacopoeia-v1",
    licenseKind: "FIRST_PARTY_LICENSED",
    licenseScope: "PLATFORM_SHARED",
    licenseReference: "license://assumed-first-party/v1",
    licenseStatus: "AUTHORIZED",
    reviewStatus: "APPROVED",
    publicationStatus: "ACTIVE",
    importedBy: "importer-a",
    reviewedBy: "independent-reviewer",
    reviewedAt: "2026-09-01T00:00:00.000Z",
    currentlyEligible: true,
    isSyntheticTestOnly: false,
    ...overrides,
  };
}

describe("clinic-platform-source-adoption domain", () => {
  it("maps catalogKind exactly to existing sourceKind and accepts product instruction key", () => {
    expect(mapCatalogKindToSourceKind("PLATFORM_PHARMACOPOEIA")).toBe(
      "PHARMACOPOEIA",
    );
    expect(mapCatalogKindToSourceKind("PLATFORM_OFFICIAL_GUIDANCE")).toBe(
      "OFFICIAL_GUIDANCE",
    );
    expect(mapCatalogKindToSourceKind("PLATFORM_CLASSIC")).toBe("CLASSIC");
    expect(
      validateAdoptionDecisionInput({
        catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
        sourceId: "x",
        versionId: "y",
        contentSha256: SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "clinic scope",
      }),
    ).toMatchObject({
      ok: true,
      catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    });
    expect(
      validateAdoptionDecisionInput({
        catalogKind: "PLATFORM_UNKNOWN_KIND",
        sourceId: "x",
        versionId: "y",
        contentSha256: SHA,
        decision: "ADOPT",
        expectedStatus: "PENDING",
        expectedRevision: 0,
        applicability: "clinic scope",
      }),
    ).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_UNSUPPORTED_KIND",
    });
  });

  it("defaults missing row to PENDING revision 0; ready≠ADOPTED", () => {
    const pending = defaultPendingAdoption({
      tenantId: "t1",
      clinicId: "c1",
      catalogKind: "PLATFORM_PHARMACOPOEIA",
      sourceId: "src-pharma-1",
      versionId: "ver-pharma-1",
      contentSha256: SHA,
    });
    expect(pending.status).toBe("PENDING");
    expect(pending.revision).toBe(0);
    const gate = evaluateSelectedPlatformSourceForAdoption({
      catalogKind: "PLATFORM_PHARMACOPOEIA",
      sourceId: "src-pharma-1",
      versionId: "ver-pharma-1",
      contentSha256: SHA,
      records: [readySource()],
      now: NOW,
    });
    expect(gate.currentlyEligible).toBe(true);
    const projected = projectPublicAdoption({
      record: pending,
      platformGate: gate,
    });
    expect(projected.status).toBe("PENDING");
    expect(projected.effectiveForClinic).toBe(false);
    expect(projected.clinicalSuggestionsEnabled).toBe(false);
  });

  it("enforces explicit transitions and CAS/ABA revision", () => {
    expect(nextAdoptionStatus("PENDING", "ADOPT")).toEqual({
      ok: true,
      next: "ADOPTED",
    });
    expect(nextAdoptionStatus("PENDING", "REJECT")).toEqual({
      ok: true,
      next: "REJECTED",
    });
    expect(nextAdoptionStatus("ADOPTED", "REVOKE")).toEqual({
      ok: true,
      next: "REVOKED",
    });
    expect(nextAdoptionStatus("ADOPTED", "ADOPT").ok).toBe(false);
    expect(nextAdoptionStatus("REJECTED", "ADOPT")).toEqual({
      ok: true,
      next: "ADOPTED",
    });
    expect(nextAdoptionStatus("REVOKED", "ADOPT")).toEqual({
      ok: true,
      next: "ADOPTED",
    });
    expect(nextAdoptionStatus("REJECTED", "REJECT").ok).toBe(false);
    expect(nextAdoptionStatus("PENDING", "REVOKE").ok).toBe(false);

    const current = {
      ...defaultPendingAdoption({
        tenantId: "t1",
        clinicId: "c1",
        catalogKind: "PLATFORM_CLASSIC" as const,
        sourceId: "s",
        versionId: "v",
        contentSha256: SHA,
      }),
      revision: 2,
      status: "ADOPTED" as const,
      applicability: "old",
    };
    expect(
      assertCasMatch({
        current,
        expectedStatus: "ADOPTED",
        expectedRevision: 2,
      }),
    ).toBe(true);
    expect(
      assertCasMatch({
        current,
        expectedStatus: "ADOPTED",
        expectedRevision: 1,
      }),
    ).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
    });
    expect(
      assertCasMatch({
        current,
        expectedStatus: "PENDING",
        expectedRevision: 2,
      }),
    ).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
    });
  });

  it("denies ADOPT on hash/kind/missing/synthetic/license/expiry/conflict; allows REJECT while ineligible", () => {
    expect(
      evaluateSelectedPlatformSourceForAdoption({
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "missing",
        versionId: "v",
        contentSha256: SHA,
        records: [readySource()],
        now: NOW,
      }).reason,
    ).toBe("missing");

    expect(
      evaluateSelectedPlatformSourceForAdoption({
        catalogKind: "PLATFORM_CLASSIC",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        records: [readySource()],
        now: NOW,
      }).reason,
    ).toBe("kind-mismatch");

    expect(
      evaluateSelectedPlatformSourceForAdoption({
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: "b".repeat(64),
        records: [readySource()],
        now: NOW,
      }).reason,
    ).toBe("hash-mismatch");

    expect(
      evaluateSelectedPlatformSourceForAdoption({
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        records: [
          readySource({
            isSyntheticTestOnly: true,
            licenseKind: "SYNTHETIC_TEST_ONLY",
          }),
        ],
        now: NOW,
      }).reason,
    ).toBe("synthetic");

    expect(
      evaluateSelectedPlatformSourceForAdoption({
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        records: [
          readySource({ licenseStatus: "MISSING", licenseReference: null }),
        ],
        now: NOW,
      }).currentlyEligible,
    ).toBe(false);

    expect(
      evaluateSelectedPlatformSourceForAdoption({
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        records: [readySource({ validUntil: "2026-01-01T00:00:00.000Z" })],
        now: NOW,
      }).reason,
    ).toBe("expired");

    expect(
      evaluateSelectedPlatformSourceForAdoption({
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
        records: [readySource({ effectiveDate: "2027-01-01" })],
        now: NOW,
      }).reason,
    ).toBe("not-yet-effective");

    const conflictGate = evaluateSelectedPlatformSourceForAdoption({
      catalogKind: "PLATFORM_PHARMACOPOEIA",
      sourceId: "src-pharma-1",
      versionId: "ver-pharma-1",
      contentSha256: SHA,
      records: [
        readySource(),
        readySource({
          versionId: "ver-pharma-2",
          versionLabel: "aci0482-assumed-v2",
          contentSha256: "c".repeat(64),
        }),
      ],
      now: NOW,
    });
    expect(conflictGate.catalogState).toBe("conflict");
    expect(conflictGate.currentlyEligible).toBe(false);

    const ineligible = evaluateSelectedPlatformSourceForAdoption({
      catalogKind: "PLATFORM_PHARMACOPOEIA",
      sourceId: "src-pharma-1",
      versionId: "ver-pharma-1",
      contentSha256: SHA,
      records: [readySource({ currentlyEligible: false })],
      now: NOW,
    });
    const rejected = applyAdoptionDecision({
      current: defaultPendingAdoption({
        tenantId: "t1",
        clinicId: "c1",
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
      }),
      decision: "REJECT",
      expectedStatus: "PENDING",
      expectedRevision: 0,
      applicability: "clinic rejects while platform invalid",
      decisionNote: null,
      platformGate: ineligible,
      practitionerReference: "PractitionerRole/doc-1",
      actorId: "doctor-1",
      decidedAt: NOW.toISOString(),
      correlationId: "corr-1",
    });
    expect(rejected.ok).toBe(true);
    if (!rejected.ok) return;
    expect(rejected.next.status).toBe("REJECTED");
    expect(
      clinicPlatformSourceAdoptionCopy.withdrawalAllowedWhileIneligible,
    ).toMatch(/撤回/);
  });

  it("ADOPT requires platform eligible; historical ADOPTED stays status but effectiveForClinic false when later ineligible", () => {
    const gate = evaluateSelectedPlatformSourceForAdoption({
      catalogKind: "PLATFORM_PHARMACOPOEIA",
      sourceId: "src-pharma-1",
      versionId: "ver-pharma-1",
      contentSha256: SHA,
      records: [readySource({ currentlyEligible: false })],
      now: NOW,
    });
    const denied = applyAdoptionDecision({
      current: defaultPendingAdoption({
        tenantId: "t1",
        clinicId: "c1",
        catalogKind: "PLATFORM_PHARMACOPOEIA",
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
      }),
      decision: "ADOPT",
      expectedStatus: "PENDING",
      expectedRevision: 0,
      applicability: "want adopt",
      decisionNote: null,
      platformGate: gate,
      practitionerReference: "PractitionerRole/doc-1",
      actorId: "doctor-1",
      decidedAt: NOW.toISOString(),
      correlationId: "corr-1",
    });
    expect(denied).toMatchObject({
      ok: false,
      code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_INELIGIBLE",
    });

    const adopted = {
      ...defaultPendingAdoption({
        tenantId: "t1",
        clinicId: "c1",
        catalogKind: "PLATFORM_PHARMACOPOEIA" as const,
        sourceId: "src-pharma-1",
        versionId: "ver-pharma-1",
        contentSha256: SHA,
      }),
      status: "ADOPTED" as const,
      revision: 1,
      applicability: "clinic A",
      practitionerReference: "PractitionerRole/doc-1",
      actorId: "doctor-1",
      decidedAt: NOW.toISOString(),
    };
    const projected = projectPublicAdoption({
      record: adopted,
      platformGate: gate,
    });
    expect(projected.status).toBe("ADOPTED");
    expect(projected.effectiveForClinic).toBe(false);
    expect(projected.clinicalSuggestionsEnabled).toBe(false);
  });

  it("hashes canonical payload including expectedRevision/status/applicability/note", () => {
    const payload = clinicPlatformSourceAdoptionOperationPayload({
      tenantId: "t1",
      clinicId: "c1",
      catalogKind: "PLATFORM_OFFICIAL_GUIDANCE",
      sourceId: "s",
      versionId: "v",
      contentSha256: SHA,
      decision: "ADOPT",
      expectedStatus: "PENDING",
      expectedRevision: 0,
      applicability: "adult outpatient",
      decisionNote: "note",
    });
    const a = hashClinicPlatformSourceAdoptionPayload(payload);
    const b = hashClinicPlatformSourceAdoptionPayload({
      ...payload,
      expectedRevision: 1,
    });
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(a).not.toBe(b);
  });
});
