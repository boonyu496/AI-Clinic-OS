import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseEnvironment } from "../../config.js";
import { resolveErpNextRestRuntime } from "../../erpnext-runtime.js";

function loadErpnextLabEnv(): void {
  const file = resolve(process.cwd(), "../../.env.erpnext-lab");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    process.env[line.slice(0, idx)] = line.slice(idx + 1);
  }
}

loadErpnextLabEnv();

function liveEnabled(): boolean {
  return process.env.ACI0164_LIVE_ERPNEXT === "true";
}

describe.skipIf(!liveEnabled())(
  "ACI-0164 Integration ERP REST composition over loopback",
  () => {
    it("performs a read-only Stock Entry query with Host lab.localhost", async () => {
      const adminPassword = process.env.ERPNEXT_LAB_ADMIN_PASSWORD;
      if (!adminPassword) {
        throw new Error(
          "ACI-0164 live test requires ERPNEXT_LAB_ADMIN_PASSWORD from untracked .env.erpnext-lab.",
        );
      }
      const port = process.env.ERPNEXT_LAB_HTTP_PORT ?? "8104";
      const siteHost = process.env.ERPNEXT_LAB_SITE ?? "lab.localhost";
      const runtime = resolveErpNextRestRuntime(
        parseEnvironment({
          ERPNEXT_BASE_URL: `http://127.0.0.1:${port}`,
          ERPNEXT_SITE_HOST: siteHost,
          ERPNEXT_API_KEY: "aci0146lab",
          ERPNEXT_API_SECRET: createHash("sha256")
            .update(`aci0146-api:${adminPassword}`)
            .digest("hex"),
          ERPNEXT_COMPANY:
            process.env.ERPNEXT_LAB_COMPANY ?? "AI Clinic Synthetic",
          ERPNEXT_RECEIVABLE_ACCOUNT:
            process.env.ERPNEXT_LAB_RECEIVABLE_ACCOUNT ?? "Debtors - ACS",
          ERPNEXT_INCOME_ACCOUNT:
            process.env.ERPNEXT_LAB_INCOME_ACCOUNT ?? "Sales - ACS",
          ERPNEXT_CASH_ACCOUNT:
            process.env.ERPNEXT_LAB_CASH_ACCOUNT ?? "Cash - ACS",
        }),
      );
      expect(runtime).toBeDefined();
      await expect(
        runtime?.inventoryWriter.queryMovement({
          scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
          correlationId: "aci0164-live-probe",
          sourceEventId: "stock:tenant-a:clinic-a:aci0164-live-probe",
          idempotencyKey: "aci0164-live-probe-01",
        }),
      ).resolves.toBeUndefined();
    });
  },
);
