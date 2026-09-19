import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hashCanonicalJson } from "../../domain/canonical-json-hash.js";
import {
  clinicP0CrossCheckCandidatePin,
  clinicP0CrossCheckV1ContentHash,
  createClinicP0CrossCheckRulePack,
} from "./clinic-p0-cross-check-rule-pack.js";

describe("clinic.p0.cross-check unsigned pack", () => {
  it("loads the empty pairwise snapshot and refuses production pin", () => {
    const pack = createClinicP0CrossCheckRulePack();
    const raw = JSON.parse(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          "../../../resources/safety/clinic-p0-cross-check-v1.json",
        ),
        "utf8",
      ),
    ) as Record<string, unknown>;
    const { contentHash: _ignored, ...body } = raw;
    void _ignored;
    expect(hashCanonicalJson(body)).toBe(clinicP0CrossCheckV1ContentHash);
    expect(pack.contentHash).toBe(clinicP0CrossCheckV1ContentHash);
    expect(pack.pairwiseRules).toEqual([]);
    expect(clinicP0CrossCheckCandidatePin()).toMatchObject({
      signed: false,
      productionPinned: false,
      hasPairwiseCoverage: false,
    });
  });
});
