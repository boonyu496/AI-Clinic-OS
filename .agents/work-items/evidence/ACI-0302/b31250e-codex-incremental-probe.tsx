// Independent ACI-0302 review probe; never part of the candidate commit.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MedicationCandidatesPanel } from "./MedicationCandidatesPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("does not label an unapplied blocked candidate as included in a signed prescription", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({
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
        candidates: [{
          candidateId: "blocked-amoxicillin",
          kind: "WESTERN_DRUG",
          displayName: "阿莫西林",
          selectable: false,
          draftOnly: true,
          formalState: "blocked",
          safety: { l4Overall: "BLOCKED", l4SafetyPassed: false },
          evidence: [],
        }],
      },
    }),
  })));
  const view = render(<MedicationCandidatesPanel encounterId="encounter-7" />);
  fireEvent.click(screen.getByRole("button", { name: "请求用药候选" }));
  const candidate = await screen.findByText("阿莫西林");
  view.rerender(<MedicationCandidatesPanel encounterId="encounter-7" formalPrescriptionSigned />);
  expect(candidate.closest(".v4-drug-rec-card")).not.toHaveTextContent("已纳入正式处方");
});
