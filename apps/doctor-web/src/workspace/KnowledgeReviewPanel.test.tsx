import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KnowledgeReviewPanel } from "./KnowledgeReviewPanel";

const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const REVIEW_AUDIT = "bbbbbbbb-2222-4222-8222-222222222222";
const PUBLISH_AUDIT = "dddddddd-4444-4444-8444-444444444444";

const draftRelease = {
  id: RELEASE_ID,
  datasetId: "nedl-2026-synthetic",
  title: "合成西药夹具",
  sourceKind: "SYNTHETIC_TEST_ONLY",
  licenseKind: "SYNTHETIC_TEST_ONLY",
  rowCount: 1,
  status: "STAGED",
  reviewStatus: "DRAFT",
  importedAt: "2026-09-17T00:00:00.000Z",
  reviewedAt: null,
  publishedClinicScoped: false,
  isPatientRecord: false as const,
  isL4: false as const,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("KnowledgeReviewPanel", () => {
  it("requires review then publish as two clinic-scoped actions", async () => {
    const uuids = [REVIEW_AUDIT, PUBLISH_AUDIT];
    vi.spyOn(crypto, "randomUUID").mockImplementation(
      () =>
        (uuids.shift() ?? PUBLISH_AUDIT) as ReturnType<
          typeof crypto.randomUUID
        >,
    );
    let reviewStatus = "DRAFT";
    let status = "STAGED";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (
          url.includes("/v1/knowledge/releases/") &&
          method === "POST" &&
          url.endsWith("/review")
        ) {
          reviewStatus = "APPROVED";
          return {
            ok: true,
            json: async () => ({
              data: {
                release: { ...draftRelease, reviewStatus },
                isPatientRecord: false,
                isL4: false,
              },
            }),
          };
        }
        if (
          url.includes("/v1/knowledge/releases/") &&
          method === "POST" &&
          url.endsWith("/publish")
        ) {
          status = "ACTIVE";
          return {
            ok: true,
            json: async () => ({
              data: {
                release: {
                  ...draftRelease,
                  reviewStatus: "APPROVED",
                  status,
                  publishedClinicScoped: true,
                },
                isPatientRecord: false,
                isL4: false,
              },
            }),
          };
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                release: {
                  ...draftRelease,
                  reviewStatus,
                  status,
                  publishedClinicScoped: status === "ACTIVE",
                },
                identityRows: [
                  {
                    kind: "drug",
                    code: "SYN-001",
                    displayName: "合成示范西药",
                  },
                ],
                isPatientRecord: false,
                isL4: false,
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            data: {
              releases: [
                {
                  ...draftRelease,
                  reviewStatus,
                  status,
                  publishedClinicScoped: status === "ACTIVE",
                },
              ],
              isPatientRecord: false,
              isL4: false,
            },
          }),
        };
      }),
    );

    render(<KnowledgeReviewPanel />);
    expect(
      await screen.findByRole("button", { name: "合成西药夹具 · 待审核草稿" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "合成西药夹具 · 待审核草稿" }),
    );
    expect(
      await screen.findByText("drug · SYN-001 · 合成示范西药"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/黄帝内经全文/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    expect(
      await screen.findByRole("button", {
        name: "合成西药夹具 · 已审核，待发布",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "发布为本诊所参考" }));
    expect(
      await screen.findByRole("heading", {
        name: "合成西药夹具 · 已发布为本诊所参考（不是平台公开，不是 L4）",
      }),
    ).toBeInTheDocument();
    const fetchMock = vi.mocked(fetch);
    const bodies = fetchMock.mock.calls
      .filter(([, options]) => options?.method === "POST")
      .map(([, options]) => JSON.parse(String(options?.body)));
    expect(bodies).toEqual([
      { decision: "APPROVE", auditId: REVIEW_AUDIT },
      { auditId: PUBLISH_AUDIT },
    ]);
  });
});
