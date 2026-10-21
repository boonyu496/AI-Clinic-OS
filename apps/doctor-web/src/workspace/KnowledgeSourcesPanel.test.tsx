import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KnowledgeSourcesPanel } from "./KnowledgeSourcesPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SHA = "a".repeat(64);

function platformReadyPayload() {
  return {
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
          title: "假设药典元数据（单元测试）",
          publisher: "AI Clinic OS assumed first-party unit fixture",
          versionLabel: "aci0479-assumed-v1",
          effectiveDate: "2026-01-01",
          validUntil: "2027-01-01T00:00:00.000Z",
          applicability: "假设单元测试出处元数据，不替代法定药典或剂量",
          contentSha256: SHA,
          chapter: "通则",
          pageOrParagraph: "p.1",
          sourceUrl: "https://example.invalid/docs/pharmacopoeia-v1",
          licenseKind: "FIRST_PARTY_LICENSED",
          licenseScope: "PLATFORM_SHARED",
          licenseStatus: "AUTHORIZED",
          reviewStatus: "APPROVED",
          publicationStatus: "ACTIVE",
          reviewedBy: "independent-reviewer",
          reviewedAt: "2026-09-01T00:00:00.000Z",
          ownershipScope: "PLATFORM",
          isPatientRecord: false,
          isSyntheticTestOnly: false,
        },
      ],
      abstention: null,
      ownershipScope: "PLATFORM",
      isPatientRecord: false,
    },
  };
}

describe("KnowledgeSourcesPanel", () => {
  it("shows not-configured abstention instead of inventing a pharmacopeia", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/v1/clinic/platform-source-adoptions")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                adoptions: [],
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
                notice: "纳入状态不是签署",
              },
            }),
          };
        }
        return {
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
        };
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
      vi.fn().mockImplementation(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/v1/clinic/platform-source-adoptions")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                adoptions: [],
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
                notice: "纳入状态不是签署",
              },
            }),
          };
        }
        return {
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
        };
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
      vi.fn().mockImplementation(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/v1/clinic/platform-source-adoptions")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                adoptions: [],
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
                notice: "纳入状态不是签署",
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ data: platformReadyPayload() }),
        };
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(await screen.findByLabelText("平台通用资料")).toBeInTheDocument();
    expect(screen.getByLabelText("本诊所资料")).toBeInTheDocument();
    expect(
      screen.getByText("假设药典元数据（单元测试） · aci0479-assumed-v1"),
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
      vi.fn().mockImplementation(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/v1/clinic/platform-source-adoptions")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                adoptions: [],
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
                notice: "纳入状态不是签署",
              },
            }),
          };
        }
        return {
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
        };
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(await screen.findByText("旧诊所来源 · v1")).toBeInTheDocument();
    expect(screen.getByText(/旧客户端未返回平台来源对象/)).toBeInTheDocument();
  });

  it("requires explicit physician adoption action and does not auto-adopt on mount", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input);
        if (
          url.includes("/v1/clinic/platform-source-adoptions") &&
          (!init || init.method === undefined || init.method === "GET")
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                adoptions: [],
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
                notice: "纳入状态不是签署",
              },
            }),
          };
        }
        if (
          url.includes("/v1/clinic/platform-source-adoptions") &&
          init?.method === "POST"
        ) {
          return {
            ok: true,
            json: async () => ({
              data: {
                ok: true,
                replayed: false,
                decisionReceipt: {
                  operationId: "op-1",
                  decision: "ADOPT",
                  toStatus: "ADOPTED",
                  toRevision: 1,
                },
                currentDecision: {
                  catalogKind: "PLATFORM_PHARMACOPOEIA",
                  sourceId: "plat-pharmacopoeia-1",
                  versionId: "ver-pharmacopoeia-1",
                  contentSha256: SHA,
                  status: "ADOPTED",
                  revision: 1,
                  applicability: "成人门诊参考",
                  decisionNote: null,
                  practitionerReference: "PractitionerRole/doctor-1",
                  actorId: "doctor-1",
                  decidedAt: "2026-10-21T12:00:00.000Z",
                  effectiveForClinic: true,
                  clinicalSuggestionsEnabled: false,
                  platformGate: {
                    currentlyEligible: true,
                    ready: true,
                    catalogState: "ready",
                    abstentionCode: null,
                    abstentionMessage: null,
                    reason: null,
                  },
                  ownershipScope: "CLINIC",
                  isPatientRecord: false,
                },
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
                notice: "纳入决策不是签署",
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ data: platformReadyPayload() }),
        };
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<KnowledgeSourcesPanel />);
    expect(
      await screen.findByText(
        "假设药典元数据（单元测试） · aci0479-assumed-v1",
      ),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([, init]) =>
          typeof init === "object" &&
          init &&
          "method" in init &&
          init.method === "POST",
      ),
    ).toBe(false);

    fireEvent.click(
      screen.getByText("假设药典元数据（单元测试） · aci0479-assumed-v1"),
    );
    expect(
      await screen.findByText(/纳入不是签署、开方，也不启用临床候选/),
    ).toBeInTheDocument();
    expect(screen.getByText("待纳入")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/本诊所适用范围（决策必填）/), {
      target: { value: "成人门诊参考" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
      }),
    );
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([, init]) =>
            typeof init === "object" &&
            init &&
            "method" in init &&
            init.method === "POST",
        ),
      ).toBe(true);
    });
    expect(await screen.findByText("已纳入")).toBeInTheDocument();
    expect(screen.getByText(/候选建议启用/)).toBeInTheDocument();
    expect(screen.getByText("否（尚未启用）")).toBeInTheDocument();
  });

  it("keeps retryable pending adoption after OUTCOME_UNKNOWN 503", async () => {
    const posts: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
          if (init?.method === "POST") {
            posts.push(init);
            return {
              ok: false,
              status: 503,
              json: async () => ({
                error: {
                  code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
                  message: "纳入决策提交结果未知，请重试原操作",
                },
              }),
            };
          }
          if (String(input).includes("/v1/clinic/platform-source-adoptions")) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  adoptions: [],
                  clinicalSuggestionsEnabled: false,
                  isPatientRecord: false,
                },
              }),
            };
          }
          return {
            ok: true,
            json: async () => ({ data: platformReadyPayload() }),
          };
        }),
    );
    render(<KnowledgeSourcesPanel />);
    fireEvent.click(
      await screen.findByText(
        "假设药典元数据（单元测试） · aci0479-assumed-v1",
      ),
    );
    fireEvent.change(screen.getByLabelText(/本诊所适用范围（决策必填）/), {
      target: { value: "adult assumed applicability" },
    });
    const adoptButton = screen.getByRole("button", {
      name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
    });
    fireEvent.click(adoptButton);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(
      await screen.findByText(/纳入决策提交结果未知，请重试原操作/),
    ).toBeInTheDocument();
    const retry = screen.getByRole("button", {
      name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
    });
    fireEvent.click(retry);
    await waitFor(() => expect(posts).toHaveLength(2));
    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[1]!)).toBe(headerOf(posts[0]!));
    expect(posts[1]!.body).toEqual(posts[0]!.body);
  });

  it("keeps original key after OUTCOME_UNKNOWN then retry 403; same-body retry stays locked", async () => {
    const posts: RequestInit[] = [];
    let postCount = 0;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
          if (init?.method === "POST") {
            posts.push(init);
            postCount += 1;
            if (postCount === 1) {
              return {
                ok: false,
                status: 503,
                json: async () => ({
                  error: {
                    code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
                    message: "纳入决策提交结果未知，请重试原操作",
                  },
                }),
              };
            }
            if (postCount === 2) {
              return {
                ok: false,
                status: 403,
                json: async () => ({
                  error: {
                    code: "FORBIDDEN",
                    message: "当前无权执行纳入决策",
                  },
                }),
              };
            }
            return {
              ok: true,
              json: async () => ({
                data: {
                  outcome: "APPLIED",
                  currentDecision: {
                    catalogKind: "PLATFORM_PHARMACOPOEIA",
                    sourceId: "plat-pharmacopoeia-1",
                    versionId: "ver-pharmacopoeia-1",
                    contentSha256: SHA,
                    status: "ADOPTED",
                    revision: 1,
                    applicability: "adult assumed applicability",
                    decisionNote: null,
                    practitionerReference: "Practitioner/doc-1",
                    actorId: "doc-1",
                    decidedAt: "2026-10-21T00:00:00.000Z",
                    effectiveForClinic: true,
                    clinicalSuggestionsEnabled: false,
                    platformGate: {
                      currentlyEligible: true,
                      ready: true,
                      catalogState: "ready",
                      abstentionCode: null,
                      abstentionMessage: null,
                      reason: null,
                    },
                    ownershipScope: "CLINIC",
                    isPatientRecord: false,
                  },
                  notice: "纳入已记录；不是签署、开方，也不启用临床候选建议。",
                },
              }),
            };
          }
          if (String(input).includes("/v1/clinic/platform-source-adoptions")) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  adoptions: [],
                  clinicalSuggestionsEnabled: false,
                  isPatientRecord: false,
                },
              }),
            };
          }
          return {
            ok: true,
            json: async () => ({ data: platformReadyPayload() }),
          };
        }),
    );
    render(<KnowledgeSourcesPanel />);
    fireEvent.click(
      await screen.findByText(
        "假设药典元数据（单元测试） · aci0479-assumed-v1",
      ),
    );
    const field = screen.getByLabelText(
      /本诊所适用范围（决策必填）/,
    ) as HTMLInputElement;
    fireEvent.change(field, {
      target: { value: "adult assumed applicability" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(
      await screen.findByText(/原纳入操作结果未知，请重试原操作/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(
      await screen.findByText(
        /当前权限暂不可用，原纳入操作仍未确认；恢复权限后请用原操作明确重试/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/原纳入操作结果未知，请重试原操作/),
    ).toBeInTheDocument();
    expect(field).toBeDisabled();
    expect(field.value).toBe("adult assumed applicability");
    expect(
      screen.getByRole("button", {
        name: /拒绝纳入（非签署\/非开方）/,
      }),
    ).toBeDisabled();
    const retryAfter403 = screen.getByRole("button", {
      name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
    });
    expect(retryAfter403).not.toBeDisabled();
    fireEvent.click(retryAfter403);
    await waitFor(() => expect(posts).toHaveLength(3));
    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[1]!)).toBe(headerOf(posts[0]!));
    expect(headerOf(posts[2]!)).toBe(headerOf(posts[0]!));
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(posts[2]!.body).toEqual(posts[0]!.body);
    expect(await screen.findByText("已纳入")).toBeInTheDocument();
  });

  it("blocks replacing unresolved adoption; only exact original retry may POST", async () => {
    const posts: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
          if (init?.method === "POST") {
            posts.push(init);
            return {
              ok: false,
              status: 503,
              json: async () => ({
                error: {
                  code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
                  message: "纳入决策提交结果未知，请重试原操作",
                },
              }),
            };
          }
          if (String(input).includes("/v1/clinic/platform-source-adoptions")) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  adoptions: [],
                  clinicalSuggestionsEnabled: false,
                  isPatientRecord: false,
                },
              }),
            };
          }
          return {
            ok: true,
            json: async () => ({ data: platformReadyPayload() }),
          };
        }),
    );
    render(<KnowledgeSourcesPanel />);
    fireEvent.click(
      await screen.findByText(
        "假设药典元数据（单元测试） · aci0479-assumed-v1",
      ),
    );
    const field = screen.getByLabelText(
      /本诊所适用范围（决策必填）/,
    ) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "first applicability" } });
    fireEvent.click(
      screen.getByRole("button", {
        name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(
      await screen.findByText(/原纳入操作结果未知，请重试原操作/),
    ).toBeInTheDocument();
    expect(field).toBeDisabled();
    fireEvent.change(field, { target: { value: "changed applicability" } });
    expect(field.value).toBe("first applicability");
    const rejectButton = screen.getByRole("button", {
      name: /拒绝纳入（非签署\/非开方）/,
    });
    expect(rejectButton).toBeDisabled();
    fireEvent.click(rejectButton);
    fireEvent.click(
      screen.getByRole("button", {
        name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(2));
    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[1]!)).toBe(headerOf(posts[0]!));
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(posts).toHaveLength(2);
  });

  it("keeps L0 platform browsing when adoption read is unavailable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/v1/clinic/platform-source-adoptions")) {
          return {
            ok: false,
            status: 503,
            json: async () => ({
              error: {
                code: "PLATFORM_SOURCE_ADOPTION_STORE_UNCONFIGURED",
                message: "诊所平台来源纳入持久化尚未配置。",
              },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ data: platformReadyPayload() }),
        };
      }),
    );
    render(<KnowledgeSourcesPanel />);
    expect(
      await screen.findByText(
        "假设药典元数据（单元测试） · aci0479-assumed-v1",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/本诊所纳入状态暂不可用/)).toBeInTheDocument();
    expect(
      screen.getByText(/平台出处浏览与手工接诊仍可继续/),
    ).toBeInTheDocument();
  });
});
