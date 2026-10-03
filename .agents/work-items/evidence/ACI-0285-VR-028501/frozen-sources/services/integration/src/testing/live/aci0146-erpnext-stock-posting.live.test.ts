import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ErpNextRestInventoryWriter,
  erpNextMovementOperationHash,
} from "../../adapters/erpnext/erpnext-rest-inventory-writer.js";
import type {
  ErpStockMovementInput,
  ErpStockMovementQueryInput,
} from "../../ports/erpnext-inventory-writer.js";

function loadErpnextLabEnv(): void {
  const file = resolve(process.cwd(), "../../.env.erpnext-lab");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    process.env[line.slice(0, separator)] = line.slice(separator + 1);
  }
}

loadErpnextLabEnv();

function liveEnabled(): boolean {
  return process.env.ACI0146_LIVE_ERPNEXT === "true";
}

function createLoopbackFetch(): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : String(input),
    );
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const body = typeof init?.body === "string" ? init.body : undefined;
    return await new Promise<Response>((resolveResponse, reject) => {
      const request = httpRequest(
        {
          host: "127.0.0.1",
          port: url.port || 80,
          path: `${url.pathname}${url.search}`,
          method: init?.method ?? "GET",
          headers,
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("end", () => {
            const responseHeaders = new Headers();
            for (const [key, value] of Object.entries(response.headers)) {
              if (typeof value === "string") responseHeaders.set(key, value);
              else if (Array.isArray(value)) {
                responseHeaders.set(key, value.join(", "));
              }
            }
            resolveResponse(
              new Response(Buffer.concat(chunks), {
                status: response.statusCode ?? 0,
                headers: responseHeaders,
              }),
            );
          });
        },
      );
      request.on("error", reject);
      init?.signal?.addEventListener("abort", () => request.destroy());
      if (body) request.write(body);
      request.end();
    });
  }) as typeof fetch;
}

function requireLab() {
  const adminPassword = process.env.ERPNEXT_LAB_ADMIN_PASSWORD;
  if (!adminPassword) {
    throw new Error(
      "ACI-0146 live test requires ERPNEXT_LAB_ADMIN_PASSWORD from untracked .env.erpnext-lab.",
    );
  }
  const port = process.env.ERPNEXT_LAB_HTTP_PORT ?? "8104";
  const siteHost = process.env.ERPNEXT_LAB_SITE ?? "lab.localhost";
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    siteHost,
    company: process.env.ERPNEXT_LAB_COMPANY ?? "AI Clinic Synthetic",
    warehouse: process.env.ERPNEXT_LAB_WAREHOUSE ?? "Stores - ACS",
    apiKey: "aci0146lab",
    apiSecret: createHash("sha256")
      .update(`aci0146-api:${adminPassword}`)
      .digest("hex"),
    fetchImpl: createLoopbackFetch(),
  };
}

async function erpGet(
  lab: ReturnType<typeof requireLab>,
  path: string,
): Promise<unknown> {
  const response = await lab.fetchImpl(new URL(path, lab.baseUrl), {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `token ${lab.apiKey}:${lab.apiSecret}`,
      Host: lab.siteHost,
    },
  });
  if (!response.ok) {
    throw new Error(
      `ACI-0146 synthetic ERP read failed with HTTP ${response.status}`,
    );
  }
  return (await response.json()) as unknown;
}

async function batchQuantity(
  lab: ReturnType<typeof requireLab>,
): Promise<number> {
  const params = new URLSearchParams({
    fields: JSON.stringify(["actual_qty"]),
    filters: JSON.stringify([
      ["Bin", "item_code", "=", "ACI0146-SYNTH-DRUG"],
      ["Bin", "warehouse", "=", lab.warehouse],
    ]),
    limit_page_length: "2",
  });
  const body = (await erpGet(lab, `/api/resource/Bin?${params}`)) as {
    data?: Array<{ actual_qty?: unknown }>;
  };
  const quantity = body.data?.[0]?.actual_qty;
  if (typeof quantity !== "number" || !Number.isFinite(quantity)) {
    throw new Error("ACI-0146 synthetic ERP returned an invalid Bin quantity.");
  }
  return quantity;
}

function movement(
  operation: "DEDUCT" | "RETURN",
  key: string,
  quantity: string,
  lab: ReturnType<typeof requireLab>,
): ErpStockMovementInput {
  return {
    scope: { tenantId: "tenant-lab", clinicId: "clinic-lab" },
    correlationId: randomUUID(),
    sourceEventId: `stock:tenant-lab:clinic-lab:${key}`,
    idempotencyKey: key,
    operation,
    lines: [
      {
        erpItemCode: "ACI0146-SYNTH-DRUG",
        batchId: "ACI0146-SYNTH-BATCH",
        warehouseCode: lab.warehouse,
        expiryDate: "2027-12-31",
        baseQuantity: quantity,
        baseStockUnit: "Nos",
      },
    ],
  };
}

async function movementDocumentCount(
  lab: ReturnType<typeof requireLab>,
  identity: ErpStockMovementQueryInput,
): Promise<number> {
  const params = new URLSearchParams({
    fields: JSON.stringify(["name"]),
    filters: JSON.stringify([
      [
        "Stock Entry",
        "custom_ai_clinic_operation_hash",
        "=",
        erpNextMovementOperationHash(identity),
      ],
    ]),
    limit_page_length: "2",
  });
  const body = (await erpGet(lab, `/api/resource/Stock%20Entry?${params}`)) as {
    data?: unknown[];
  };
  return body.data?.length ?? 0;
}

describe.skipIf(!liveEnabled())(
  "ACI-0146 ERPNext synthetic stock posting",
  () => {
    it("deducts, replays, reconciles, returns, and rejects negative stock", async () => {
      const lab = requireLab();
      const writer = new ErpNextRestInventoryWriter(lab);
      expect(await batchQuantity(lab)).toBe(30);

      const deduct = movement("DEDUCT", `deduct-${randomUUID()}`, "3", lab);
      const deducted = await writer.postMovement(deduct);
      expect(deducted).toMatchObject({ outcome: "POSTED" });
      expect(await batchQuantity(lab)).toBe(27);

      await expect(writer.postMovement(deduct)).resolves.toEqual(deducted);
      expect(await movementDocumentCount(lab, deduct)).toBe(1);
      expect(await batchQuantity(lab)).toBe(27);
      await expect(
        writer.queryMovement({
          scope: deduct.scope,
          correlationId: randomUUID(),
          sourceEventId: deduct.sourceEventId,
          idempotencyKey: deduct.idempotencyKey,
        }),
      ).resolves.toEqual(deducted);

      const returnedInput = movement(
        "RETURN",
        `return-${randomUUID()}`,
        "3",
        lab,
      );
      const returned = await writer.postMovement(returnedInput);
      expect(returned).toMatchObject({ outcome: "POSTED" });
      expect(await batchQuantity(lab)).toBe(30);

      await expect(
        writer.postMovement({
          ...returnedInput,
          lines: [{ ...returnedInput.lines[0]!, baseQuantity: "2" }],
        }),
      ).resolves.toEqual({
        outcome: "REJECTED",
        rejectionCode: "IDEMPOTENCY_CONFLICT",
      });
      expect(await batchQuantity(lab)).toBe(30);

      const rejected = await writer.postMovement(
        movement("DEDUCT", `negative-${randomUUID()}`, "31", lab),
      );
      expect(rejected).toEqual({
        outcome: "REJECTED",
        rejectionCode: "NEGATIVE_STOCK_FORBIDDEN",
      });
      expect(await batchQuantity(lab)).toBe(30);
    }, 30_000);
  },
);
