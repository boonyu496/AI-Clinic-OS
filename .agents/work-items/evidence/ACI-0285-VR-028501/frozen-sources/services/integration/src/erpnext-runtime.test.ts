import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { parseEnvironment } from "./config.js";
import { resolveErpNextRestRuntime } from "./erpnext-runtime.js";

const completeErpEnv = {
  ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
  ERPNEXT_SITE_HOST: "lab.localhost",
  ERPNEXT_API_KEY: "synthetic-key",
  ERPNEXT_API_SECRET: "synthetic-secret",
  ERPNEXT_COMPANY: "AI Clinic Synthetic",
  ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
  ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
  ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
};

const splitErpEnv = {
  ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
  ERPNEXT_SITE_HOST: "lab.localhost",
  ERPNEXT_INVENTORY_API_KEY: "synthetic-stock-key",
  ERPNEXT_INVENTORY_API_SECRET: "synthetic-stock-secret",
  ERPNEXT_BILLING_API_KEY: "synthetic-billing-key",
  ERPNEXT_BILLING_API_SECRET: "synthetic-billing-secret",
  ERPNEXT_COMPANY: "AI Clinic Synthetic",
  ERPNEXT_RECEIVABLE_ACCOUNT: "Debtors - ACS",
  ERPNEXT_INCOME_ACCOUNT: "Sales - ACS",
  ERPNEXT_CASH_ACCOUNT: "Cash - ACS",
};

describe("resolveErpNextRestRuntime", () => {
  it("stays unconfigured when ERP variables are blank", () => {
    expect(
      resolveErpNextRestRuntime(
        parseEnvironment({
          ERPNEXT_BASE_URL: "",
          ERPNEXT_SITE_HOST: "",
          ERPNEXT_API_KEY: "",
          ERPNEXT_API_SECRET: "",
        }),
      ),
    ).toBeUndefined();
  });

  it("sends Host lab.localhost to loopback 127.0.0.1 during a read-only query", async () => {
    const seen: { host?: string; authorization?: string } = {};
    const server = createServer((request, response) => {
      seen.host = request.headers.host;
      seen.authorization = request.headers.authorization;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ data: [] }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("test HTTP server did not bind a TCP port");
    }

    try {
      const runtime = resolveErpNextRestRuntime(
        parseEnvironment({
          ...completeErpEnv,
          ERPNEXT_BASE_URL: `http://127.0.0.1:${address.port}`,
        }),
      );
      expect(runtime).toBeDefined();
      await expect(
        runtime?.inventoryWriter.queryMovement({
          scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
          correlationId: "correlation-aci0164",
          sourceEventId: "stock:tenant-a:clinic-a:aci0164-probe",
          idempotencyKey: "aci0164-probe-01",
        }),
      ).resolves.toBeUndefined();
      expect(seen.host).toBe("lab.localhost");
      expect(seen.authorization).toBe("token synthetic-key:synthetic-secret");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it("uses distinct credentials for inventory and billing requests", async () => {
    const seenAuthorization: string[] = [];
    const server = createServer((request, response) => {
      seenAuthorization.push(request.headers.authorization ?? "");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ data: [] }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string") {
      server.close();
      throw new Error("test HTTP server did not bind a TCP port");
    }

    try {
      const runtime = resolveErpNextRestRuntime(
        parseEnvironment({
          ...splitErpEnv,
          ERPNEXT_BASE_URL: `http://127.0.0.1:${address.port}`,
        }),
      );
      expect(runtime).toBeDefined();
      const identity = {
        scope: { tenantId: "tenant-a", clinicId: "clinic-a" },
        correlationId: "correlation-aci0180",
        sourceEventId: "aci0180:credential-separation",
        idempotencyKey: "aci0180-credential-separation",
      };
      await expect(
        runtime?.inventoryWriter.queryMovement(identity),
      ).resolves.toBeUndefined();
      await expect(
        runtime?.billingWriter.queryInvoice(identity),
      ).resolves.toBeUndefined();
      expect(seenAuthorization).toEqual([
        "token synthetic-stock-key:synthetic-stock-secret",
        "token synthetic-billing-key:synthetic-billing-secret",
      ]);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
