import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FONT_SCALE_IDS,
  FONT_SCALE_TOKENS,
  applyFontScale,
  isFontScaleId,
} from "./font-scale.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const tokensCss = readFileSync(join(here, "tokens.css"), "utf8");

describe("ACI-0110 font scale tokens", () => {
  it("freezes the owner-approved three tiers", () => {
    assert.deepEqual([...FONT_SCALE_IDS], ["standard", "large", "extra-large"]);
    assert.equal(FONT_SCALE_TOKENS.standard.baseFontSizePx, 16);
    assert.equal(FONT_SCALE_TOKENS.standard.factor, "1");
    assert.equal(FONT_SCALE_TOKENS.large.baseFontSizePx, 19);
    assert.equal(FONT_SCALE_TOKENS.large.factor, "1.1875");
    assert.equal(FONT_SCALE_TOKENS["extra-large"].baseFontSizePx, 22);
    assert.equal(FONT_SCALE_TOKENS["extra-large"].factor, "1.375");
  });

  it("keeps CSS custom properties aligned with the frozen factors", () => {
    assert.match(tokensCss, /--font-scale:\s*1;/);
    assert.match(
      tokensCss,
      /:root\[data-font-scale="large"\]\s*\{\s*--font-scale:\s*1\.1875;/,
    );
    assert.match(
      tokensCss,
      /:root\[data-font-scale="extra-large"\]\s*\{\s*--font-scale:\s*1\.375;/,
    );
    assert.match(
      tokensCss,
      /--clinic-font-size-body:\s*calc\(16px \* var\(--font-scale\)\);/,
    );
    assert.match(
      tokensCss,
      /--clinic-font-size-body-large:\s*calc\(16px \* var\(--font-scale\)\);/,
    );
    assert.match(
      tokensCss,
      /--clinic-touch-min:\s*calc\(44px \* var\(--font-scale\)\);/,
    );
  });

  it("locks print media to the standard scale", () => {
    const printBlock = tokensCss.slice(tokensCss.indexOf("@media print"));
    assert.match(printBlock, /--font-scale:\s*1;/);
  });

  it("applies a known scale onto a host element", () => {
    const element = {
      dataset: {},
      style: {
        values: {},
        setProperty(name, value) {
          this.values[name] = value;
        },
      },
    };
    applyFontScale(element, "large");
    assert.equal(element.dataset.fontScale, "large");
    assert.equal(element.style.values["--font-scale"], "1.1875");
    assert.equal(isFontScaleId("extra-large"), true);
    assert.equal(isFontScaleId("huge"), false);
  });
});
