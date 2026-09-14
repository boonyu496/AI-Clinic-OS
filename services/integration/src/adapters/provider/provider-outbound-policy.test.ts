import { describe, expect, it } from "vitest";
import { isProviderEndpointAllowed } from "../../domain/scribe-runtime-policy.js";
import { assertProviderEndpointSafe } from "./provider-outbound-policy.js";

describe("provider outbound endpoint policy", () => {
  it("allows official hosts and a server-controlled exact custom host", () => {
    expect(
      isProviderEndpointAllowed("https://raasr.xfyun.cn/v2/api/upload"),
    ).toBe(true);
    expect(isProviderEndpointAllowed("https://api.deepseek.com/v1")).toBe(true);
    expect(
      isProviderEndpointAllowed("https://llm.example.cn/v1", {
        allowedCustomHosts: ["llm.example.cn"],
      }),
    ).toBe(true);
    expect(
      isProviderEndpointAllowed("https://child.llm.example.cn/v1", {
        allowedCustomHosts: ["llm.example.cn"],
      }),
    ).toBe(false);
  });

  it("rejects literals, metadata, credentials and test hosts by default", () => {
    expect(isProviderEndpointAllowed("http://127.0.0.1:8080/v1")).toBe(false);
    expect(
      isProviderEndpointAllowed("http://169.254.169.254/latest/meta-data"),
    ).toBe(false);
    expect(
      isProviderEndpointAllowed("https://user:pass@api.deepseek.com/v1"),
    ).toBe(false);
    expect(isProviderEndpointAllowed("http://llm.example.test/v1")).toBe(false);
    expect(
      isProviderEndpointAllowed("http://llm.example.test/v1", {
        allowTestHosts: true,
      }),
    ).toBe(true);
  });

  it("fails closed when an allowed hostname resolves to a private address", async () => {
    await expect(
      assertProviderEndpointSafe("https://llm.example.cn/v1", {
        allowedCustomHosts: ["llm.example.cn"],
        lookupImplementation: async () => [
          { address: "169.254.169.254", family: 4 },
        ],
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_ENDPOINT_FORBIDDEN" });
  });
});
