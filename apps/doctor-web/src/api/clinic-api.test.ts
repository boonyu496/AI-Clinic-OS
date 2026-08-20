import { afterEach, describe, expect, it, vi } from "vitest";
import { ClinicApiError, getPrescriptionDraft } from "./clinic-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("clinic API error traceability", () => {
  it("preserves the server correlation id and stable error code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "PRESCRIPTION_DRAFT_VERSION_CONFLICT",
              message: "草稿已被其他更新修改。",
              correlationId: "trace-from-error-envelope",
            },
          }),
          {
            status: 409,
            headers: { "x-correlation-id": "trace-from-header" },
          },
        ),
      ),
    );

    await expect(getPrescriptionDraft("encounter-synthetic")).rejects.toEqual(
      expect.objectContaining({
        name: "ClinicApiError",
        code: "PRESCRIPTION_DRAFT_VERSION_CONFLICT",
        correlationId: "trace-from-error-envelope",
      }),
    );
  });

  it("uses the response correlation header when an error envelope omits it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "INTERNAL_ERROR",
              message: "服务暂时无法完成请求。",
            },
          }),
          {
            status: 500,
            headers: { "x-correlation-id": "trace-from-header" },
          },
        ),
      ),
    );

    try {
      await getPrescriptionDraft("encounter-synthetic");
      throw new Error("Expected API request to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ClinicApiError);
      expect((error as ClinicApiError).correlationId).toBe("trace-from-header");
    }
  });
});
