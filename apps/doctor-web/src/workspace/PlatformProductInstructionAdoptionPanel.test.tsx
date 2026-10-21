import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformProductInstructionAdoptionPanel } from "./PlatformProductInstructionAdoptionPanel";

const SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function versionPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    approvalNumber: "国药准字H00000001",
    genericName: "假设通用名（单元测试）",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设生产企业（单元测试）",
    versionLabel: "aci0484-assumed-v1",
    platformGate: {
      currentlyEligible: true,
      ready: false,
      catalogState: "ready",
      abstentionCode: null,
      abstentionMessage: null,
      reason: null,
    },
    ...overrides,
  };
}

describe("PlatformProductInstructionAdoptionPanel", () => {
  it("requires explicit version selection and does not auto-adopt", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("product-instruction-versions")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                versions: [versionPayload()],
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
              },
            }),
          };
        }
        if (
          url.includes("/v1/clinic/platform-source-adoptions") &&
          (!init || !init.method || init.method === "GET")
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
        throw new Error(`unexpected ${url}`);
      });
    vi.stubGlobal("fetch", fetchMock);
    render(<PlatformProductInstructionAdoptionPanel />);
    expect(
      await screen.findByText("假设通用名（单元测试） · aci0484-assumed-v1"),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([, init]) => init && (init as RequestInit).method === "POST",
      ),
    ).toBe(false);
    // Panel intro + per-version actions both carry the same safety notice on purpose.
    expect(screen.getAllByText(/不是签署、开方/).length).toBeGreaterThanOrEqual(
      2,
    );
    // Version summary + actions both show the same eligible-state notice on purpose.
    expect(
      screen.getAllByText(/平台版本条件满足/).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("keeps immutable key after 503 then retry 403/409; does not clear original operation", async () => {
    const posts: RequestInit[] = [];
    let postCount = 0;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
          const url = String(input);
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
              ok: false,
              status: 409,
              json: async () => ({
                error: {
                  code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
                  message: "版本冲突",
                },
              }),
            };
          }
          if (url.includes("product-instruction-versions")) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  versions: [versionPayload()],
                  clinicalSuggestionsEnabled: false,
                  isPatientRecord: false,
                },
              }),
            };
          }
          if (url.includes("/v1/clinic/platform-source-adoptions")) {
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
          throw new Error(`unexpected ${url}`);
        }),
    );
    render(<PlatformProductInstructionAdoptionPanel />);
    fireEvent.click(
      await screen.findByText("假设通用名（单元测试） · aci0484-assumed-v1"),
    );
    fireEvent.change(screen.getByLabelText(/本诊所适用范围（决策必填）/), {
      target: { value: "成人门诊产品参考" },
    });
    const adoptButton = screen.getByRole("button", {
      name: /纳入本诊所（非签署\/非开方\/不启用候选）/,
    });
    fireEvent.click(adoptButton);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(await screen.findByText(/原纳入操作结果未知/)).toBeInTheDocument();

    fireEvent.click(adoptButton);
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(await screen.findByText(/原纳入操作仍未确认/)).toBeInTheDocument();

    fireEvent.click(adoptButton);
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(await screen.findByText(/原纳入操作仍未确认/)).toBeInTheDocument();

    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[1]!)).toBe(headerOf(posts[0]!));
    expect(headerOf(posts[2]!)).toBe(headerOf(posts[0]!));
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(posts[2]!.body).toEqual(posts[0]!.body);
  });

  it("shows historical ADOPTED revoke entry when version list omits that key", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
          const url = String(input);
          if (url.includes("product-instruction-versions")) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  versions: [],
                  clinicalSuggestionsEnabled: false,
                  isPatientRecord: false,
                },
              }),
            };
          }
          if (
            url.includes("/v1/clinic/platform-source-adoptions") &&
            (!init || !init.method || init.method === "GET")
          ) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  adoptions: [
                    {
                      catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
                      sourceId: "ref-old",
                      versionId: "ver-old",
                      contentSha256: SHA,
                      status: "ADOPTED",
                      revision: 1,
                      applicability: "历史纳入",
                      decisionNote: null,
                      practitionerReference: "PractitionerRole/doctor-1",
                      actorId: "doctor-1",
                      decidedAt: "2026-10-01T00:00:00.000Z",
                      effectiveForClinic: false,
                      clinicalSuggestionsEnabled: false,
                      platformGate: {
                        currentlyEligible: false,
                        ready: false,
                        catalogState: "unavailable",
                        abstentionCode:
                          "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
                        abstentionMessage: "平台产品说明书闸门暂不可用。",
                        reason: "unavailable",
                      },
                      ownershipScope: "CLINIC",
                      isPatientRecord: false,
                    },
                  ],
                  clinicalSuggestionsEnabled: false,
                  isPatientRecord: false,
                  notice: "纳入状态不是签署",
                },
              }),
            };
          }
          throw new Error(`unexpected ${url}`);
        }),
    );
    render(<PlatformProductInstructionAdoptionPanel />);
    expect(
      await screen.findByText(/历史纳入 · ref-old · ver-old/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText(/历史纳入 · ref-old · ver-old/));
    expect(
      screen.getByRole("button", { name: /撤回纳入（非签署\/非开方）/ }),
    ).toBeInTheDocument();
  });

  it("version metadata load failure does not block panel notice for manual visit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("product-instruction-versions")) {
          return {
            ok: false,
            status: 503,
            json: async () => ({
              error: {
                code: "PLATFORM_SOURCE_ADOPTION_PLATFORM_UNAVAILABLE",
                message: "平台产品说明书闸门暂不可用。",
              },
            }),
          };
        }
        if (url.includes("/v1/clinic/platform-source-adoptions")) {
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
        throw new Error(`unexpected ${url}`);
      }),
    );
    render(<PlatformProductInstructionAdoptionPanel />);
    expect(
      await screen.findByText(/产品说明书版本元数据暂不可用/),
    ).toBeInTheDocument();
    expect(screen.getByText(/手工接诊仍可继续/)).toBeInTheDocument();
  });

  it("keeps unresolved A across sibling first-write 409; same-key retry without forcing metadata failure", async () => {
    const posts: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
          const url = String(input);
          if (init?.method === "POST") {
            posts.push(init);
            const body = JSON.parse(String(init.body)) as {
              sourceId: string;
            };
            if (body.sourceId === "ref-product-1") {
              return {
                ok: false,
                status: 503,
                json: async () => ({
                  error: {
                    code: "PLATFORM_SOURCE_ADOPTION_OUTCOME_UNKNOWN",
                    message: "author A outcome unknown",
                  },
                }),
              };
            }
            return {
              ok: false,
              status: 409,
              json: async () => ({
                error: {
                  code: "PLATFORM_SOURCE_ADOPTION_CAS_CONFLICT",
                  message: "author B conflict",
                },
              }),
            };
          }
          if (url.includes("product-instruction-versions")) {
            return {
              ok: true,
              json: async () => ({
                data: {
                  versions: [
                    versionPayload(),
                    versionPayload({
                      sourceId: "ref-product-2",
                      versionId: "ver-product-2",
                      genericName: "author product B",
                      versionLabel: "author-v2",
                    }),
                  ],
                  clinicalSuggestionsEnabled: false,
                  isPatientRecord: false,
                },
              }),
            };
          }
          if (url.includes("/v1/clinic/platform-source-adoptions")) {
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
          throw new Error(`unexpected ${url}`);
        }),
    );
    const { within } = await import("@testing-library/react");
    render(<PlatformProductInstructionAdoptionPanel />);
    const a = (
      await screen.findByText("假设通用名（单元测试） · aci0484-assumed-v1")
    ).closest("details")!;
    const b = (await screen.findByText("author product B · author-v2")).closest(
      "details",
    )!;
    fireEvent.change(within(a).getByLabelText(/本诊所适用范围/), {
      target: { value: "author A unresolved" },
    });
    fireEvent.click(within(a).getByRole("button", { name: /纳入本诊所/ }));
    await waitFor(() => expect(posts).toHaveLength(1));
    await waitFor(() =>
      expect(
        screen.getAllByText(/author A outcome unknown/).length,
      ).toBeGreaterThan(0),
    );
    fireEvent.change(within(b).getByLabelText(/本诊所适用范围/), {
      target: { value: "author B operation" },
    });
    fireEvent.click(within(b).getByRole("button", { name: /纳入本诊所/ }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(
      await screen.findByText(/存在未确认的纳入操作，已推迟重新加载/),
    ).toBeInTheDocument();
    expect(screen.queryByDisplayValue("author A unresolved")).not.toBeNull();

    fireEvent.click(within(a).getByRole("button", { name: /纳入本诊所/ }));
    await waitFor(() => expect(posts).toHaveLength(3));
    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[2]!)).toBe(headerOf(posts[0]!));
    expect(posts[2]!.body).toEqual(posts[0]!.body);
    expect(String(posts[2]!.body)).toContain("ref-product-1");
  });
});
