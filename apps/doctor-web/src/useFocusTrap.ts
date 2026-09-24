import { useEffect, useRef } from "react";

export interface UseFocusTrapOptions {
  active?: boolean | undefined;
  onEscape?: (() => void) | undefined;
  initialFocusSelector?: string | undefined;
  restoreFocus?: boolean | undefined;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function isFocusable(el: HTMLElement): boolean {
  if (
    el.hasAttribute("disabled") ||
    el.getAttribute("aria-hidden") === "true"
  ) {
    return false;
  }
  if (el.style.display === "none" || el.style.visibility === "hidden") {
    return false;
  }
  return true;
}

export function useFocusTrap<T extends HTMLElement = HTMLDivElement>(
  options: UseFocusTrapOptions = {},
) {
  const {
    active = true,
    onEscape,
    initialFocusSelector,
    restoreFocus = true,
  } = options;
  const containerRef = useRef<T | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active) return;

    // Capture the trigger element that had focus before dialog opened
    previousActiveElementRef.current =
      (document.activeElement as HTMLElement) || null;

    const container = containerRef.current;
    if (!container) return;

    function getFocusableElements(): HTMLElement[] {
      if (!container) return [];
      const elements = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      return elements.filter(isFocusable);
    }

    // Move initial focus inside dialog
    const focusables = getFocusableElements();
    if (initialFocusSelector) {
      const initialEl =
        container.querySelector<HTMLElement>(initialFocusSelector);
      if (initialEl && isFocusable(initialEl)) {
        initialEl.focus();
      } else if (focusables.length > 0 && focusables[0]) {
        focusables[0].focus();
      } else {
        container.focus();
      }
    } else if (focusables.length > 0 && focusables[0]) {
      focusables[0].focus();
    } else {
      container.focus();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (onEscape) {
          event.preventDefault();
          event.stopPropagation();
          onEscape();
        }
        return;
      }

      if (event.key === "Tab") {
        const currentFocusables = getFocusableElements();
        if (currentFocusables.length === 0) {
          event.preventDefault();
          container?.focus();
          return;
        }

        const firstElement = currentFocusables[0];
        const lastElement = currentFocusables[currentFocusables.length - 1];
        const activeEl = document.activeElement;

        if (event.shiftKey) {
          // Shift + Tab backward
          if (activeEl === firstElement || !container?.contains(activeEl)) {
            event.preventDefault();
            if (lastElement) {
              lastElement.focus();
            }
          }
        } else {
          // Tab forward
          if (activeEl === lastElement || !container?.contains(activeEl)) {
            event.preventDefault();
            if (firstElement) {
              firstElement.focus();
            }
          }
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      if (restoreFocus && previousActiveElementRef.current) {
        try {
          previousActiveElementRef.current.focus();
        } catch {
          // Ignore if previous element is no longer in DOM
        }
      }
    };
  }, [active, onEscape, initialFocusSelector, restoreFocus]);

  return containerRef;
}
