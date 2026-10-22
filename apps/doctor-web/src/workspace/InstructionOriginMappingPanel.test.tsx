import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstructionOriginMappingPanel } from "./InstructionOriginMappingPanel";

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_A = "22222222-2222-4222-8222-222222222222";
const INSTRUCTION_B = "33333333-3333-4333-8333-333333333333";
const SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const STRUCT_SHA =
  "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function releasePayload() {
  return {
    id: RELEASE_ID,
    datasetId: "dataset-1",
    title: "假设知识批次（单元测试）",
    sourceKind: "PRODUCT_INSTRUCTION",
    licenseKind: "INTERNAL",
    rowCount: 2,
    status: "PUBLISHED",
    reviewStatus: "APPROVED",
    importedAt: "2026-10-01T00:00:00.000Z",
    reviewedAt: "2026-10-01T01:00:00.000Z",
    publishedClinicScoped: true,
    isPatientRecord: false as const,
    isL4: false as const,
  };
}

function instructionPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: INSTRUCTION_A,
    releaseId: RELEASE_ID,
    drugCode: "DRUG-A",
    genericName: "假设通用名A（单元测试）",
    manufacturer: "假设厂家A",
    strength: "10mg",
    dosageForm: "片剂",
    versionLabel: "aci0488-inst-v1",
    reviewStatus: "APPROVED",
    reviewedBy: "PractitionerRole/doctor-1",
    reviewedAt: "2026-10-01T02:00:00.000Z",
    sourceFileSha256: SHA,
    indications: [
      { text: "成人感染", icd10Code: "J18.9" },
      { text: "社区获得性肺炎", icd10Code: "J15.9" },
    ],
    approvalNumber: "国药准字H00000001",
    ...overrides,
  };
}

function versionPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    approvalNumber: "国药准字H00000001",
    genericName: "假设平台通用名（单元测试）",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设平台厂家",
    versionLabel: "aci0488-platform-v1",
    platformGate: {
      currentlyEligible: true,
      ready: true,
      catalogState: "ready",
      abstentionCode: null,
      abstentionMessage: null,
      reason: null,
    },
    ...overrides,
  };
}

function unboundMapping() {
  return {
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_A,
    status: null,
    revision: 0,
    unbound: true,
    catalogKind: null,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    practitionerReference: null,
    actorId: null,
    decidedAt: null,
    currentlyEffective: false,
    platformGate: null,
    clinicalSuggestionsEnabled: false as const,
    ownershipScope: "CLINIC" as const,
    isPatientRecord: false as const,
    notice: "说明书来源映射不是纳入",
  };
}

function unboundScope() {
  return {
    knowledgeReleaseId: RELEASE_ID,
    instructionId: INSTRUCTION_A,
    status: null,
    revision: 0,
    unbound: true,
    catalogKind: null,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    mappingRevision: null,
    instructionStructuredContentSha256: null,
    reviewedBy: null,
    reviewedAt: null,
    indicationIcd10Codes: [] as string[],
    scopePayloadSha256: null,
    practitionerReference: null,
    actorId: null,
    decidedAt: null,
    effectiveForClinic: false,
    clinicalSuggestionsEnabled: false as const,
    ownershipScope: "CLINIC" as const,
    isPatientRecord: false as const,
    notice: "说明书临床适用范围不是纳入",
  };
}

function defaultFetchMock(
  handlers?: (input: RequestInfo, init?: RequestInit) => Response | undefined,
) {
  return vi
    .fn()
    .mockImplementation(async (input: RequestInfo, init?: RequestInit) => {
      const url = String(input);
      const custom = handlers?.(input, init);
      if (custom) return custom;

      if (
        url.includes("/v1/knowledge/releases") &&
        !url.includes("drug-instructions")
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              releases: [releasePayload()],
              isPatientRecord: false,
              isL4: false,
            },
          }),
        };
      }
      if (url.includes("/drug-instructions")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              instructions: [
                instructionPayload(),
                instructionPayload({
                  id: INSTRUCTION_B,
                  genericName: "假设通用名B（单元测试）",
                  manufacturer: "假设厂家B",
                  versionLabel: "aci0488-inst-v2",
                }),
              ],
              isPatientRecord: false,
              isL4: false,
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
      if (
        url.includes("instruction-origin-mappings") &&
        (!init || !init.method || init.method === "GET")
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              mapping: unboundMapping(),
              clinicalSuggestionsEnabled: false,
              isPatientRecord: false,
              notice: "说明书来源映射不是纳入",
            },
          }),
        };
      }
      if (
        url.includes("instruction-clinical-scopes") &&
        (!init || !init.method || init.method === "GET")
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              scope: unboundScope(),
              authoritySnapshot: {
                knowledgeReleaseId: RELEASE_ID,
                instructionId: INSTRUCTION_A,
                reviewStatus: "APPROVED",
                reviewedBy: "PractitionerRole/doctor-1",
                reviewedAt: "2026-10-01T02:00:00.000Z",
                instructionStructuredContentSha256: STRUCT_SHA,
                supportedIndicationIcd10Codes: ["J15.9", "J18.9"],
                genericName: "假设通用名A（单元测试）",
                manufacturer: "假设厂家A",
                strength: "10mg",
                dosageForm: "片剂",
                versionLabel: "aci0488-inst-v1",
                sourceFileSha256: SHA,
                mappingStatus: null,
                mappingRevision: null,
                catalogKind: null,
                sourceId: null,
                versionId: null,
                contentSha256: null,
                adoptionEffectiveForClinic: false,
              },
              clinicalSuggestionsEnabled: false,
              isPatientRecord: false,
            },
          }),
        };
      }
      throw new Error(`unexpected ${url}`);
    });
}

async function selectReleaseAndInstruction(instructionLabel: RegExp | string) {
  const releaseSelect = await screen.findByLabelText(/知识发布批次/);
  fireEvent.change(releaseSelect, { target: { value: RELEASE_ID } });
  const instructionSelect = await screen.findByLabelText(/诊所药品说明书/);
  await waitFor(() => {
    expect(
      within(instructionSelect).getByText(instructionLabel),
    ).toBeInTheDocument();
  });
  const option = within(instructionSelect).getByText(instructionLabel);
  fireEvent.change(instructionSelect, {
    target: { value: (option as HTMLOptionElement).value },
  });
  await screen.findByText(/已选说明书/);
}

async function selectPlatformVersionAndAwaitMappingConfirm() {
  fireEvent.change(screen.getByLabelText(/平台产品说明书版本/), {
    target: {
      value: `ref-product-1|ver-product-1|${SHA}`,
    },
  });
  return screen.findByRole("button", {
    name: /确认来源映射（非纳入\/非签署\/不启用候选）/,
  });
}

describe("InstructionOriginMappingPanel", () => {
  it("shows product labels for release/instruction/platform selection without requiring manual ID entry", async () => {
    vi.stubGlobal("fetch", defaultFetchMock());
    render(<InstructionOriginMappingPanel />);

    expect(
      await screen.findByText(
        /假设知识批次（单元测试） · PUBLISHED · 2026-10-01/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/手抄 instructionId/)).toBeNull();
    expect(screen.queryByPlaceholderText(/instructionId/i)).toBeNull();

    await selectReleaseAndInstruction(
      /假设通用名A（单元测试） · 假设厂家A · 10mg · 片剂 · aci0488-inst-v1/,
    );

    expect(
      await screen.findByText(
        /已选说明书 · 假设通用名A（单元测试） · 假设厂家A · 10mg · 片剂 · aci0488-inst-v1/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /假设平台通用名（单元测试） · 假设平台厂家 · 10mg · 片剂 · aci0488-platform-v1/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/阻断（可改手工路径）/)).toBeInTheDocument();
    expect(
      screen.getAllByText(/不启用临床候选|候选建议启用/).length,
    ).toBeGreaterThan(0);
  });

  it("preserves exact mapping idempotency key and body across instruction selection change after unknown outcome", async () => {
    const posts: RequestInit[] = [];
    let postCount = 0;
    vi.stubGlobal(
      "fetch",
      defaultFetchMock((input, init) => {
        if (
          init?.method === "POST" &&
          String(input).includes("instruction-origin-mappings")
        ) {
          posts.push(init);
          postCount += 1;
          if (postCount === 1) {
            return {
              ok: false,
              status: 503,
              json: async () => ({
                error: {
                  code: "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN",
                  message: "映射决策提交结果未知，请重试原操作",
                },
              }),
            } as unknown as Response;
          }
          return {
            ok: false,
            status: 503,
            json: async () => ({
              error: {
                code: "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN",
                message: "仍未知",
              },
            }),
          } as unknown as Response;
        }
        return undefined;
      }),
    );

    render(<InstructionOriginMappingPanel />);
    await selectReleaseAndInstruction(
      /假设通用名A（单元测试） · 假设厂家A · 10mg · 片剂 · aci0488-inst-v1/,
    );

    fireEvent.click(await selectPlatformVersionAndAwaitMappingConfirm());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(await screen.findByText(/原映射操作结果未知/)).toBeInTheDocument();

    const instructionSelect = screen.getByLabelText(/诊所药品说明书/);
    const optionB =
      within(instructionSelect).getByText(
        /假设通用名B（单元测试） · 假设厂家B/,
      );
    fireEvent.change(instructionSelect, {
      target: { value: (optionB as HTMLOptionElement).value },
    });
    await waitFor(() =>
      expect(screen.getByText(/已选说明书 · 假设通用名B/)).toBeInTheDocument(),
    );

    const optionA =
      within(instructionSelect).getByText(
        /假设通用名A（单元测试） · 假设厂家A/,
      );
    fireEvent.change(instructionSelect, {
      target: { value: (optionA as HTMLOptionElement).value },
    });
    await waitFor(() =>
      expect(screen.getByText(/原映射操作结果未知/)).toBeInTheDocument(),
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: /确认来源映射（非纳入\/非签署\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(2));

    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[1]!)).toBe(headerOf(posts[0]!));
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(String(posts[0]!.body)).toContain(INSTRUCTION_A);
    expect(String(posts[0]!.body)).toContain("CONFIRM");
  });

  it("keeps unresolved mapping pending across sibling first-write 409 and same-key retries", async () => {
    const posts: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      defaultFetchMock((input, init) => {
        if (
          init?.method === "POST" &&
          String(input).includes("instruction-origin-mappings")
        ) {
          posts.push(init);
          const body = JSON.parse(String(init.body)) as {
            instructionId: string;
          };
          if (body.instructionId === INSTRUCTION_A) {
            return {
              ok: false,
              status: 503,
              json: async () => ({
                error: {
                  code: "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN",
                  message: "author A mapping unknown",
                },
              }),
            } as unknown as Response;
          }
          return {
            ok: false,
            status: 409,
            json: async () => ({
              error: {
                code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
                message: "author B mapping conflict",
              },
            }),
          } as unknown as Response;
        }
        return undefined;
      }),
    );

    render(<InstructionOriginMappingPanel />);
    await selectReleaseAndInstruction(
      /假设通用名A（单元测试） · 假设厂家A · 10mg · 片剂 · aci0488-inst-v1/,
    );
    fireEvent.click(await selectPlatformVersionAndAwaitMappingConfirm());
    await waitFor(() => expect(posts).toHaveLength(1));
    await waitFor(() => {
      expect(
        screen.getByText("原映射操作结果未知，请重试原操作；其他决策已锁定。"),
      ).toBeInTheDocument();
      expect(
        screen.getAllByText(/author A mapping unknown/).length,
      ).toBeGreaterThanOrEqual(1);
    });

    const instructionSelect = screen.getByLabelText(/诊所药品说明书/);
    const optionB =
      within(instructionSelect).getByText(
        /假设通用名B（单元测试） · 假设厂家B/,
      );
    fireEvent.change(instructionSelect, {
      target: { value: (optionB as HTMLOptionElement).value },
    });
    await waitFor(() =>
      expect(screen.getByText(/已选说明书 · 假设通用名B/)).toBeInTheDocument(),
    );
    fireEvent.click(await selectPlatformVersionAndAwaitMappingConfirm());
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(
      await screen.findByText(/存在未确认的映射或适用范围操作，已推迟重新加载/),
    ).toBeInTheDocument();

    const optionA =
      within(instructionSelect).getByText(
        /假设通用名A（单元测试） · 假设厂家A/,
      );
    fireEvent.change(instructionSelect, {
      target: { value: (optionA as HTMLOptionElement).value },
    });
    await waitFor(() =>
      expect(
        screen.getByText("原映射操作结果未知，请重试原操作；其他决策已锁定。"),
      ).toBeInTheDocument(),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: /确认来源映射（非纳入\/非签署\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(3));

    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[2]!)).toBe(headerOf(posts[0]!));
    expect(posts[2]!.body).toEqual(posts[0]!.body);
    expect(String(posts[2]!.body)).toContain(INSTRUCTION_A);
  });

  it("preserves exact scope idempotency key and body across instruction selection change after unknown outcome", async () => {
    const posts: RequestInit[] = [];
    let postCount = 0;
    function completeAuthoritySnapshot(instructionId: string) {
      const forA = instructionId === INSTRUCTION_A;
      return {
        knowledgeReleaseId: RELEASE_ID,
        instructionId,
        reviewStatus: "APPROVED" as const,
        reviewedBy: "PractitionerRole/doctor-1",
        reviewedAt: "2026-10-01T02:00:00.000Z",
        instructionStructuredContentSha256: STRUCT_SHA,
        supportedIndicationIcd10Codes: ["J15.9", "J18.9"],
        genericName: forA
          ? "假设通用名A（单元测试）"
          : "假设通用名B（单元测试）",
        manufacturer: forA ? "假设厂家A" : "假设厂家B",
        strength: "10mg",
        dosageForm: "片剂",
        versionLabel: forA ? "aci0488-inst-v1" : "aci0488-inst-v2",
        sourceFileSha256: SHA,
        mappingStatus: "BOUND" as const,
        mappingRevision: 1,
        catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        adoptionEffectiveForClinic: true,
      };
    }
    vi.stubGlobal(
      "fetch",
      defaultFetchMock((input, init) => {
        const url = String(input);
        const instructionId = new URL(
          url,
          "http://local.test",
        ).searchParams.get("instructionId");
        if (
          url.includes("instruction-origin-mappings") &&
          (!init || !init.method || init.method === "GET")
        ) {
          const id = instructionId ?? INSTRUCTION_A;
          return {
            ok: true,
            json: async () => ({
              data: {
                mapping: {
                  ...unboundMapping(),
                  knowledgeReleaseId: RELEASE_ID,
                  instructionId: id,
                  unbound: false,
                  status: "BOUND",
                  revision: 1,
                  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
                  sourceId: "ref-product-1",
                  versionId: "ver-product-1",
                  contentSha256: SHA,
                  currentlyEffective: true,
                },
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
                notice: "说明书来源映射不是纳入",
              },
            }),
          } as Response;
        }
        if (
          url.includes("instruction-clinical-scopes") &&
          (!init || !init.method || init.method === "GET")
        ) {
          const id = instructionId ?? INSTRUCTION_A;
          return {
            ok: true,
            json: async () => ({
              data: {
                scope: {
                  ...unboundScope(),
                  knowledgeReleaseId: RELEASE_ID,
                  instructionId: id,
                },
                authoritySnapshot: completeAuthoritySnapshot(id),
                clinicalSuggestionsEnabled: false,
                isPatientRecord: false,
              },
            }),
          } as Response;
        }
        if (
          init?.method === "POST" &&
          url.includes("instruction-clinical-scopes")
        ) {
          posts.push(init);
          postCount += 1;
          return {
            ok: false,
            status: 503,
            json: async () => ({
              error: {
                code: "CLINICAL_SCOPE_OUTCOME_UNKNOWN",
                message:
                  postCount === 1
                    ? "适用范围决策提交结果未知，请重试原操作"
                    : "仍未知",
              },
            }),
          } as unknown as Response;
        }
        return undefined;
      }),
    );

    render(<InstructionOriginMappingPanel />);
    await selectReleaseAndInstruction(
      /假设通用名A（单元测试） · 假设厂家A · 10mg · 片剂 · aci0488-inst-v1/,
    );
    await screen.findByText(/适用范围状态/);
    await waitFor(() => {
      expect(screen.getByText(STRUCT_SHA)).toBeInTheDocument();
      expect(screen.getByText("BOUND")).toBeInTheDocument();
    });
    const icd = await screen.findByLabelText("J18.9");
    fireEvent.click(icd);
    fireEvent.click(
      await screen.findByRole("button", {
        name: /确认临床适用范围（非纳入\/非映射\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(
      await screen.findByText(
        "原适用范围操作结果未知，请重试原操作；其他决策已锁定。",
      ),
    ).toBeInTheDocument();

    const instructionSelect = screen.getByLabelText(/诊所药品说明书/);
    const optionB =
      within(instructionSelect).getByText(
        /假设通用名B（单元测试） · 假设厂家B/,
      );
    fireEvent.change(instructionSelect, {
      target: { value: (optionB as HTMLOptionElement).value },
    });
    await waitFor(() =>
      expect(screen.getByText(/已选说明书 · 假设通用名B/)).toBeInTheDocument(),
    );
    const optionA =
      within(instructionSelect).getByText(
        /假设通用名A（单元测试） · 假设厂家A/,
      );
    fireEvent.change(instructionSelect, {
      target: { value: (optionA as HTMLOptionElement).value },
    });
    await waitFor(() =>
      expect(
        screen.getByText(
          "原适用范围操作结果未知，请重试原操作；其他决策已锁定。",
        ),
      ).toBeInTheDocument(),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: /确认临床适用范围（非纳入\/非映射\/不启用候选）/,
      }),
    );
    await waitFor(() => expect(posts).toHaveLength(2));
    const headerOf = (init: RequestInit) =>
      new Headers(init.headers as HeadersInit).get("Idempotency-Key");
    expect(headerOf(posts[1]!)).toBe(headerOf(posts[0]!));
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(String(posts[0]!.body)).toContain("CONFIRM");
    expect(String(posts[0]!.body)).toContain(INSTRUCTION_A);
    expect(String(posts[0]!.body)).toContain(STRUCT_SHA);
    expect(String(posts[0]!.body)).toContain('"expectedMappingRevision":1');
  });
});
