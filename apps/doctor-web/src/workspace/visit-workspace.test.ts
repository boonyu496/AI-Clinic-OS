import { describe, expect, it } from "vitest";
import {
  defaultStageForWorkspace,
  previewEncounterCompletionBlockers,
  settlementStepperTone,
  visitWorkspaceId,
} from "./visit-workspace";

describe("visit workspace mapping", () => {
  it("maps six milestones onto four workspaces", () => {
    expect(visitWorkspaceId("intake")).toBe("charting");
    expect(visitWorkspaceId("note")).toBe("charting");
    expect(visitWorkspaceId("rx")).toBe("rx");
    expect(visitWorkspaceId("billing")).toBe("settlement");
    expect(visitWorkspaceId("dispense")).toBe("settlement");
    expect(visitWorkspaceId("complete")).toBe("complete");
  });

  it("keeps the current settlement sub-page when returning to that workspace", () => {
    expect(defaultStageForWorkspace("settlement", "dispense")).toBe("dispense");
    expect(defaultStageForWorkspace("settlement", "note")).toBe("billing");
  });

  it("treats declined dispense as resolved but still warns when billing is unpaid", () => {
    expect(settlementStepperTone("not-started", "not-ready", "declined")).toBe(
      "warning",
    );
    expect(settlementStepperTone("paid", "posted", "signed")).toBe("success");
  });
});

describe("completion preview blockers", () => {
  const ready = {
    identityConfirmation: "recorded" as const,
    noteFormalState: "confirmed" as const,
    diagnosisState: "confirmed" as const,
    prescriptionState: "signed" as const,
    billingState: "paid" as const,
    dispenseState: "posted" as const,
  };

  it("returns no blockers when display states match the server-ready combination", () => {
    expect(previewEncounterCompletionBlockers(ready)).toEqual([]);
  });

  it("does not treat declined prescriptions as waived billing", () => {
    const blockers = previewEncounterCompletionBlockers({
      ...ready,
      prescriptionState: "declined",
      billingState: "not-started",
      dispenseState: "not-ready",
    });
    expect(blockers.map((item) => item.code)).toEqual([
      "BILLING_RESOLUTION_REQUIRED",
    ]);
    expect(blockers[0]?.message).toContain("并不表示本次免收费");
  });

  it("does not invent a no-fee skip when billing has not started", () => {
    const blockers = previewEncounterCompletionBlockers({
      ...ready,
      billingState: "not-started",
    });
    expect(blockers.map((item) => item.code)).toEqual([
      "BILLING_RESOLUTION_REQUIRED",
    ]);
    expect(blockers[0]?.message).toContain("本页不能跳过");
  });

  it("keeps payment-due and voided as resolved billing states", () => {
    expect(
      previewEncounterCompletionBlockers({
        ...ready,
        billingState: "payment-due",
      }),
    ).toEqual([]);
    expect(
      previewEncounterCompletionBlockers({
        ...ready,
        billingState: "voided",
      }),
    ).toEqual([]);
  });

  it("still requires dispense resolution for unsigned drafts, matching the server", () => {
    const blockers = previewEncounterCompletionBlockers({
      ...ready,
      prescriptionState: "draft",
      dispenseState: "not-ready",
    });
    expect(blockers.map((item) => item.code)).toEqual([
      "PRESCRIPTION_DECISION_REQUIRED",
      "DISPENSE_RESOLUTION_REQUIRED",
    ]);
  });
});
