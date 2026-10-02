import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AcupunctureRecordUnavailableCard,
  MedicationCandidatesPanel,
} from "./MedicationCandidatesPanel";
import { medicationCandidateCopy } from "./medication-candidate-copy";
import {
  encounterDraftWriteCopy,
  resetEncounterDraftWriteGateForTests,
} from "../api/encounter-draft-write-gate";

afterEach(() => {
  cleanup();
  resetEncounterDraftWriteGateForTests();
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
            data: {
              signed: false,
              draftOnly: true,
              formalState: "blocked",
              prescription: {
                id: "rx-1",
                encounterId: "encounter-7",
                version: 1,
              },
            },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    expect(screen.getByText(medicationCandidateCopy.idle)).toBeInTheDocument();
    expect(screen.queryByText("头孢克肟胶囊 0.1g*6粒")).not.toBeInTheDocument();
    expect(screen.queryByText("已通过")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("对乙酰氨基酚");
    expect(screen.getByText("合成夹具（非官方出处）")).toBeInTheDocument();
    expect(screen.queryByText("药品说明书")).not.toBeInTheDocument();
    expect(screen.getAllByText(/不是已通过/).length).toBeGreaterThan(0);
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

  it("shows the whole-prescription block message from apply and does not claim a draft write", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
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
                  displayName: "阿司匹林",
                  selectable: true,
                  draftOnly: true,
                  formalState: "blocked",
                  safety: { l4Overall: "ABSTAINED", l4SafetyPassed: false },
                  evidence: [],
                },
              ],
            },
          }),
        };
      }
      return {
        ok: false,
        status: 409,
        json: async () => ({
          error: {
            code: "WHOLE_PRESCRIPTION_BLOCKED",
            message: medicationCandidateCopy.wholePrescriptionBlocked,
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("阿司匹林");
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    await screen.findByText(medicationCandidateCopy.wholePrescriptionBlocked);
    expect(
      screen.queryByText("已写入处方草稿（非正式，须医生签署）。"),
    ).not.toBeInTheDocument();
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

  it("labels TCM formula candidates without treating engine PASS as L4 pass", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: {
            state: "ready",
            draftOnly: true,
            formalState: "blocked",
            knowledgeDegraded: false,
            abstention: null,
            candidates: [
              {
                candidateId: "l4-formula",
                kind: "TCM_FORMULA",
                displayName: "合成银翘散夹具",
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
            ],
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
    await screen.findByText("合成银翘散夹具");
    expect(screen.getByText(/中药方剂候选/)).toBeInTheDocument();
    expect(
      screen.getByText(/引擎 PASS 不能构成 L4 安全通过/),
    ).toBeInTheDocument();
    expect(screen.queryByText("已通过")).not.toBeInTheDocument();
    expect(screen.queryByText("药品说明书")).not.toBeInTheDocument();
    expect(screen.getByText(/不是整方组成编辑器/)).toBeInTheDocument();
    expect(screen.queryByText(/写入整方草稿/)).not.toBeInTheDocument();
  });

  it("keeps a visible manual prescription entry after L4 request failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        json: async () => ({
          error: {
            code: "KNOWLEDGE_UNAVAILABLE",
            message: "知识检索不可用。",
          },
        }),
      })),
    );
    const onOpenManualPrescription = vi.fn();
    render(
      <MedicationCandidatesPanel
        encounterId="encounter-7"
        onOpenManualPrescription={onOpenManualPrescription}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    expect(await screen.findByText("知识检索不可用。")).toBeInTheDocument();
    const manual = screen.getByRole("button", {
      name: medicationCandidateCopy.manualEntryAction,
    });
    expect(manual).not.toBeDisabled();
    fireEvent.click(manual);
    expect(onOpenManualPrescription).toHaveBeenCalledTimes(1);
  });

  it("does not paint BLOCKED candidates with pass-green chrome", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          data: {
            state: "ready",
            draftOnly: true,
            formalState: "blocked",
            knowledgeDegraded: false,
            abstention: null,
            candidates: [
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
      })),
    );
    const { container } = render(
      <MedicationCandidatesPanel encounterId="encounter-7" />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("阿莫西林");
    expect(container.querySelector(".v4-companion-card--green")).toBeNull();
    expect(
      container.querySelector(".v4-companion-card--assist"),
    ).not.toBeNull();
    expect(
      container.querySelector(".v4-drug-rec-card--blocked"),
    ).not.toBeNull();
    expect(
      screen.getByRole("button", {
        name: medicationCandidateCopy.blockedAction,
      }).className,
    ).toContain("v4-btn-add-mini--blocked");
  });
});

describe("AcupunctureRecordUnavailableCard", () => {
  it("does not offer a second clinical acupuncture table", () => {
    render(<AcupunctureRecordUnavailableCard />);
    expect(
      screen.getByText(medicationCandidateCopy.acupunctureUnavailable),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("MedicationCandidatesPanel fail-closed apply", () => {
  it("does not POST apply for contradictory BLOCKED + selectable responses", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/apply")) {
        throw new Error("contradictory BLOCKED must not be applied");
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            state: "ready",
            draftOnly: true,
            formalState: "blocked",
            knowledgeDegraded: false,
            abstention: null,
            candidates: [
              {
                candidateId: "l4-contradiction",
                kind: "WESTERN_DRUG",
                displayName: "阿莫西林",
                selectable: true,
                draftOnly: true,
                formalState: "blocked",
                safety: { l4Overall: "BLOCKED", l4SafetyPassed: false },
                evidence: [],
              },
            ],
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("阿莫西林");
    const applyButton = screen.getByRole("button", {
      name: medicationCandidateCopy.blockedAction,
    });
    expect(applyButton).toBeDisabled();
    fireEvent.click(applyButton);
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/apply")),
    ).toBe(false);
  });

  it("fail-closes missing safety fields and does not POST apply", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/apply")) {
        throw new Error("incomplete candidate must not be applied");
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            state: "ready",
            draftOnly: true,
            formalState: "blocked",
            knowledgeDegraded: false,
            abstention: null,
            candidates: [
              {
                candidateId: "l4-incomplete",
                kind: "WESTERN_DRUG",
                displayName: "布洛芬",
                selectable: true,
                draftOnly: true,
                formalState: "blocked",
                safety: {},
                evidence: [],
              },
            ],
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("布洛芬");
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.blockedAction,
      }),
    );
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/apply")),
    ).toBe(false);
  });

  it("clears previous encounter candidates and ignores a late response", async () => {
    let resolveFirst: ((value: unknown) => void) | undefined;
    const firstResponse = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("encounter-a")) {
        await firstResponse;
        return {
          ok: true,
          json: async () => ({
            data: {
              state: "ready",
              draftOnly: true,
              formalState: "blocked",
              knowledgeDegraded: false,
              abstention: null,
              candidates: [
                {
                  candidateId: "l4-old",
                  kind: "WESTERN_DRUG",
                  displayName: "旧接诊药",
                  selectable: true,
                  draftOnly: true,
                  formalState: "blocked",
                  safety: { l4Overall: "ABSTAINED", l4SafetyPassed: false },
                  evidence: [],
                },
              ],
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            state: "ready",
            draftOnly: true,
            formalState: "blocked",
            knowledgeDegraded: false,
            abstention: null,
            candidates: [],
          },
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);
    const { rerender } = render(
      <MedicationCandidatesPanel encounterId="encounter-a" />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    rerender(<MedicationCandidatesPanel encounterId="encounter-b" />);
    expect(screen.queryByText("旧接诊药")).not.toBeInTheDocument();
    expect(screen.getByText(medicationCandidateCopy.idle)).toBeInTheDocument();
    resolveFirst?.({});
    await waitFor(() => {
      expect(screen.queryByText("旧接诊药")).not.toBeInTheDocument();
    });
  });
});

describe("MedicationCandidatesPanel unknown apply outcome", () => {
  const readyCandidates = {
    state: "ready",
    draftOnly: true,
    formalState: "blocked",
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
        evidence: [{ displayLabel: "合成夹具（非官方出处）" }],
      },
    ],
  };

  it("keeps the original apply key after a lost receipt and does not POST a second key", async () => {
    const keys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("medication-candidate-apply-operations")) {
        return {
          ok: false,
          status: 404,
          json: async () => ({
            error: {
              code: "MEDICATION_CANDIDATE_APPLY_OPERATION_NOT_FOUND",
              message: "未找到",
            },
          }),
        };
      }
      if (String(url).includes("/apply")) {
        keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        expect(init?.body).toBe(JSON.stringify({ expectedVersion: 1 }));
        throw new TypeError("Failed to fetch");
      }
      if (
        String(url).includes("/medication-candidates") &&
        init?.method === "POST"
      ) {
        return { ok: true, json: async () => ({ data: readyCandidates }) };
      }
      if (String(url).includes("/prescription-draft")) {
        return {
          ok: true,
          json: async () => ({
            data: {
              prescription: {
                id: "rx-1",
                encounterId: "encounter-7",
                status: "DRAFT",
                version: 1,
                lines: [{ lineId: "keep", drugDisplayName: "旧行" }],
                updatedAt: "2026-09-17T12:00:00.000Z",
              },
            },
          }),
        };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const onOpenManualPrescription = vi.fn();
    render(
      <MedicationCandidatesPanel
        encounterId="encounter-7"
        onOpenManualPrescription={onOpenManualPrescription}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("对乙酰氨基酚");
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(
      await screen.findByText(/本接诊有处方写入结果待核实/),
    ).toBeInTheDocument();
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^l4-apply:encounter-7:l4-ok:/);
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(keys).toHaveLength(1);
    expect(
      screen.getByRole("button", {
        name: medicationCandidateCopy.manualEntryAction,
      }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", {
        name: encounterDraftWriteCopy.reconcileAction,
      }),
    );
    expect(
      await screen.findByText(/只读核对仍不能证明原操作成功或失败/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(keys).toEqual([keys[0]]);
    expect(onOpenManualPrescription).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", {
        name: encounterDraftWriteCopy.viewDraftAction,
      }),
    );
    expect(onOpenManualPrescription).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", {
        name: medicationCandidateCopy.manualEntryAction,
      }),
    ).toBeDisabled();
    expect(
      fetchMock.mock.calls.filter((call) => String(call[0]).includes("/apply")),
    ).toHaveLength(1);
    expect(
      screen.getByText(encounterDraftWriteCopy.paperContinuity),
    ).toBeInTheDocument();
    expect(
      screen.getByText(encounterDraftWriteCopy.liveRecoveryBlocked),
    ).toBeInTheDocument();
  });

  it("keeps the original apply key after 503 REQUEST_FAILED and does not mint a second key", async () => {
    const keys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        return {
          ok: false,
          status: 503,
          json: async () => ({
            error: { code: "REQUEST_FAILED", message: "upstream unavailable" },
          }),
        };
      }
      if (
        String(url).includes("/medication-candidates") &&
        init?.method === "POST"
      ) {
        return { ok: true, json: async () => ({ data: readyCandidates }) };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("对乙酰氨基酚");
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(
      await screen.findByText(/本接诊有处方写入结果待核实/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(keys).toEqual([keys[0]]);
    expect(keys[0]).toMatch(/^l4-apply:encounter-7:l4-ok:/);
    expect(screen.queryByText(/已写入处方草稿/)).not.toBeInTheDocument();
  });

  it("does not unlock after 200 {data:null} and does not show a green sync receipt", async () => {
    const keys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        keys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: null }),
        };
      }
      if (
        String(url).includes("/medication-candidates") &&
        init?.method === "POST"
      ) {
        return { ok: true, json: async () => ({ data: readyCandidates }) };
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<MedicationCandidatesPanel encounterId="encounter-7" />);
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("对乙酰氨基酚");
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(
      await screen.findByText(/本接诊有处方写入结果待核实/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(keys).toHaveLength(1);
    expect(screen.queryByText(/已写入处方草稿/)).not.toBeInTheDocument();
    expect(screen.queryByText(/草稿已同步/)).not.toBeInTheDocument();
  });

  it("does not claim an unrequested candidate was signed with the prescription", () => {
    render(
      <MedicationCandidatesPanel
        encounterId="encounter-7"
        formalPrescriptionSigned
      />,
    );
    expect(
      screen.getByText("尚未请求。系统不会自动推荐用药。"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(medicationCandidateCopy.signedNote),
    ).toBeInTheDocument();
    expect(screen.queryByText(/用药候选已由医生签署/)).not.toBeInTheDocument();
    expect(screen.queryByText(/已纳入正式处方/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(medicationCandidateCopy.draftOnly),
    ).not.toBeInTheDocument();
  });

  it("does not label an unapplied blocked candidate as included in a signed prescription", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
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
                candidateId: "blocked-amoxicillin",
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
      })),
    );
    const { rerender } = render(
      <MedicationCandidatesPanel encounterId="encounter-7" />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("阿莫西林");
    // Simulate physician signing the prescription
    rerender(
      <MedicationCandidatesPanel
        encounterId="encounter-7"
        formalPrescriptionSigned
      />,
    );
    // The blocked candidate must NOT show "已纳入正式处方"
    const card = screen.getByText("阿莫西林").closest(".v4-drug-rec-card");
    expect(card).not.toBeNull();
    expect(card).not.toHaveTextContent("已纳入正式处方");
    expect(card).not.toHaveTextContent("用药候选已由医生签署");
    const btn = card!.querySelector("button");
    expect(btn).not.toBeNull();
    expect(btn).toBeDisabled();
  });

  it("does not label an unselected candidate as included in a signed prescription", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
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
                candidateId: "unselected-paracetamol",
                kind: "WESTERN_DRUG",
                displayName: "对乙酰氨基酚",
                selectable: true,
                draftOnly: true,
                formalState: "blocked",
                safety: { l4Overall: "PASS", l4SafetyPassed: true },
                evidence: [],
              },
            ],
          },
        }),
      })),
    );
    const { rerender } = render(
      <MedicationCandidatesPanel encounterId="encounter-7" />,
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.requestAction,
      }),
    );
    await screen.findByText("对乙酰氨基酚");
    rerender(
      <MedicationCandidatesPanel
        encounterId="encounter-7"
        formalPrescriptionSigned
      />,
    );
    const card = screen.getByText("对乙酰氨基酚").closest(".v4-drug-rec-card");
    expect(card).not.toHaveTextContent("已纳入正式处方");
    expect(card).not.toHaveTextContent("用药候选已由医生签署");
    expect(screen.queryByText(/用药候选已由医生签署/)).not.toBeInTheDocument();
  });
});
