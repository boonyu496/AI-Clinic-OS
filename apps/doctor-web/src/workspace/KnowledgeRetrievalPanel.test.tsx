import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KnowledgeRetrievalPanel } from "./KnowledgeRetrievalPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("KnowledgeRetrievalPanel", () => {
  it("searches published identity and never labels results as medication candidates", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        expect(String(url)).toContain("/v1/knowledge/search");
        expect(init?.method).toBe("POST");
        expect(String(init?.body)).not.toContain("patientId");
        return {
          ok: true,
          json: async () => ({
            data: {
              state: "ready",
              profile: {
                profileId: "clinic.p0.combined-default.v1",
                name: "中西医结合诊所默认",
              },
              items: [
                {
                  evidenceId: "rel-1:drug:SYN-001",
                  chunkId: "rel-1:drug:SYN-001:identity",
                  knowledgeDomain: "KB-DRUG-OFFICIAL",
                  sourceType: "KB-DRUG-OFFICIAL",
                  title: "合成示范西药",
                  version: "wp21-v1",
                  displayLabel: "药品说明书/药典标准",
                  snippet: "合成示范西药（SYN-001）",
                  code: "SYN-001",
                  identityKind: "drug",
                  releaseId: "rel-1",
                  contentSha256: "a".repeat(64),
                  originalSource: "synthetic",
                  keywordScore: 1,
                  vectorScore: null,
                  weightedScore: 1,
                  isL4Candidate: false,
                  assistanceOnly: true,
                },
              ],
              abstention: null,
              retrievalMode: "KEYWORD_ONLY",
              embedding: {
                available: false,
                model: null,
                syntheticTestOnly: false,
              },
              isPatientRecord: false,
              isL4: false,
              assistanceOnly: true,
            },
          }),
        };
      }),
    );

    render(<KnowledgeRetrievalPanel />);
    fireEvent.change(screen.getByLabelText("检索词"), {
      target: { value: "合成示范西药" },
    });
    fireEvent.click(screen.getByRole("button", { name: "检索出处" }));

    await waitFor(() => {
      expect(screen.getByText(/合成示范西药 · SYN-001/)).toBeTruthy();
    });
    expect(screen.getByText("药品说明书/药典标准")).toBeTruthy();
    expect(screen.getByText("当前仅关键词检索，向量检索未配置。")).toBeTruthy();
    expect(screen.queryByText("推荐用药")).toBeNull();
    expect(screen.queryByText("L4")).toBeNull();
  });

  it("shows structured abstention without inventing results", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: {
            state: "empty",
            profile: {
              profileId: "clinic.p0.combined-default.v1",
              name: "中西医结合诊所默认",
            },
            items: [],
            abstention: {
              code: "EMPTY_PUBLISHED_KNOWLEDGE",
              message:
                "本诊所还没有已审核发布的知识参考。请先完成知识审核，或继续手工病历和开方。",
            },
            retrievalMode: "KEYWORD_ONLY",
            embedding: {
              available: false,
              model: null,
              syntheticTestOnly: false,
            },
            isPatientRecord: false,
            isL4: false,
            assistanceOnly: true,
          },
        }),
      })),
    );

    render(<KnowledgeRetrievalPanel />);
    fireEvent.change(screen.getByLabelText("检索词"), {
      target: { value: "合成示范西药" },
    });
    fireEvent.click(screen.getByRole("button", { name: "检索出处" }));

    await waitFor(() => {
      expect(screen.getByText(/本诊所还没有已审核发布的知识参考/)).toBeTruthy();
    });
    expect(screen.queryByRole("listitem")).toBeNull();
  });
});
