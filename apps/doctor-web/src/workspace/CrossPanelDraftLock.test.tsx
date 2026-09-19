import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MedicationCandidatesPanel } from "./MedicationCandidatesPanel";
import { VisiblePrescriptionDraftTable } from "./VisiblePrescriptionDraftTable";
import { medicationCandidateCopy } from "./medication-candidate-copy";
import {
  encounterDraftWriteCopy,
  resetEncounterDraftWriteGateForTests,
} from "../api/encounter-draft-write-gate";
import {
  savePrescriptionDraft,
  type PrescriptionLineInput,
} from "../api/clinic-api";

afterEach(() => {
  cleanup();
  resetEncounterDraftWriteGateForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown) {
  return { ok: true, json: async () => body };
}

describe("cross-panel encounter draft write lock", () => {
  it("blocks L4 apply and draft PUT while an apply receipt is missing, even if GET returns the old draft", async () => {
    const applyKeys: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/apply")) {
        applyKeys.push(new Headers(init?.headers).get("Idempotency-Key") ?? "");
        throw new TypeError("Failed to fetch");
      }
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
      if (
        String(url).includes("/medication-candidates") &&
        init?.method === "POST"
      ) {
        return jsonResponse({
          data: {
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
                evidence: [],
              },
            ],
          },
        });
      }
      if (
        String(url).includes("/prescription-draft") &&
        (init?.method === "PUT" || init?.method === "POST")
      ) {
        throw new Error("locked encounter must not PUT");
      }
      if (String(url).includes("/prescription-draft")) {
        return jsonResponse({
          data: {
            prescription: {
              id: "rx-1",
              encounterId: "encounter-7",
              patientId: "patient-7",
              status: "DRAFT",
              version: 1,
              lines: [
                {
                  lineId: "keep",
                  catalogItemId: "c1",
                  drugCode: "PARA",
                  drugDisplayName: "旧草稿行",
                  allergenCodes: [],
                  doseAmount: "500",
                  doseUnit: "mg",
                  route: "oral",
                  frequency: "tid",
                  durationDays: "3",
                  totalQuantity: "9",
                  dispensingUnit: "tablet",
                },
              ],
              signGate: { allowed: false, code: "DRAFT", message: "草稿" },
              uiCopy: {},
              updatedAt: "2026-09-17T12:00:00.000Z",
            },
          },
        });
      }
      throw new Error(`unexpected ${String(url)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <>
        <VisiblePrescriptionDraftTable
          encounterId="encounter-7"
          reloadToken={0}
        />
        <MedicationCandidatesPanel encounterId="encounter-7" />
      </>,
    );

    await screen.findByText("旧草稿行");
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
    await screen.findByText(/本接诊有处方写入结果待核实/);
    expect(
      screen.queryByRole("button", { name: "删除" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: medicationCandidateCopy.applyAction,
      }),
    );
    expect(applyKeys).toHaveLength(1);
    await expect(
      savePrescriptionDraft(
        "encounter-7",
        [
          {
            lineId: "keep",
            catalogItemId: "c1",
            drugCode: "PARA",
            drugDisplayName: "手工行",
            allergenCodes: [],
            doseAmount: "500",
            doseUnit: "mg",
            route: "oral",
            frequency: "tid",
            durationDays: "3",
            totalQuantity: "9",
            dispensingUnit: "tablet",
          } satisfies PrescriptionLineInput,
        ],
        "rx-draft-hidden",
      ),
    ).rejects.toMatchObject({ code: "DRAFT_WRITE_OUTCOME_UNKNOWN" });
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
    expect(applyKeys).toEqual([applyKeys[0]]);
    expect(screen.queryByText(/草稿已同步/)).not.toBeInTheDocument();
  });
});
