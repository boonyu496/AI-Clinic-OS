import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VisitHistoryCompanionCard } from "./VisitHistoryCompanionCard";
import { visitFactCopy } from "./visit-fact-copy";

afterEach(() => {
  cleanup();
});

describe("VisitHistoryCompanionCard", () => {
  it("does not invent chronic, allergy, or history-prescription facts", () => {
    render(
      <VisitHistoryCompanionCard
        allergyLines={[visitFactCopy.noAllergy]}
        conditionLines={[visitFactCopy.noCondition]}
        copyReason={visitFactCopy.copyDisabled}
        historyDateLabel={null}
      />,
    );
    expect(screen.getByText(/未建立已确认慢病记录/)).toBeInTheDocument();
    expect(screen.getByText(visitFactCopy.noAllergy)).toBeInTheDocument();
    expect(screen.getByText(visitFactCopy.noHistoryRx)).toBeInTheDocument();
    expect(screen.queryByText(/上次就诊处方 \(/)).not.toBeInTheDocument();
    expect(screen.queryByText(/高血压 5年/)).not.toBeInTheDocument();
    expect(screen.queryByText(/青霉素/)).not.toBeInTheDocument();
    expect(screen.queryByText(/氨氯地平/)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /复制上次处方到本次/ }),
    ).toBeDisabled();
    expect(screen.getByText(visitFactCopy.copyDisabled)).toBeInTheDocument();
  });

  it("still disables copy when a prior encounter exists without a verifiable prescription", () => {
    render(
      <VisitHistoryCompanionCard
        allergyLines={["青霉素过敏 (已确认)"]}
        conditionLines={["2型糖尿病 (已确认)"]}
        copyReason={visitFactCopy.copyDisabled}
        historyDateLabel={null}
      />,
    );
    expect(screen.getByText(/2型糖尿病/)).toBeInTheDocument();
    expect(screen.getByText(/青霉素过敏/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-08-15/)).not.toBeInTheDocument();
    expect(screen.queryByText(/上次就诊处方 \(/)).not.toBeInTheDocument();
    expect(screen.getByText(visitFactCopy.noHistoryRx)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /复制上次处方到本次/ }),
    ).toBeDisabled();
    expect(screen.queryByText(/氨氯地平/)).not.toBeInTheDocument();
  });
});
