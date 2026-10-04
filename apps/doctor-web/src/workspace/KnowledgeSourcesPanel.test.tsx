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
          },
        }),
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(
      await screen.findByText(/本诊所尚未登记可展示的知识来源/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/本诊所已授权资料中核对版本、出处和适用性/),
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
  });
});
