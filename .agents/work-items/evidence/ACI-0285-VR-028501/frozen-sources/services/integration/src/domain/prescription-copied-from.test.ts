import { describe, expect, it } from "vitest";
import { copiedFromRejection } from "./prescription.js";

describe("copiedFromRejection", () => {
  const copiedFrom = {
    encounterId: "encounter-old",
    prescriptionId: "rx-old",
    version: 3,
  };
  const source = {
    id: "rx-old",
    encounterId: "encounter-old",
    status: "SIGNED" as const,
    version: 3,
  };

  it("accepts a signed prescription from another encounter of the same lookup", () => {
    expect(
      copiedFromRejection({
        currentEncounterId: "encounter-current",
        copiedFrom,
        source,
      }),
    ).toBeUndefined();
  });

  it("rejects copying the current encounter onto itself", () => {
    expect(
      copiedFromRejection({
        currentEncounterId: "encounter-old",
        copiedFrom,
        source,
      }),
    ).toMatchObject({ code: "PRESCRIPTION_COPY_SOURCE_INVALID" });
  });

  it("rejects unsigned or missing sources", () => {
    expect(
      copiedFromRejection({
        currentEncounterId: "encounter-current",
        copiedFrom,
        source: { ...source, status: "DRAFT" },
      }),
    ).toMatchObject({ code: "PRESCRIPTION_COPY_SOURCE_INVALID" });
    expect(
      copiedFromRejection({
        currentEncounterId: "encounter-current",
        copiedFrom,
        source: undefined,
      }),
    ).toMatchObject({ code: "PRESCRIPTION_COPY_SOURCE_INVALID" });
  });

  it("rejects a source id or version mismatch", () => {
    expect(
      copiedFromRejection({
        currentEncounterId: "encounter-current",
        copiedFrom,
        source: { ...source, version: 2 },
      }),
    ).toMatchObject({ code: "PRESCRIPTION_COPY_SOURCE_INVALID" });
  });
});
