// Independent ACI-0302 follow-up probe; not part of candidate code.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MedicationCandidatesPanel } from "./MedicationCandidatesPanel";

afterEach(() => cleanup());

it("does not claim a medication candidate was signed when no candidate was requested", () => {
  render(<MedicationCandidatesPanel encounterId="encounter-7" formalPrescriptionSigned />);
  expect(screen.getByText("尚未请求。系统不会自动推荐用药。")).toBeInTheDocument();
  expect(screen.queryByText(/用药候选已由医生签署为正式处方/)).not.toBeInTheDocument();
});
