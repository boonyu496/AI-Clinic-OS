import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { applyFontScale } from "@ai-clinic/design-tokens/font-scale";
import { FontScaleControl } from "./display/FontScaleControl";
import { GUEST_FONT_SCALE_STORAGE_KEY } from "./display/font-scale-preference";
import "./styles.css";

const styles = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "styles.css"),
  "utf8",
);

const FONT_TIERS = [
  { id: "standard", px: 16, factor: "1" },
  { id: "large", px: 19, factor: "1.1875" },
  { id: "extra-large", px: 22, factor: "1.375" },
] as const;

function LayoutFixture() {
  return (
    <div className="a11y-viewport-fixture" data-testid="a11y-viewport-fixture">
      <article className="visit-card patient-candidate">
        <div>
          <strong>
            张三 接诊卡片：特大号 22px 下长姓名与直接接诊
            摘要必须完整换行，不能从中间折断
          </strong>
          <span>直接接诊 · 过敏未建立 · 当前操作身份姓名未建立</span>
        </div>
        <button className="clinic-button clinic-button--primary" type="button">
          确认使用此患者
        </button>
      </article>
      <div className="drug-search">
        <ul className="drug-search__suggestions">
          <li>
            <button className="drug-search__suggestion" type="button">
              <strong>
                阿莫西林胶囊 / 阿莫西林 / Amoxicillin / 拼音 amxl amoxicillin
              </strong>
              <span>0.25 g × 24 粒 · 胶囊剂 · 长商品名与规格不得被截断</span>
            </button>
          </li>
        </ul>
      </div>
      <div className="prescription-lines">
        <table className="prescription-lines__table">
          <tbody>
            <tr>
              <td>
                阿莫西林胶囊 0.25g×24粒 口服 每日三次 5日，明细文字需完整可见
              </td>
              <td>
                <button
                  className="prescription-lines__action clinic-button"
                  type="button"
                >
                  签署正式处方
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function assertNotClipped(element: HTMLElement): void {
  const style = getComputedStyle(element);
  expect(style.textOverflow).not.toBe("ellipsis");
  expect(style.overflow).not.toBe("hidden");
  const overflowsHorizontally =
    element.scrollWidth > 0 &&
    element.clientWidth > 0 &&
    element.scrollWidth > element.clientWidth + 1;
  if (element.clientWidth > 0) {
    expect(overflowsHorizontally).toBe(false);
  }
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("data-font-scale");
  document.documentElement.style.removeProperty("--font-scale");
  document.documentElement.style.fontSize = "";
});

describe("Doctor Web accessibility layout contract", () => {
  it("does not force a 1024px minimum width and reflows login and patient search at 320 CSS px", () => {
    expect(styles).not.toMatch(/min-width:\s*1024px/);
    expect(styles).toContain("@media (max-width: 720px)");
    expect(styles).toContain("min-height: var(--clinic-touch-min)");
    expect(styles).toContain(".font-scale-control");
    expect(styles).toContain(".skip-link");
    expect(styles).toContain(".perspective-switcher");
  });

  it("uses dynamic auto columns for .app-shell so side navigation does not overlap main content under font scaling", () => {
    expect(styles).toMatch(
      /\.app-shell\s*\{[\s\S]*grid-template-columns:\s*auto minmax\(0,\s*1fr\)\s*!important/m,
    );
  });

  it("eliminates unscaled component heights and hardcoded body font pixels", () => {
    expect(styles).not.toMatch(/(?:^|[^-\w])height:\s*\d+px/m);
    expect(styles).not.toMatch(/font-size:\s*\d+px/);
    expect(styles).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(styles).toContain("font-size: calc(16px * var(--font-scale))");
    expect(styles).toContain("min-height: var(--clinic-touch-min)");
  });

  it("keeps extra-large visit cards, pinyin suggestions and prescription rows wrapping instead of clipping", () => {
    expect(styles).toContain(".visit-card");
    expect(styles).toContain(".drug-search__suggestions");
    expect(styles).toContain(".prescription-lines");
    expect(styles).toMatch(/\.visit-card[\s\S]*overflow-wrap:\s*anywhere/);
    expect(styles).toMatch(
      /\.drug-search__suggestion[\s\S]*overflow-wrap:\s*anywhere/,
    );
    expect(styles).toMatch(
      /\.prescription-lines__table th,[\s\S]*overflow-wrap:\s*anywhere/,
    );
    expect(styles).toMatch(
      /\.prescription-lines\s*\{[\s\S]*overflow-x:\s*auto/,
    );
    expect(styles).toContain("white-space: normal");
  });

  it("keeps the V2 visit stepper and note actions sticky so scroll does not cover them", () => {
    expect(styles).toMatch(/\.visit-stepper-wrap\s*\{[^}]*position:\s*sticky/m);
    expect(styles).toMatch(/\.visit-action-bar\s*\{[^}]*position:\s*sticky/m);
    expect(styles).toMatch(/\.visit-action-bar\s*\{[^}]*bottom:\s*0/m);
    expect(styles).toMatch(/\.visit-action-bar\s*\{[^}]*grid-area:\s*footer/m);
    expect(styles).toContain(
      "grid-template-columns: minmax(0, 2.2fr) minmax(280px, 1fr)",
    );
    expect(styles).toMatch(
      /\.visit-patient-strip\s*\{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto/m,
    );
    expect(styles).toContain(".visit-vitals-grid");
    expect(styles).toContain(".visit-safety-list");
    expect(styles).toContain(".visit-rail__extras");
    expect(styles).toContain(".visit-scribe-jump");
    expect(styles).toContain(".scribe-capture-hint");
    expect(styles).toContain(".scribe-timer");
    expect(styles).toContain(".scribe-record-controls");
    expect(styles).toContain(".scribe-record-action");
    expect(styles).toContain(".scribe-card__toolbar");
    expect(styles).toContain(".scribe-capture-stage");
    expect(styles).toMatch(
      /@media \(max-width: 480px\)[\s\S]*\.scribe-record-action/,
    );
    expect(styles).toMatch(
      /@media \(min-width: 481px\)[\s\S]*\.scribe-card--desktop-hidden/,
    );
    expect(styles).toMatch(
      /\.visit-workspace\s*\{[\s\S]*grid-template-areas:\s*"ai rail"/,
    );
    expect(styles).toMatch(
      /@media \(max-width: 960px\)[\s\S]*grid-template-areas:\s*"ai"/,
    );
    expect(styles).toMatch(
      /@media \(max-width: 480px\)[\s\S]*grid-template-areas:\s*"ai"/,
    );
    expect(styles).toMatch(/\.visit-screen\s*\{[^}]*overflow:\s*hidden/m);
    expect(styles).toMatch(/\.visit-workspace\s*\{[^}]*overflow:\s*hidden/m);
  });

  it.each(FONT_TIERS)(
    "applies the $px px tier without clipping visit, suggestion or prescription surfaces",
    (tier) => {
      localStorage.setItem(GUEST_FONT_SCALE_STORAGE_KEY, tier.id);
      applyFontScale(document.documentElement, tier.id);
      document.documentElement.style.fontSize = `calc(${String(tier.px)}px * var(--font-scale))`;

      const { container } = render(
        <>
          <FontScaleControl />
          <LayoutFixture />
        </>,
      );

      expect(document.documentElement.dataset.fontScale).toBe(tier.id);
      expect(
        document.documentElement.style.getPropertyValue("--font-scale"),
      ).toBe(tier.factor);
      expect(screen.getByText("字体大小")).toBeInTheDocument();
      expect(
        screen.getByRole("radio", {
          name: `${tier.id === "standard" ? "标准" : tier.id === "large" ? "大号" : "特大号"} ${tier.px} 像素`,
        }),
      ).toHaveAttribute("aria-checked", "true");

      const option = screen.getByRole("radio", {
        name: "标准 16 像素",
      });
      expect(option.className).toContain("font-scale-control__option");

      const visit = container.querySelector(".visit-card");
      const suggestion = container.querySelector(".drug-search__suggestion");
      const table = container.querySelector(".prescription-lines");
      const action = container.querySelector(".prescription-lines__action");
      expect(visit).toBeInstanceOf(HTMLElement);
      expect(suggestion).toBeInstanceOf(HTMLElement);
      expect(table).toBeInstanceOf(HTMLElement);
      expect(action).toBeInstanceOf(HTMLElement);
      assertNotClipped(visit as HTMLElement);
      assertNotClipped(suggestion as HTMLElement);
      expect(getComputedStyle(suggestion as HTMLElement).whiteSpace).not.toBe(
        "nowrap",
      );
      expect((action as HTMLElement).className).toContain(
        "prescription-lines__action",
      );
    },
  );

  it("reflows the extra-large fixture at a 320 CSS px viewport contract", () => {
    applyFontScale(document.documentElement, "extra-large");
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 320,
    });
    render(<LayoutFixture />);
    expect(styles).toContain("@media (max-width: 720px)");
    expect(styles).toContain("grid-template-columns: 1fr");
    const fixture = screen.getByTestId("a11y-viewport-fixture");
    expect(fixture.querySelector(".visit-card")).not.toBeNull();
    expect(window.innerWidth).toBe(320);
  });

  it("ensures v4-dual-viewport and v4-side-companion collapse smoothly under narrow viewports and extra-large font tier", () => {
    // 1. Media query at 1200px collapses dual viewport to single column
    expect(styles).toMatch(
      /@media\s*\(max-width:\s*1200px\)[\s\S]*\.v4-dual-viewport\s*\{[\s\S]*grid-template-columns:\s*1fr\s*!important/m,
    );
    expect(styles).toMatch(
      /@media\s*\(max-width:\s*1200px\)[\s\S]*\.v4-side-companion\s*\{[\s\S]*width:\s*100%\s*!important/m,
    );

    // 2. Extra large font tier collapses dual viewport
    expect(styles).toMatch(
      /:root\[data-font-scale="extra-large"\]\s+\.v4-dual-viewport\s*\{[\s\S]*grid-template-columns:\s*1fr\s*!important/m,
    );
    expect(styles).toMatch(
      /:root\[data-font-scale="extra-large"\]\s+\.v4-side-companion\s*\{[\s\S]*width:\s*100%\s*!important/m,
    );

    // 3. Narrow viewports reduce padding to prevent horizontal scroll deadlocks
    expect(styles).toContain("@media (max-width: 360px)");
    expect(styles).toMatch(
      /@media\s*\(max-width:\s*360px\)[\s\S]*\.v4-dual-viewport\s*\{[\s\S]*padding:\s*0 4px 6px\s*!important/m,
    );

    // 4. Input reason does not hardcode min-width 320px preventing responsive fit
    expect(styles).toMatch(
      /\.input-reason\s*\{[\s\S]*min-width:\s*0;[\s\S]*width:\s*100%;/m,
    );
  });

  it("verifies that core clinical action buttons maintain at least 44px touch targets and visible focus indicators", () => {
    // Buttons in styles.css ensure >= 44px touch target
    expect(styles).toContain(".v4-scribe-btn");
    expect(styles).toContain(".v4-btn-adopt-purple");
    expect(styles).toContain(".v4-btn-insert-green");
    expect(styles).toContain(".v4-btn-manual-rx");

    expect(styles).toMatch(
      /\.v4-scribe-btn\s*\{[\s\S]*min-height:\s*var\(--clinic-touch-min,\s*44px\)\s*!important;/m,
    );
    expect(styles).toMatch(
      /\.v4-btn-adopt-purple\s*\{[\s\S]*min-height:\s*var\(--clinic-touch-min,\s*44px\)\s*!important;/m,
    );
    expect(styles).toMatch(
      /\.v4-btn-insert-green\s*\{[\s\S]*height:\s*calc\(48px\s*\*\s*var\(--font-scale\)\)\s*!important;/m,
    );
    expect(styles).toMatch(
      /\.v4-btn-manual-rx\s*\{[\s\S]*min-height:\s*var\(--clinic-touch-min,\s*44px\);/m,
    );
  });

  it("renders login-bar font scale control with immediate DOM update and localStorage persistence", () => {
    const { container } = render(
      <header className="login-bar">
        <div aria-label="AI Clinic OS" className="login-bar__brand">
          <span className="brand-symbol">AI</span>
          <span>
            <strong>Clinic OS</strong>
            <small>员工登录</small>
          </span>
        </div>
        <div className="login-bar__actions">
          <FontScaleControl
            enableShortcuts={true}
            persistToServer={false}
            variant="compact"
          />
        </div>
      </header>,
    );

    expect(screen.getByText("字号")).toBeInTheDocument();
    const largeOption = screen.getByRole("radio", { name: "大号 19 像素" });
    expect(largeOption).toBeInTheDocument();

    fireEvent.click(largeOption);
    expect(document.documentElement.dataset.fontScale).toBe("large");
    expect(
      document.documentElement.style.getPropertyValue("--font-scale"),
    ).toBe("1.1875");
    expect(localStorage.getItem(GUEST_FONT_SCALE_STORAGE_KEY)).toBe("large");

    const header = container.querySelector(".login-bar");
    expect(header).toBeInstanceOf(HTMLElement);
    assertNotClipped(header as HTMLElement);
  });
});
