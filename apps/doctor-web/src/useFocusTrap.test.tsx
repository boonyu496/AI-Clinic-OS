import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { useFocusTrap } from "./useFocusTrap";

afterEach(() => {
  cleanup();
});

function ModalTestComponent({
  onClose,
  initialFocusSelector,
}: {
  onClose?: (() => void) | undefined;
  initialFocusSelector?: string | undefined;
}) {
  const containerRef = useFocusTrap<HTMLDivElement>({
    onEscape: onClose,
    initialFocusSelector,
  });

  return (
    <div ref={containerRef} role="dialog" aria-modal="true" tabIndex={-1}>
      <button type="button">关闭按钮</button>
      <input type="text" placeholder="输入姓名" />
      <button type="submit">提交</button>
    </div>
  );
}

function WrapperComponent({
  initialFocusSelector,
}: {
  initialFocusSelector?: string | undefined;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        打开弹窗
      </button>
      <input type="text" placeholder="背景输入框" />
      {open ? (
        <ModalTestComponent
          onClose={() => setOpen(false)}
          initialFocusSelector={initialFocusSelector}
        />
      ) : null}
    </div>
  );
}

describe("useFocusTrap", () => {
  it("automatically moves focus into the modal upon opening", () => {
    render(<WrapperComponent />);

    const openBtn = screen.getByRole("button", { name: "打开弹窗" });
    openBtn.focus();
    expect(document.activeElement).toBe(openBtn);

    fireEvent.click(openBtn);

    const closeBtn = screen.getByRole("button", { name: "关闭按钮" });
    expect(document.activeElement).toBe(closeBtn);
  });

  it("supports initialFocusSelector", () => {
    render(<WrapperComponent initialFocusSelector="input" />);

    const openBtn = screen.getByRole("button", { name: "打开弹窗" });
    openBtn.focus();
    fireEvent.click(openBtn);

    const input = screen.getByPlaceholderText("输入姓名");
    expect(document.activeElement).toBe(input);
  });

  it("traps keyboard focus with Tab cycling and prevents background leakage", () => {
    render(<WrapperComponent />);

    const openBtn = screen.getByRole("button", { name: "打开弹窗" });
    openBtn.focus();
    fireEvent.click(openBtn);

    const closeBtn = screen.getByRole("button", { name: "关闭按钮" });
    const input = screen.getByPlaceholderText("输入姓名");
    const submitBtn = screen.getByRole("button", { name: "提交" });

    expect(document.activeElement).toBe(closeBtn);

    // Tab forward from closeBtn -> input
    fireEvent.keyDown(closeBtn, { key: "Tab" });
    input.focus();
    expect(document.activeElement).toBe(input);

    // Tab forward from input -> submitBtn
    fireEvent.keyDown(input, { key: "Tab" });
    submitBtn.focus();
    expect(document.activeElement).toBe(submitBtn);

    // Tab forward from submitBtn (last element) -> wraps to closeBtn (first element)!
    fireEvent.keyDown(submitBtn, { key: "Tab" });
    expect(document.activeElement).toBe(closeBtn);
    expect(document.activeElement).not.toBe(
      screen.getByPlaceholderText("背景输入框"),
    );

    // Shift + Tab from closeBtn (first element) -> wraps to submitBtn (last element)!
    fireEvent.keyDown(closeBtn, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(submitBtn);
  });

  it("calls onEscape and restores focus to the trigger button on close", () => {
    render(<WrapperComponent />);

    const openBtn = screen.getByRole("button", { name: "打开弹窗" });
    openBtn.focus();
    expect(document.activeElement).toBe(openBtn);

    fireEvent.click(openBtn);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // Press Escape
    fireEvent.keyDown(document, { key: "Escape" });

    // Dialog closed
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Focus restored to open button
    expect(document.activeElement).toBe(openBtn);
  });
});
