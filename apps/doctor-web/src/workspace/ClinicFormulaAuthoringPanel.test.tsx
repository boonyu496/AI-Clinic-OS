import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClinicFormulaAuthoringPanel } from "./ClinicFormulaAuthoringPanel";

const RELEASE_ID = "ffffffff-6666-4666-8666-666666666666";
const AUDIT_ID = "bbbbbbbb-2222-4222-8222-222222222222";

const tcmProfile = {
  configured: true,
  medicineType: "TCM",
  rxModes: ["TCM_HERBAL_RX"],
  knowledgeDomains: [],
  safetyRulePacks: [],
  knowledgeProfileId: "clinic.p0.tcm-default.v1",
  diagnosisSystems: ["urn:cn:gb-t-15657:2021"],
  unconfiguredBanner: null,
  version: 1,
  updatedAt: "2026-09-18T00:00:00.000Z",
  updatedBy: "platform-admin-1",
};

const westernProfile = {
  ...tcmProfile,
  medicineType: "WESTERN",
  knowledgeProfileId: "clinic.p0.western-default.v1",
  diagnosisSystems: ["http://hl7.org/fhir/sid/icd-10"],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => body,
  };
}

describe("ClinicFormulaAuthoringPanel", () => {
  it("stages a clinic formula as a draft and does not publish", async () => {
    const onCreated = vi.fn();
    vi.spyOn(crypto, "randomUUID")
      .mockReturnValueOnce(
        RELEASE_ID as `${string}-${string}-${string}-${string}-${string}`,
      )
      .mockReturnValueOnce(
        AUDIT_ID as `${string}-${string}-${string}-${string}-${string}`,
      );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/v1/clinic/medical-profile")) {
          return jsonResponse({ data: { profile: tcmProfile } });
        }
        if (url.includes("/v1/knowledge/clinic-formulas/herb-identities")) {
          return jsonResponse({
            data: {
              herbs: [
                {
                  kind: "herb",
                  code: "HERB-001",
                  displayName: "合成示范饮片",
                },
              ],
              isPatientRecord: false,
              isL4: false,
            },
          });
        }
        if (
          url.endsWith("/v1/knowledge/clinic-formulas") &&
          method === "POST"
        ) {
          return jsonResponse({
            data: {
              release: {
                id: RELEASE_ID,
                status: "STAGED",
                reviewStatus: "DRAFT",
                isL4: false,
              },
              formula: {
                formulaCode: "CLINIC-COLD",
                formulaName: "本诊所感冒方",
                composition: [{ herbCode: "HERB-001", role: "JUN" }],
                sourceType: "CLINIC",
                reviewStatus: "DRAFT",
              },
              isPatientRecord: false,
              isL4: false,
            },
          });
        }
        throw new Error(url);
      }),
    );

    render(
      <ClinicFormulaAuthoringPanel
        locked={false}
        onCreated={onCreated}
        onLockChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "录入本诊所经验方" }));
    fireEvent.change(await screen.findByLabelText("方剂编码"), {
      target: { value: "CLINIC-COLD" },
    });
    fireEvent.change(screen.getByLabelText("方剂名称"), {
      target: { value: "本诊所感冒方" },
    });
    fireEvent.click(screen.getByRole("button", { name: "加入组成" }));
    fireEvent.click(screen.getByRole("button", { name: "保存为待审核草稿" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const post = vi
      .mocked(fetch)
      .mock.calls.find(([, options]) => options?.method === "POST");
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      releaseId: RELEASE_ID,
      auditId: AUDIT_ID,
      formulaCode: "CLINIC-COLD",
      formulaName: "本诊所感冒方",
    });
    expect(String(post?.[0])).toContain("/v1/knowledge/clinic-formulas");
    expect(String(post?.[0])).not.toContain("/publish");
  });

  it("keeps western clinics from authoring formulas", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/v1/clinic/medical-profile")) {
          return jsonResponse({ data: { profile: westernProfile } });
        }
        if (url.includes("/v1/knowledge/clinic-formulas/herb-identities")) {
          return jsonResponse({
            data: { herbs: [], isPatientRecord: false, isL4: false },
          });
        }
        throw new Error(url);
      }),
    );
    render(
      <ClinicFormulaAuthoringPanel
        locked={false}
        onCreated={vi.fn()}
        onLockChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "录入本诊所经验方" }));
    expect(
      await screen.findByText(/仅已配置中医或中西医结合的诊所可以录入自有方剂/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "保存为待审核草稿" }),
    ).not.toBeInTheDocument();
  });

  it("locks a new key after an unknown authoring result", async () => {
    const onLockChange = vi.fn();
    vi.spyOn(crypto, "randomUUID")
      .mockReturnValueOnce(
        RELEASE_ID as `${string}-${string}-${string}-${string}-${string}`,
      )
      .mockReturnValueOnce(
        AUDIT_ID as `${string}-${string}-${string}-${string}-${string}`,
      );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/v1/clinic/medical-profile")) {
          return jsonResponse({ data: { profile: tcmProfile } });
        }
        if (url.includes("/v1/knowledge/clinic-formulas/herb-identities")) {
          return jsonResponse({
            data: {
              herbs: [
                {
                  kind: "herb",
                  code: "HERB-001",
                  displayName: "合成示范饮片",
                },
              ],
              isPatientRecord: false,
              isL4: false,
            },
          });
        }
        if (
          url.endsWith("/v1/knowledge/clinic-formulas") &&
          method === "POST"
        ) {
          return jsonResponse(
            {
              error: {
                code: "KNOWLEDGE_CLINIC_FORMULA_OUTCOME_UNKNOWN",
                message: "诊所自有方剂提交结果无法确认。",
              },
            },
            false,
            503,
          );
        }
        throw new Error(url);
      }),
    );
    render(
      <ClinicFormulaAuthoringPanel
        locked={false}
        onCreated={vi.fn()}
        onLockChange={onLockChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "录入本诊所经验方" }));
    fireEvent.change(await screen.findByLabelText("方剂名称"), {
      target: { value: "本诊所感冒方" },
    });
    fireEvent.click(screen.getByRole("button", { name: "加入组成" }));
    fireEvent.click(screen.getByRole("button", { name: "保存为待审核草稿" }));
    expect(await screen.findByText(new RegExp(AUDIT_ID))).toBeInTheDocument();
    expect(onLockChange).toHaveBeenCalledWith(true);
    expect(
      screen.getByRole("button", { name: "保存为待审核草稿" }),
    ).toBeDisabled();
  });
});
