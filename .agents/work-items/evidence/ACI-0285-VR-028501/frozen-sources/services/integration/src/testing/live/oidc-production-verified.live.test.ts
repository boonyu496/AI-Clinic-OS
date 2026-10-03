import { describe, expect, it } from "vitest";
import { selectRuntimeResolver } from "../../runtime-resolver-selection.js";
import {
  liveIntegrationEnabled,
  requireLiveLabEnv,
} from "./aci0139-live-env.js";

describe.skipIf(!liveIntegrationEnabled())(
  "ACI-0139 OIDC production_verified boundary",
  () => {
    it("keeps production_verified fail-closed without an identity-domain repository factory", () => {
      const result = selectRuntimeResolver({
        environment: {
          NODE_ENV: "production",
          IAM_RUNTIME_MODE: "production_verified",
          OIDC_ISSUER: "https://idp.example.invalid",
          OIDC_AUDIENCE: "ai-clinic-integration",
        },
        developmentResolverFactory: () => {
          throw new Error("development resolver must not assemble");
        },
      });

      expect(result.mode).toBe("disabled");
      expect(result.protectedTrafficReady).toBe(false);
      if (result.mode !== "disabled") throw new Error("unreachable");
      expect(result.reason).toMatch(/identity domain repository/i);
    });

    it("records whether the synthetic Medplum exposes OIDC discovery without claiming principal resolution", async () => {
      const env = requireLiveLabEnv();
      const response = await fetch(
        new URL(".well-known/openid-configuration", env.medplumBaseUrl),
      );
      expect(
        [200, 404].includes(response.status),
        `unexpected discovery status ${response.status}`,
      ).toBe(true);
      if (response.status === 200) {
        const body = (await response.json()) as { issuer?: string };
        expect(typeof body.issuer).toBe("string");
      }
    });
  },
);
