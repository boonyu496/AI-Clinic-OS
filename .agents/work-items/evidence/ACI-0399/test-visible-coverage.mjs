import test from "node:test";
import assert from "node:assert/strict";
import {
  collectCoverage,
  classifyVisible,
} from "./collect-visible-coverage.mjs";
const env = {
  CLINIC_ERP_TENANT_ID: "test-tenant",
  CLINIC_ERP_CLINIC_ID: "test-clinic",
  ERPNEXT_INVENTORY_API_KEY: "fake",
  ERPNEXT_INVENTORY_API_SECRET: "fake",
  ERPNEXT_BASE_URL: "https://example.invalid",
  ERPNEXT_SITE_HOST: "example.invalid",
};
const input = {
  scope: { tenant: "test-tenant", clinic: "test-clinic" },
  items: ["synthetic-a", "synthetic-b", "synthetic-c"].map((item_code) => ({
    item_code,
    stock_uom: "unit",
  })),
  correlation_id: "test",
};
const response = (body, status = 200) => ({
  ok: status === 200,
  status,
  json: async () => body,
});
function fixture(change = () => undefined) {
  return async (url, options) => {
    assert.equal(options.method, "GET");
    assert.ok(!url.searchParams.has("ignore_permissions"));
    const custom = change(url, options);
    if (custom !== undefined) return custom;
    if (url.pathname.startsWith("/api/resource/Item/")) {
      const name = decodeURIComponent(url.pathname.split("/").at(-1));
      return response({
        data: {
          doctype: "Item",
          name,
          item_code: name,
          stock_uom: "unit",
          disabled: 0,
          custom_ai_clinic_tenant_id: "test-tenant",
          custom_ai_clinic_clinic_id: "test-clinic",
          patient_note: "DO_NOT_PERSIST",
        },
      });
    }
    assert.ok(!url.searchParams.has("from_date"));
    assert.ok(!url.searchParams.has("to_date"));
    return response(
      url.pathname.includes("/api/method/") ? { message: 0 } : { data: [] },
    );
  };
}
const observation = (r, key) =>
  r.targets[0].observations.find((x) => x.key === key);
test("actual shape: 45 GET, seven dimensions, empty count agrees but never global clearance", async () => {
  const r = await collectCoverage(input, env, fixture());
  assert.equal(r.requests.length, 45);
  assert.equal(r.targets.length, 3);
  for (const t of r.targets) {
    assert.equal(t.observations.length, 7);
    for (const q of t.observations) {
      assert.equal(q.classification.state, "VISIBLE_EMPTY_NOT_GLOBAL_ABSENCE");
      assert.equal(
        q.classification.complete_history_or_reservations_cleared,
        false,
      );
    }
  }
  assert.equal(r.atomic_snapshot, false);
  assert.ok(!JSON.stringify(r).includes("DO_NOT_PERSIST"));
  const all = observation(r, "sle_all"),
    cancelled = observation(r, "sle_cancelled");
  assert.equal(all.filters.length, 1);
  assert.equal(cancelled.filters[1][1], "is_cancelled");
  assert.equal(cancelled.filters[1][3], 1);
  assert.equal(
    observation(r, "sales_order").scope_basis,
    "RELATED_BY_EXACT_SCOPED_ITEM_NOT_PARENT_TENANT_PROOF",
  );
});
for (const [label, alter] of [
  ["wrong scope", (x) => ({ ...x, scope: { ...x.scope, tenant: "wrong" } })],
  [
    "duplicate target",
    (x) => ({ ...x, items: [x.items[0], x.items[0], x.items[2]] }),
  ],
  [
    "missing unit",
    (x) => ({ ...x, items: x.items.map((y) => ({ ...y, stock_uom: "" })) }),
  ],
])
  test(label + " prevents all calls", async () => {
    let called = false;
    await assert.rejects(
      collectCoverage(alter(input), env, async () => {
        called = true;
      }),
    );
    assert.equal(called, false);
  });
test("fresh Item scope mismatch stops related reads", async () => {
  const r = await collectCoverage(
    input,
    env,
    fixture((url) =>
      url.pathname.startsWith("/api/resource/Item/")
        ? response({ data: { name: "wrong" } })
        : undefined,
    ),
  );
  assert.equal(r.requests.length, 3);
  assert.ok(r.targets.every((t) => t.error && t.observations.length === 0));
});
for (const [label, count, err] of [
  ["403", response({}, 403), "HTTP_REFUSAL"],
  ["string count", response({ message: "0" }), "COUNT_ENVELOPE_INVALID"],
  ["negative count", response({ message: -1 }), "COUNT_ENVELOPE_INVALID"],
])
  test(label + " cannot clear coverage", async () => {
    const r = await collectCoverage(
      input,
      env,
      fixture((url) =>
        url.pathname.includes("/api/method/") ? count : undefined,
      ),
    );
    assert.equal(observation(r, "sle_all").classification.reason, err);
    assert.equal(r.complete_history_or_reservations_cleared, false);
  });
test("count/list race is unverified", async () => {
  const r = await collectCoverage(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("/api/method/")
        ? response({ message: 1 })
        : undefined,
    ),
  );
  assert.equal(
    observation(r, "sle_all").classification.reason,
    "COUNT_LIST_MISMATCH",
  );
});
test("malformed list and parsing failure never empty", async () => {
  const r = await collectCoverage(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("Stock%20Ledger")
        ? response({ data: {} })
        : undefined,
    ),
  );
  assert.equal(
    observation(r, "sle_all").classification.reason,
    "LIST_ENVELOPE_INVALID",
  );
  const bad = await collectCoverage(input, env, async () => {
    throw Error("secret raw exception");
  });
  assert.ok(!JSON.stringify(bad).includes("secret"));
  assert.ok(bad.targets.every((t) => t.error));
});
for (const [label, rows] of [
  [
    "cross item",
    [{ name: "x", item_code: "other", stock_uom: "unit", is_cancelled: 1 }],
  ],
  [
    "basis drift",
    [
      {
        name: "x",
        item_code: "synthetic-a",
        stock_uom: "changed",
        is_cancelled: 1,
      },
    ],
  ],
  [
    "duplicate row",
    [
      {
        name: "x",
        item_code: "synthetic-a",
        stock_uom: "unit",
        is_cancelled: 1,
      },
      {
        name: "x",
        item_code: "synthetic-a",
        stock_uom: "unit",
        is_cancelled: 1,
      },
    ],
  ],
  [
    "boolean cancellation",
    [
      {
        name: "x",
        item_code: "synthetic-a",
        stock_uom: "unit",
        is_cancelled: true,
      },
    ],
  ],
])
  test(label + " is rejected", async () => {
    const r = await collectCoverage(
      input,
      env,
      fixture((url) =>
        url.pathname.includes("Stock%20Ledger")
          ? response({ data: rows })
          : undefined,
      ),
    );
    assert.equal(
      observation(r, "sle_all").classification.reason,
      "LIST_ID_BASIS_OR_DUPLICATE_INVALID",
    );
  });
test("cancelled-only response cannot contain uncancelled", async () => {
  const r = await collectCoverage(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("Stock%20Ledger")
        ? response({
            data: [
              {
                name: "x",
                item_code: "synthetic-a",
                stock_uom: "unit",
                is_cancelled: 0,
              },
            ],
          })
        : undefined,
    ),
  );
  assert.equal(
    observation(r, "sle_cancelled").classification.reason,
    "LIST_ID_BASIS_OR_DUPLICATE_INVALID",
  );
});
test("ten full pages stay capped even when count matches", async () => {
  const r = await collectCoverage(
    input,
    env,
    fixture((url) => {
      const filters = JSON.parse(url.searchParams.get("filters") || "[]");
      const code = filters[0]?.[3];
      if (
        url.pathname.includes("/api/method/") &&
        url.searchParams.get("doctype") === "Stock Ledger Entry"
      )
        return response({ message: 1000 });
      if (url.pathname.includes("Stock%20Ledger")) {
        const start = Number(url.searchParams.get("limit_start"));
        return response({
          data: Array.from({ length: 100 }, (_, i) => ({
            name: "row" + (start + i),
            item_code: code,
            stock_uom: "unit",
            is_cancelled: 1,
          })),
        });
      }
    }),
  );
  assert.equal(
    observation(r, "sle_all").classification.reason,
    "PAGE_CAP_NOT_COMPLETE",
  );
  assert.equal(observation(r, "sle_all").rows.length, 1000);
});
test("positive visible rows never authorize migration", () => {
  assert.equal(
    classifyVisible({ visible_count: 1, rows: [{}] }).state,
    "VISIBLE_ROWS_PRESENT",
  );
  assert.equal(
    classifyVisible({ visible_count: 1, rows: [{}] })
      .complete_history_or_reservations_cleared,
    false,
  );
});
