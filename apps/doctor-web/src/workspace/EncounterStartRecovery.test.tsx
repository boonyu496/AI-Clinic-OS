import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EncounterStartRecovery } from "./EncounterStartRecovery";
import {
  beginEncounterStart,
  finishEncounterStart,
  markEncounterStartUnknown,
  readPendingEncounterStart,
} from "../api/encounter-start-recovery";
afterEach(() => {
  cleanup();
  finishEncounterStart();
  vi.unstubAllGlobals();
});
describe("Encounter start recovery controls", () => {
  it("retains original references and permits original-key retry only after read-only absence", async () => {
    beginEncounterStart({
      phase: "ENCOUNTER_START",
      patientId: "synthetic-p1",
      confirmationId: "original-receipt",
      idempotencyKey: "original-key",
    });
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { status: "CONFIRMED_ABSENT" } }),
    });
    vi.stubGlobal("fetch", fetch);
    render(<EncounterStartRecovery />);
    expect(screen.getByRole("button", { name: "核对原操作" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "按原编号重试" }),
    ).not.toBeInTheDocument();
    act(() => markEncounterStartUnknown());
    expect(screen.getByText("操作编号：original-key")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "核对原操作" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "按原编号重试" }),
      ).toBeEnabled(),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toContain(
      "/v1/encounters/start/reconcile",
    );
    expect(readPendingEncounterStart()).toMatchObject({
      idempotencyKey: "original-key",
      confirmationId: "original-receipt",
      state: "RETRY_ORIGINAL",
    });
    expect(
      beginEncounterStart({
        phase: "ENCOUNTER_START",
        patientId: "synthetic-p2",
        confirmationId: "new-receipt",
        idempotencyKey: "new-key",
      }),
    ).toBe(false);
  });
});
