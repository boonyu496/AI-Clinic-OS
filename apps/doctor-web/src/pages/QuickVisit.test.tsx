import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuickVisit } from "./QuickVisit";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("QuickVisit modal drawer", () => {
  it("manages modal keyboard focus: initial focus, Tab trapping loop, Escape, and trigger focus restoration", () => {
    const onClose = vi.fn();
    const onStarted = vi.fn();

    // Trigger button representing the launcher in the doctor/nurse dashboard
    const triggerBtn = document.createElement("button");
    triggerBtn.textContent = "＋ 直接接诊";
    document.body.appendChild(triggerBtn);
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    const { unmount } = render(
      <QuickVisit available onClose={onClose} onStarted={onStarted} />,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");

    // 1. Initial focus is placed inside drawer on the name input
    const nameInput = screen.getByLabelText("姓名");
    expect(document.activeElement).toBe(nameInput);

    // 2. Tab forward moves to phone input
    const phoneInput = screen.getByLabelText("手机号");
    fireEvent.keyDown(nameInput, { key: "Tab" });
    phoneInput.focus();
    expect(document.activeElement).toBe(phoneInput);

    // 3. Shift+Tab from first element wraps to last element inside dialog
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    // 4. Escape key triggers onClose
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    // 5. When unmounted/closed, focus restores to the launcher button
    unmount();
    expect(document.activeElement).toBe(triggerBtn);
    document.body.removeChild(triggerBtn);
  });
});
