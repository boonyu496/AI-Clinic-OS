import { describe, expect, it } from "vitest";
import {
  domainDisplayLabel,
  resolveKnowledgeDomain,
  resolveKnowledgeProfile,
} from "./knowledge-profile.js";

describe("knowledge profile source mapping", () => {
  it("does not map synthetic, open, or unverified sources to official drug labels", () => {
    expect(
      resolveKnowledgeDomain({
        identityKind: "drug",
        sourceKind: "SYNTHETIC_TEST_ONLY",
      }),
    ).toBe("KB-SYNTHETIC-TEST");
    expect(
      domainDisplayLabel("KB-SYNTHETIC-TEST", undefined, "SYNTHETIC_TEST_ONLY"),
    ).toBe("合成夹具（非官方出处）");
    expect(
      resolveKnowledgeDomain({
        identityKind: "drug",
        sourceKind: "OPEN_SOURCE",
      }),
    ).toBe("KB-SYNTHETIC-TEST");
    expect(
      domainDisplayLabel("KB-SYNTHETIC-TEST", undefined, "OPEN_SOURCE"),
    ).toBe("非官方参考（未核验）");
    expect(
      resolveKnowledgeDomain({
        identityKind: "drug",
        sourceKind: "NMPA_PUBLIC_QUERY",
      }),
    ).toBe("KB-SYNTHETIC-TEST");
    expect(
      resolveKnowledgeDomain({
        identityKind: "herb",
        sourceKind: "OFFICIAL",
      }),
    ).toBe("KB-TCM-OFFICIAL");
    expect(
      resolveKnowledgeDomain({
        identityKind: "drug",
        sourceKind: "OFFICIAL",
      }),
    ).toBe("KB-DRUG-OFFICIAL");
    expect(domainDisplayLabel("KB-DRUG-OFFICIAL")).toBe("药品说明书/药典标准");
  });

  it("resolves western and tcm clinic knowledge profiles without inventing new domains", () => {
    expect(
      resolveKnowledgeProfile("clinic.p0.western-default.v1")?.domainWeights[
        "KB-TCM-CLASSICS"
      ],
    ).toBe(0);
    expect(
      resolveKnowledgeProfile("clinic.p0.tcm-default.v1")?.domainWeights[
        "KB-DRUG-OFFICIAL"
      ],
    ).toBe(0);
    expect(resolveKnowledgeProfile("unknown-profile")).toBeNull();
  });
});
