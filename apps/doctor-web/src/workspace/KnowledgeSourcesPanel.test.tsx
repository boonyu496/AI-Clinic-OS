import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KnowledgeSourcesPanel } from "./KnowledgeSourcesPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("KnowledgeSourcesPanel", () => {
  it("shows not-configured abstention instead of inventing a pharmacopeia", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            state: "not-configured",
            sources: [],
            abstention: {
              code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
              message:
                "本诊所尚未登记可展示的知识来源。系统不会编造药典、卫健委指南或说明书正文。请继续手工病历和开方。",
            },
            isPatientRecord: false,
            platformSources: {
              state: "not-configured",
              sources: [],
              abstention: {
                code: "PLATFORM_KNOWLEDGE_SOURCE_NOT_CONFIGURED",
                message:
                  "平台尚未登记可展示的药典、官方指南或古籍来源。系统不会编造正文或说明书剂量。",
              },
              ownershipScope: "PLATFORM",
              isPatientRecord: false,
            },
          },
        }),
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(
      await screen.findByText(/本诊所尚未登记可展示的知识来源/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/平台尚未登记可展示的药典、官方指南或古籍来源/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/平台与本诊所均无可用已审核来源时，请继续手工接诊/),
    ).toBeInTheDocument();
    expect(screen.queryByText("中国药典")).not.toBeInTheDocument();
  });

  it("expands publisher, license, archive and reviewer in one interaction", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            state: "ready",
            sources: [
              {
                id: "src-1",
                knowledgeDomain: "KB-DRUG-OFFICIAL",
                sourceKind: "SYNTHETIC_TEST_ONLY",
                title: "合成阿莫西林说明书摘要",
                publisher: "AI Clinic OS first-party synthetic leaflet pack",
                version: "aci0128-leaflet-v1",
                publicationDate: "2026-09-08",
                applicability: "合成测试发药核对，不替代法定说明书",
                licenseKind: "SYNTHETIC_TEST_ONLY",
                sourceUrl: null,
                archiveReference: "synth-leaflet-amox-v1",
                chapter: "用法",
                pageOrParagraph: "p.1",
                reviewer: "synthetic-reviewer",
                documentStatus: "PUBLISHED",
                isPatientRecord: false,
              },
            ],
            abstention: null,
            isPatientRecord: false,
            platformSources: {
              state: "unavailable",
              sources: [],
              abstention: {
                code: "PLATFORM_KNOWLEDGE_SOURCE_UNAVAILABLE",
                message:
                  "平台通用来源清单暂不可用。本诊所已登记来源与手工接诊仍可继续。",
              },
              ownershipScope: "PLATFORM",
              isPatientRecord: false,
            },
          },
        }),
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(
      await screen.findByText("合成阿莫西林说明书摘要 · aci0128-leaflet-v1"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("AI Clinic OS first-party synthetic leaflet pack"),
    ).toBeInTheDocument();
    expect(screen.getByText("synth-leaflet-amox-v1")).toBeInTheDocument();
    expect(screen.getByText("synthetic-reviewer")).toBeInTheDocument();
    expect(
      screen.getByText(/本诊所资料可用；平台通用来源暂不可用/),
    ).toBeInTheDocument();
  });

  it("groups platform ready sources separately and does not claim no sources overall", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            state: "not-configured",
            sources: [],
            abstention: {
              code: "KNOWLEDGE_SOURCE_NOT_CONFIGURED",
              message:
                "本诊所尚未登记可展示的知识来源。系统不会编造药典、卫健委指南或说明书正文。请继续手工病历和开方。",
            },
            isPatientRecord: false,
            platformSources: {
              state: "ready",
              sources: [
                {
                  sourceId: "plat-pharmacopoeia-1",
                  versionId: "ver-pharmacopoeia-1",
                  sourceKind: "PHARMACOPOEIA",
                  title: "合成药典条目（测试）",
                  publisher: "AI Clinic OS synthetic pharmacopoeia fixture",
                  versionLabel: "aci0479-synth-v1",
                  effectiveDate: "2026-01-01",
                  validUntil: "2027-01-01T00:00:00.000Z",
                  applicability: "合成测试出处元数据，不替代法定药典或剂量",
                  contentSha256: "a".repeat(64),
                  chapter: "通则",
                  pageOrParagraph: "p.1",
                  sourceUrl:
                    "https://example.invalid/synthetic-fixture/pharmacopoeia-v1",
                  licenseKind: "SYNTHETIC_TEST_ONLY",
                  licenseScope: "PLATFORM_SHARED",
                  licenseStatus: "AUTHORIZED",
                  reviewStatus: "APPROVED",
                  publicationStatus: "ACTIVE",
                  reviewedBy: "independent-reviewer",
                  reviewedAt: "2026-09-01T00:00:00.000Z",
                  ownershipScope: "PLATFORM",
                  isPatientRecord: false,
                  isSyntheticTestOnly: true,
                },
              ],
              abstention: null,
              ownershipScope: "PLATFORM",
              isPatientRecord: false,
            },
          },
        }),
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(await screen.findByLabelText("平台通用资料")).toBeInTheDocument();
    expect(screen.getByLabelText("本诊所资料")).toBeInTheDocument();
    expect(
      screen.getByText("合成药典条目（测试） · aci0479-synth-v1"),
    ).toBeInTheDocument();
    expect(screen.getByText("药典")).toBeInTheDocument();
    expect(
      screen.getByText(/药典、官方指南与古籍保持类别展示/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/平台通用资料可用；本诊所私有来源暂不可用/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/平台与本诊所均无可用已审核来源/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/无已审核来源可用时/)).not.toBeInTheDocument();
  });

  it("keeps old responses without platformSources compatible", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            state: "ready",
            sources: [
              {
                id: "src-legacy",
                knowledgeDomain: "KB-INTERNAL",
                sourceKind: "INTERNAL",
                title: "旧诊所来源",
                publisher: "clinic-a",
                version: "v1",
                publicationDate: "2026-09-08",
                applicability: "本诊所",
                licenseKind: "FIRST_PARTY_CLINIC_AUTHORED",
                sourceUrl: null,
                archiveReference: "legacy-1",
                chapter: null,
                pageOrParagraph: null,
                reviewer: "doctor-a",
                documentStatus: "PUBLISHED",
                isPatientRecord: false,
              },
            ],
            abstention: null,
            isPatientRecord: false,
          },
        }),
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(await screen.findByText("旧诊所来源 · v1")).toBeInTheDocument();
    expect(screen.getByText(/旧客户端未返回平台来源对象/)).toBeInTheDocument();
  });
});
