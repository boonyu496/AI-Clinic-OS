import { describe, expect, it } from "vitest";
import { InMemoryKnowledgeReferenceCatalogRepository } from "../adapters/construction/in-memory-knowledge-reference-catalog-repository.js";
import {
  hashWesternKnowledgeContent,
  stageWesternKnowledgeRelease,
  westernKnowledgeIngestionCopy,
  type StageWesternKnowledgeCommand,
  type WesternKnowledgeDrugInput,
} from "./knowledge-western-ingestion.js";

const western: WesternKnowledgeDrugInput = {
  id: "drug-west-1",
  drugType: "WESTERN",
  genericName: "合成示范西药",
  pinyin: "hechengshifanxiyao",
  approvalNumber: "国药准字H00000000",
  nedlCode: "SYN-001",
  dosageForm: "片剂",
  strength: "0.25g",
  manufacturer: "SYNTHETIC_TEST_ONLY",
  dataSource: "NEDL_NMPA_MERGED_FIXTURE",
};

const patent: WesternKnowledgeDrugInput = {
  id: "drug-patent-1",
  drugType: "TCM_PATENT",
  genericName: "合成示范中成药",
  nedlCode: "SYN-002",
  dosageForm: "颗粒剂",
  dataSource: "NEDL_SYNTHETIC",
};

function command(
  overrides: Partial<StageWesternKnowledgeCommand> = {},
): StageWesternKnowledgeCommand {
  return {
    releaseId: "rel-1",
    auditId: "aud-1",
    tenantId: "ten_a",
    clinicId: "cli_a",
    datasetId: "nedl-2026-synthetic",
    sourceKind: "SYNTHETIC_TEST_ONLY",
    title: "合成基本药物目录夹具",
    publisher: "AI Clinic OS synthetic NEDL fixture",
    versionLabel: "wp21-v1",
    licenseKind: "SYNTHETIC_TEST_ONLY",
    actorId: "importer@host",
    actorRole: "PLATFORM_ADMIN",
    correlationId: "corr-wp21",
    importedAt: "2026-09-17T00:00:00.000Z",
    drugs: [western, patent],
    existingContent: [],
    ...overrides,
  };
}

describe("stageWesternKnowledgeRelease", () => {
  it("stages merged NEDL/NMPA fixture rows as DRAFT and not a patient record", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const result = stageWesternKnowledgeRelease(command());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.release.status).toBe("STAGED");
    expect(result.release.reviewStatus).toBe("DRAFT");
    expect(result.release.isPatientRecord).toBe(false);
    expect(result.drugs).toHaveLength(2);
    expect(result.drugs.every((row) => row.reviewStatus === "DRAFT")).toBe(
      true,
    );
    expect(result.drugs.every((row) => row.isPatientRecord === false)).toBe(
      true,
    );
    expect(result.audit.eventType).toBe("KNOWLEDGE_RELEASE_IMPORTED");
    await repository.saveStagedRelease(result);
    await expect(
      repository.listDrugs({
        tenantId: "ten_b",
        clinicId: "cli_b",
        releaseId: "rel-1",
      }),
    ).resolves.toEqual([]);
  });

  it("keeps content hashes stable and clinic-isolated", () => {
    const left = hashWesternKnowledgeContent({
      datasetId: "nedl-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      drugs: [patent, western],
    });
    const right = hashWesternKnowledgeContent({
      datasetId: "nedl-2026-synthetic",
      sourceKind: "SYNTHETIC_TEST_ONLY",
      licenseKind: "SYNTHETIC_TEST_ONLY",
      drugs: [western, patent],
    });
    expect(left).toBe(right);
    expect(left).toHaveLength(64);

    const sameClinic = stageWesternKnowledgeRelease(
      command({
        existingContent: [
          { tenantId: "ten_a", clinicId: "cli_a", contentSha256: left },
        ],
      }),
    );
    expect(sameClinic).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_CONTENT_HASH_CONFLICT",
    });

    const otherClinic = stageWesternKnowledgeRelease(
      command({
        tenantId: "ten_b",
        clinicId: "cli_b",
        existingContent: [
          { tenantId: "ten_a", clinicId: "cli_a", contentSha256: left },
        ],
      }),
    );
    expect(otherClinic.ok).toBe(true);
  });

  it("refuses live sources, activation, review promotion, herbs, and label prose", async () => {
    const repository = new InMemoryKnowledgeReferenceCatalogRepository();
    const cases = [
      [command({ liveNmpa: true }), "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED"],
      [command({ liveNedlPdf: true }), "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED"],
      [command({ githubClone: true }), "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED"],
      [
        command({ requestedReviewStatus: "APPROVED" }),
        "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
      ],
      [
        command({ requestedReleaseStatus: "ACTIVE" }),
        "KNOWLEDGE_ACTIVATION_NOT_AUTHORIZED",
      ],
      [
        command({
          drugs: [{ ...western, drugType: "TCM_HERB" }],
        }),
        "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
      ],
      [
        command({
          drugs: [western, { ...western, id: "drug-west-2" }],
        }),
        "KNOWLEDGE_AMBIGUOUS_IDENTITY",
      ],
      [
        command({
          drugs: [{ ...western, indications: "用于合成测试的说明书正文" }],
        }),
        "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
      ],
      [command({ drugs: [] }), "KNOWLEDGE_EMPTY_RELEASE"],
      [
        command({ tenantId: undefined, clinicId: undefined }),
        "KNOWLEDGE_SCOPE_REQUIRED",
      ],
    ] as const;

    for (const [index, [input, code]] of cases.entries()) {
      const result = stageWesternKnowledgeRelease(input);
      expect(result).toMatchObject({ ok: false, code });
      if (!result.ok && result.audit.tenantId && result.audit.clinicId) {
        await repository.persistAudit({
          ...result.audit,
          id: `aud-${index + 1}`,
        });
      }
    }

    expect(
      stageWesternKnowledgeRelease(command({ liveNmpa: true })),
    ).toMatchObject({
      message: westernKnowledgeIngestionCopy.liveRefused,
    });
  });

  it("stages official public-policy identity as DRAFT and refuses SYN- mix", () => {
    const official = stageWesternKnowledgeRelease(
      command({
        datasetId: "nedl-2026-identity",
        sourceKind: "OFFICIAL",
        licenseKind: "OFFICIAL_PUBLIC_NOTICE",
        title: "国家基本药物目录公开身份",
        publisher: "National Essential Drug List public notice",
        drugs: [
          {
            id: "drug-official-1",
            drugType: "WESTERN",
            genericName: "阿莫西林",
            nedlCode: "NEDL-W-001",
            dataSource: "NEDL_2026",
          },
          {
            id: "drug-official-2",
            drugType: "TCM_PATENT",
            genericName: "复方丹参片",
            nedlCode: "NEDL-P-001",
            dataSource: "NEDL_NMPA_PUBLIC",
            approvalNumber: "国药准字H00000001",
          },
        ],
      }),
    );
    expect(official.ok).toBe(true);
    if (!official.ok) return;
    expect(official.release.reviewStatus).toBe("DRAFT");
    expect(official.release.status).toBe("STAGED");
    expect(official.release.licenseKind).toBe("OFFICIAL_PUBLIC_NOTICE");
    expect(official.audit.eventType).toBe("KNOWLEDGE_RELEASE_IMPORTED");

    expect(
      stageWesternKnowledgeRelease(
        command({
          datasetId: "nedl-2026-identity",
          sourceKind: "OFFICIAL",
          licenseKind: "OFFICIAL_PUBLIC_NOTICE",
          drugs: [{ ...western, dataSource: "NEDL_2026" }],
        }),
      ),
    ).toMatchObject({
      ok: false,
      code: "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
    });
  });
});
