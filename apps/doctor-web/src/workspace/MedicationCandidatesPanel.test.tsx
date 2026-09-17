import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MedicationCandidatesPanel } from "./MedicationCandidatesPanel";
import {
  demoAiRecommendationDisclaimer,
  medicationCandidateCopy,
} from "./medication-candidate-copy";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("MedicationCandidatesPanel", () => {
  it("requests candidates only after an explicit click and keeps BLOCKED unselectable", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/medication-candidates/l4-blocked/apply")) {
        throw new Error("BLOCKED must not be applied");
      }
      if (
        String(url).includes("/medication-candidates") &&
        init?.method === "POST" &&
        !String(url).includes("/apply")
      ) {
        return {
          ok: true,
          json: async () => ({
            data: {
              state: "ready",
              draftOnly: true,
              formalState: "blocked",
              isL4: true,
              assistanceOnly: true,
              knowledgeDegraded: false,
              abstention: null,
              candidates: [
                {
                  candidateId: "l4-ok",
                  kind: "WESTERN_DRUG",
                  displayName: "对乙酰氨基酚",
                  selectable: true,
                  draftOnly: true,
                  formalState: "blocked",
                  safety: { l4Overall: "ABSTAINED", l4SafetyPassed: false },
                  evidence: [
                    {
                      displayLabel: "合成夹具（非官方出处）",
                      sourceType: "SYNTHETIC_TEST_ONLY",
                    },
                  ],
                },
                {
                  candidateId: "l4-blocked",
                  kind: "WESTERN_DRUG",
                  displayName: "阿莫西林",
                  selectable: false,
                  draftOnly: true,
                  formalState: "blocked",
                  safety: { l4Overall: "BLOCKED", l4SafetyPassed: false },
                  evidence: [],
                },
              ],
            },
          }),
        };
      }
      if (String(url).includes("/l4-ok/apply")) {
        expect(init?.method).toBe("POST");
        return {
          ok: true,
          json: async () => ({
            data: { signed: false, draftOnly: true, formalState: "blocked" },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    expect(screen.getByText(medicationCandidateCopy.idle)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("对乙酰氨基酚");
    expect(screen.getByText("合成夹具（非官方出处）")).toBeInTheDocument();
    expect(screen.queryByText("药品说明书")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: medicationCandidateCopy.blockedAction,
      }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    await waitFor(() => {
      expect(
        screen.getByText("已写入处方草稿（非正式，须医生签署）。"),
      ).toBeInTheDocument();
    });
    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes("/l4-blocked/apply"),
      ),
    ).toBe(false);
  });

  it("shows structured abstention and does not keep stale candidates", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: {
            state: "abstained",
            draftOnly: true,
            formalState: "blocked",
            knowledgeDegraded: false,
            candidates: [],
            abstention: {
              code: "NO_CONFIRMED_DIAGNOSIS",
              message: "当前接诊没有已确认诊断，不能生成用药候选。",
            },
          },
        }),
      })),
    );
    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("当前接诊没有已确认诊断，不能生成用药候选。");
    expect(
      screen.queryByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    ).not.toBeInTheDocument();
  });

  it("keeps the hardcoded demo disclaimer distinct from L4 copy", () => {
    expect(demoAiRecommendationDisclaimer).toContain("不是 L4");
    expect(demoAiRecommendationDisclaimer).not.toBe(
      medicationCandidateCopy.title,
    );
  });
});
