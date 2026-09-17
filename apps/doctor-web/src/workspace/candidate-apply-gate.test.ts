import { describe, expect, it } from "vitest";
import { candidateMayApplyToDraft } from "./candidate-apply-gate";

const allowed = {
  candidateId: "l4-ok",
  selectable: true,
  draftOnly: true,
  formalState: "blocked",
  safety: { l4Overall: "ABSTAINED" },
};

describe("candidateMayApplyToDraft", () => {
  it("allows only selectable draft-only blocked-formal candidates with PASS or ABSTAINED", () => {
    expect(candidateMayApplyToDraft(allowed)).toBe(true);
    expect(
      candidateMayApplyToDraft({
        ...allowed,
        safety: { l4Overall: "PASS" },
      }),
    ).toBe(true);
  });

  it("fail-closes contradictory BLOCKED responses even when selectable is true", () => {
    expect(
      candidateMayApplyToDraft({
        ...allowed,
        selectable: true,
        safety: { l4Overall: "BLOCKED" },
      }),
    ).toBe(false);
  });

  it("fail-closes missing fields", () => {
    expect(candidateMayApplyToDraft(undefined)).toBe(false);
    expect(candidateMayApplyToDraft({ ...allowed, candidateId: "" })).toBe(
      false,
    );
    expect(candidateMayApplyToDraft({ ...allowed, selectable: false })).toBe(
      false,
    );
    expect(candidateMayApplyToDraft({ ...allowed, draftOnly: false })).toBe(
      false,
    );
    expect(
      candidateMayApplyToDraft({ ...allowed, formalState: "confirmed" }),
    ).toBe(false);
    expect(candidateMayApplyToDraft({ ...allowed, safety: {} })).toBe(false);
    expect(
      candidateMayApplyToDraft({
        selectable: true,
        draftOnly: true,
        formalState: "blocked",
        safety: { l4Overall: "ABSTAINED" },
      }),
    ).toBe(false);
  });
});
