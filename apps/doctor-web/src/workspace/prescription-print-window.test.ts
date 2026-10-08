import { afterEach, describe, expect, it, vi } from "vitest";
import { openPrescriptionPrintWindow } from "./prescription-print-window";

afterEach(() => vi.unstubAllGlobals());

function popup() {
  const value = {
    closed: false,
    opener: {},
    document: { write: vi.fn(), close: vi.fn() },
    focus: vi.fn(),
    print: vi.fn(),
    close: vi.fn(),
  };
  vi.stubGlobal("open", vi.fn().mockReturnValue(value));
  return value;
}

describe("desktop prescription print window", () => {
  it("opens before the async request and detaches its opener", async () => {
    const p = popup();
    const load = vi.fn(async () => {
      expect(window.open).toHaveBeenCalledWith("", "_blank");
      expect(p.opener).toBeNull();
      return { html: "<h1>synthetic signed prescription</h1>" };
    });
    await openPrescriptionPrintWindow(load);
    expect(p.document.write).toHaveBeenCalledWith(
      "<h1>synthetic signed prescription</h1>",
    );
    expect(p.print).toHaveBeenCalledTimes(1);
  });

  it("previews without invoking a printer or native print dialog", async () => {
    const p = popup();
    await openPrescriptionPrintWindow(async () => ({ html: "preview" }), {
      previewOnly: true,
    });
    expect(p.document.write).toHaveBeenCalledWith("preview");
    expect(p.print).not.toHaveBeenCalled();
  });

  it("does not request sensitive content when popups are blocked", async () => {
    vi.stubGlobal("open", vi.fn().mockReturnValue(null));
    const load = vi.fn();
    await expect(openPrescriptionPrintWindow(load)).rejects.toMatchObject({
      code: "PRESCRIPTION_PRINT_WINDOW_BLOCKED",
    });
    expect(load).not.toHaveBeenCalled();
  });

  it("closes without disclosing or printing a response after the encounter changes", async () => {
    const p = popup();
    await openPrescriptionPrintWindow(
      async () => ({ html: "stale encounter" }),
      { isCurrent: () => false },
    );
    expect(p.document.write).not.toHaveBeenCalled();
    expect(p.print).not.toHaveBeenCalled();
    expect(p.close).toHaveBeenCalled();
  });

  it("closes a blank window on request/audit failure and preserves the error", async () => {
    const p = popup();
    const error = new Error("audited print request failed");
    await expect(
      openPrescriptionPrintWindow(async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(p.close).toHaveBeenCalled();
    expect(p.document.write).not.toHaveBeenCalled();
    expect(p.print).not.toHaveBeenCalled();
  });
});
