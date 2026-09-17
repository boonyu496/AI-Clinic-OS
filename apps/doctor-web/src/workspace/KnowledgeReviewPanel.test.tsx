import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClinicApiError } from "../api/clinic-api";
import { KnowledgeReviewPanel } from "./KnowledgeReviewPanel";
import {
  isKnowledgeWriteOutcomeUnknown,
  knowledgeWriteLanded,
} from "./knowledge-review-write";

const RELEASE_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const REVIEW_AUDIT = "bbbbbbbb-2222-4222-8222-222222222222";
const PUBLISH_AUDIT = "dddddddd-4444-4444-8444-444444444444";
const NEXT_AUDIT = "eeeeeeee-5555-4555-8555-555555555555";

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

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    json: async () => body,
  };
}

function stubUuids(ids: string[]) {
  const remaining = [...ids];
  vi.spyOn(crypto, "randomUUID").mockImplementation(
    () =>
      (remaining.shift() ?? NEXT_AUDIT) as ReturnType<typeof crypto.randomUUID>,
  );
}

function postCalls() {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([, options]) => options?.method === "POST")
    .map(([input, options]) => ({
      url: String(input),
      body: JSON.parse(String(options?.body)),
    }));
}

async function openDraft() {
  render(<KnowledgeReviewPanel />);
  fireEvent.click(
    await screen.findByRole("button", { name: "合成西药夹具 · 待审核草稿" }),
  );
  expect(
    await screen.findByText("drug · SYN-001 · 合成示范西药"),
  ).toBeInTheDocument();
}

describe("KnowledgeReviewPanel", () => {
  it("requires review then publish as two clinic-scoped actions", async () => {
    stubUuids([REVIEW_AUDIT, PUBLISH_AUDIT]);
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
          return jsonResponse({
            data: {
              release: { ...draftRelease, reviewStatus },
              isPatientRecord: false,
              isL4: false,
            },
          });
        }
        if (
          url.includes("/v1/knowledge/releases/") &&
          method === "POST" &&
          url.endsWith("/publish")
        ) {
          status = "ACTIVE";
          return jsonResponse({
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
          });
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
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
          });
        }
        return jsonResponse({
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
        });
      }),
    );

    await openDraft();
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
    expect(postCalls().map((item) => item.body)).toEqual([
      { decision: "APPROVE", auditId: REVIEW_AUDIT },
      { auditId: PUBLISH_AUDIT },
    ]);
  });

  it("keeps the original review auditId after OUTCOME_UNKNOWN and blocks a new-key retry", async () => {
    stubUuids([REVIEW_AUDIT, NEXT_AUDIT]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "POST" && url.endsWith("/review")) {
          return jsonResponse(
            {
              error: {
                code: "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN",
                message:
                  "知识审核提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。",
              },
            },
            false,
          );
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
            data: {
              release: draftRelease,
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
          });
        }
        return jsonResponse({
          data: {
            releases: [draftRelease],
            isPatientRecord: false,
            isL4: false,
          },
        });
      }),
    );

    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `操作 ID ${REVIEW_AUDIT}`,
    );
    expect(screen.getByRole("button", { name: "审核通过" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "核对批次状态" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    await waitFor(() => expect(postCalls()).toHaveLength(1));
    expect(postCalls()[0]?.body).toEqual({
      decision: "APPROVE",
      auditId: REVIEW_AUDIT,
    });
    expect(crypto.randomUUID).toHaveBeenCalledTimes(1);
  });

  it("keeps the original publish auditId after OUTCOME_UNKNOWN and blocks a new-key retry", async () => {
    stubUuids([REVIEW_AUDIT, PUBLISH_AUDIT, NEXT_AUDIT]);
    let reviewStatus = "DRAFT";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "POST" && url.endsWith("/review")) {
          reviewStatus = "APPROVED";
          return jsonResponse({
            data: {
              release: { ...draftRelease, reviewStatus },
              isPatientRecord: false,
              isL4: false,
            },
          });
        }
        if (method === "POST" && url.endsWith("/publish")) {
          return jsonResponse(
            {
              error: {
                code: "KNOWLEDGE_PUBLISH_OUTCOME_UNKNOWN",
                message:
                  "知识发布提交结果无法确认，请按原 auditId 核对批次状态，不要换新键盲重试。",
              },
            },
            false,
          );
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
            data: {
              release: { ...draftRelease, reviewStatus },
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
          });
        }
        return jsonResponse({
          data: {
            releases: [{ ...draftRelease, reviewStatus }],
            isPatientRecord: false,
            isL4: false,
          },
        });
      }),
    );

    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "发布为本诊所参考" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `操作 ID ${PUBLISH_AUDIT}`,
    );
    expect(
      screen.getByRole("button", { name: "发布为本诊所参考" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "发布为本诊所参考" }));
    await waitFor(() => expect(postCalls()).toHaveLength(2));
    expect(postCalls()[1]?.body).toEqual({ auditId: PUBLISH_AUDIT });
    expect(crypto.randomUUID).toHaveBeenCalledTimes(2);
  });

  it("treats a lost review HTTP response as unknown and does not mint a new auditId", async () => {
    stubUuids([REVIEW_AUDIT, NEXT_AUDIT]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "POST" && url.endsWith("/review")) {
          throw new TypeError("Failed to fetch");
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
            data: {
              release: draftRelease,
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
          });
        }
        return jsonResponse({
          data: {
            releases: [draftRelease],
            isPatientRecord: false,
            isL4: false,
          },
        });
      }),
    );

    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `操作 ID ${REVIEW_AUDIT}`,
    );
    expect(screen.getByRole("button", { name: "审核通过" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    await waitFor(() => expect(postCalls()).toHaveLength(1));
    expect(postCalls()[0]?.body.auditId).toBe(REVIEW_AUDIT);
  });

  it("treats a lost publish HTTP response as unknown and does not mint a new auditId", async () => {
    stubUuids([REVIEW_AUDIT, PUBLISH_AUDIT, NEXT_AUDIT]);
    let reviewStatus = "DRAFT";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "POST" && url.endsWith("/review")) {
          reviewStatus = "APPROVED";
          return jsonResponse({
            data: {
              release: { ...draftRelease, reviewStatus },
              isPatientRecord: false,
              isL4: false,
            },
          });
        }
        if (method === "POST" && url.endsWith("/publish")) {
          throw new TypeError("Failed to fetch");
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
            data: {
              release: { ...draftRelease, reviewStatus },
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
          });
        }
        return jsonResponse({
          data: {
            releases: [{ ...draftRelease, reviewStatus }],
            isPatientRecord: false,
            isL4: false,
          },
        });
      }),
    );

    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "发布为本诊所参考" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `操作 ID ${PUBLISH_AUDIT}`,
    );
    expect(
      screen.getByRole("button", { name: "发布为本诊所参考" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "发布为本诊所参考" }));
    await waitFor(() => expect(postCalls()).toHaveLength(2));
    expect(postCalls()[1]?.body.auditId).toBe(PUBLISH_AUDIT);
  });

  it("reconciles a landed review without retrying the original write", async () => {
    stubUuids([REVIEW_AUDIT, NEXT_AUDIT]);
    let reviewStatus = "DRAFT";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "POST" && url.endsWith("/review")) {
          reviewStatus = "APPROVED";
          return jsonResponse(
            {
              error: {
                code: "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN",
                message: "知识审核提交结果无法确认。",
              },
            },
            false,
          );
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
            data: {
              release: { ...draftRelease, reviewStatus },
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
          });
        }
        return jsonResponse({
          data: {
            releases: [{ ...draftRelease, reviewStatus }],
            isPatientRecord: false,
            isL4: false,
          },
        });
      }),
    );

    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    await screen.findByRole("button", { name: "核对批次状态" });
    fireEvent.click(screen.getByRole("button", { name: "核对批次状态" }));
    expect(
      await screen.findByRole("heading", {
        name: "合成西药夹具 · 已审核，待发布",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "核对批次状态" })).toBeNull();
    expect(postCalls()).toHaveLength(1);
  });

  it("allows a new write only after a human confirms the previous review was not seen", async () => {
    stubUuids([REVIEW_AUDIT, NEXT_AUDIT]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "POST" && url.endsWith("/review")) {
          return jsonResponse(
            {
              error: {
                code: "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN",
                message: "知识审核提交结果无法确认。",
              },
            },
            false,
          );
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
            data: {
              release: draftRelease,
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
          });
        }
        return jsonResponse({
          data: {
            releases: [draftRelease],
            isPatientRecord: false,
            isL4: false,
          },
        });
      }),
    );

    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "核对批次状态" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "确认未见提交后再操作" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `已确认未见操作 ID ${REVIEW_AUDIT}`,
    );
    expect(screen.getByRole("button", { name: "审核通过" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    await waitFor(() => expect(postCalls()).toHaveLength(2));
    expect(postCalls()[1]?.body.auditId).toBe(NEXT_AUDIT);
  });

  it("still allows a new auditId after an explicit audit failure", async () => {
    stubUuids([REVIEW_AUDIT, NEXT_AUDIT]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "POST" && url.endsWith("/review")) {
          return jsonResponse(
            {
              error: {
                code: "KNOWLEDGE_REVIEW_AUDIT_FAILED",
                message: "知识审核审计写入失败，未改变批次状态。",
              },
            },
            false,
          );
        }
        if (
          url.includes(`/v1/knowledge/releases/${RELEASE_ID}`) &&
          method === "GET"
        ) {
          return jsonResponse({
            data: {
              release: draftRelease,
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
          });
        }
        return jsonResponse({
          data: {
            releases: [draftRelease],
            isPatientRecord: false,
            isL4: false,
          },
        });
      }),
    );

    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "未改变批次状态",
    );
    expect(screen.getByRole("button", { name: "审核通过" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "审核通过" }));
    await waitFor(() => expect(postCalls()).toHaveLength(2));
    expect(postCalls().map((item) => item.body.auditId)).toEqual([
      REVIEW_AUDIT,
      NEXT_AUDIT,
    ]);
  });
});

describe("knowledge write outcome helpers", () => {
  it("does not treat an explicit audit failure as unknown", () => {
    expect(
      isKnowledgeWriteOutcomeUnknown(
        new ClinicApiError(
          "KNOWLEDGE_REVIEW_AUDIT_FAILED",
          "知识审核审计写入失败，未改变批次状态。",
        ),
      ),
    ).toBe(false);
    expect(
      isKnowledgeWriteOutcomeUnknown(
        new ClinicApiError(
          "KNOWLEDGE_REVIEW_OUTCOME_UNKNOWN",
          "知识审核提交结果无法确认。",
        ),
      ),
    ).toBe(true);
    expect(
      isKnowledgeWriteOutcomeUnknown(new TypeError("Failed to fetch")),
    ).toBe(true);
  });

  it("detects a landed review or publish from the read model", () => {
    expect(
      knowledgeWriteLanded(
        {
          action: "REVIEW",
          releaseId: RELEASE_ID,
          auditId: REVIEW_AUDIT,
          decision: "APPROVE",
        },
        { id: RELEASE_ID, status: "STAGED", reviewStatus: "APPROVED" },
      ),
    ).toBe(true);
    expect(
      knowledgeWriteLanded(
        {
          action: "PUBLISH",
          releaseId: RELEASE_ID,
          auditId: PUBLISH_AUDIT,
        },
        { id: RELEASE_ID, status: "STAGED", reviewStatus: "APPROVED" },
      ),
    ).toBe(false);
  });
});
