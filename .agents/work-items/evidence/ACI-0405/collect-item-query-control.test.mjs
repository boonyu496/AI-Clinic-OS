import test from "node:test";
import assert from "node:assert/strict";
import {
  collectItemQueryControl,
  itemFields,
} from "./collect-item-query-control.mjs";
const input = {
  scope: { tenant: "t", clinic: "c" },
  items: [1, 2, 3].map((n) => ({ item_code: "sample" + n, stock_uom: "box" })),
  subject_user: "inventory",
  company: "co",
  warehouse: "wh",
  correlation_id: "control",
};
const env = {
  CLINIC_ERP_TENANT_ID: "t",
  CLINIC_ERP_CLINIC_ID: "c",
  ERPNEXT_COMPANY: "co",
  ERPNEXT_WAREHOUSE: "wh",
  ERPNEXT_INVENTORY_API_KEY: "hidden-key",
  ERPNEXT_INVENTORY_API_SECRET: "hidden-secret",
  ERPNEXT_SITE_HOST: "lab.localhost",
  ERPNEXT_BASE_URL: "http://127.0.0.1:8104",
};
function fake(change = () => {}) {
  let calls = 0;
  return async (url, options) => {
    calls++;
    assert.equal(options.method, "GET");
    const u = new URL(url),
      p = u.pathname;
    let body;
    if (p.endsWith("get_logged_user")) body = { message: "inventory" };
    else if (p.includes("/api/resource/Item/")) {
      const name = decodeURIComponent(p.split("/").at(-1));
      body = {
        data: {
          doctype: "Item",
          name,
          item_code: name,
          stock_uom: "box",
          disabled: 0,
          custom_ai_clinic_tenant_id: "t",
          custom_ai_clinic_clinic_id: "c",
          item_defaults: [{ company: "co" }],
          secret: "sensitive-field",
        },
      };
    } else if (p.includes("/Company/"))
      body = {
        data: { doctype: "Company", name: "co", secret: "sensitive-field" },
      };
    else if (p.includes("/Warehouse/"))
      body = {
        data: {
          doctype: "Warehouse",
          name: "wh",
          company: "co",
          disabled: 0,
          is_group: 0,
          secret: "sensitive-field",
        },
      };
    else if (p.endsWith("get_list")) {
      assert.equal(u.searchParams.get("doctype"), "Item");
      assert.deepEqual(JSON.parse(u.searchParams.get("fields")), itemFields);
      assert.equal(u.searchParams.get("limit_page_length"), "2");
      const f = JSON.parse(u.searchParams.get("filters"));
      assert.deepEqual(Object.keys(f).sort(), [
        "custom_ai_clinic_clinic_id",
        "custom_ai_clinic_tenant_id",
        "item_code",
      ]);
      body = {
        message: [
          {
            name: f.item_code,
            item_code: f.item_code,
            stock_uom: "box",
            disabled: 0,
            custom_ai_clinic_tenant_id: "t",
            custom_ai_clinic_clinic_id: "c",
            secret: "sensitive-field",
          },
        ],
      };
    } else if (p.endsWith("get_count")) {
      assert.equal(u.searchParams.get("doctype"), "Item");
      body = { message: 1 };
    } else throw Error("unexpected");
    const context = { body, status: 200, u, calls };
    change(context);
    return {
      ok: context.status === 200,
      status: context.status,
      json: async () => context.body,
    };
  };
}
test("18 GET positive controls retain only minimum source fields; no history clearance", async () => {
  const r = await collectItemQueryControl(input, env, fake());
  assert.equal(r.completed, true);
  assert.equal(r.requests.length, 18);
  assert.equal(r.queries.length, 3);
  assert.equal(r.snapshots.length, 2);
  assert.equal(r.global_history_visibility_proven, false);
  assert.equal(r.atomic_snapshot, false);
  const s = JSON.stringify(r);
  for (const v of [
    "hidden-key",
    "hidden-secret",
    "sensitive-field",
    "Authorization",
  ])
    assert.equal(s.includes(v), false);
});
for (const [name, change] of [
  [
    "identity mismatch",
    (x) => {
      if (x.u.pathname.endsWith("get_logged_user")) x.body.message = "other";
    },
  ],
  [
    "tenant mismatch",
    (x) => {
      if (x.body.data?.doctype === "Item")
        x.body.data.custom_ai_clinic_tenant_id = "other";
    },
  ],
  [
    "default company missing",
    (x) => {
      if (x.body.data?.doctype === "Item") x.body.data.item_defaults = [];
    },
  ],
  [
    "warehouse group",
    (x) => {
      if (x.body.data?.doctype === "Warehouse") x.body.data.is_group = 1;
    },
  ],
  [
    "warehouse company drift",
    (x) => {
      if (x.calls > 12 && x.body.data?.doctype === "Warehouse")
        x.body.data.company = "other";
    },
  ],
  [
    "list empty",
    (x) => {
      if (x.u.pathname.endsWith("get_list")) x.body.message = [];
    },
  ],
  [
    "list duplicate",
    (x) => {
      if (x.u.pathname.endsWith("get_list"))
        x.body.message.push(x.body.message[0]);
    },
  ],
  [
    "list wrong unit",
    (x) => {
      if (x.u.pathname.endsWith("get_list"))
        x.body.message[0].stock_uom = "tablet";
    },
  ],
  [
    "list cross clinic",
    (x) => {
      if (x.u.pathname.endsWith("get_list"))
        x.body.message[0].custom_ai_clinic_clinic_id = "other";
    },
  ],
  [
    "count string",
    (x) => {
      if (x.u.pathname.endsWith("get_count")) x.body.message = "1";
    },
  ],
  [
    "count zero",
    (x) => {
      if (x.u.pathname.endsWith("get_count")) x.body.message = 0;
    },
  ],
  [
    "HTTP403",
    (x) => {
      if (x.u.pathname.endsWith("get_list")) x.status = 403;
    },
  ],
  [
    "after item unit drift",
    (x) => {
      if (x.calls > 12 && x.body.data?.doctype === "Item")
        x.body.data.stock_uom = "tablet";
    },
  ],
])
  test(name, async () => {
    const r = await collectItemQueryControl(input, env, fake(change));
    assert.equal(r.completed, false);
    assert.ok(r.error);
  });
test("transport failure does not disclose error", async () => {
  const r = await collectItemQueryControl(input, env, async () => {
    throw Error("hidden-secret");
  });
  assert.equal(r.completed, false);
  assert.equal(JSON.stringify(r).includes("hidden-secret"), false);
});
test("JSON parsing failure is controlled", async () => {
  const r = await collectItemQueryControl(input, env, async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw Error("hidden-secret");
    },
  }));
  assert.equal(r.completed, false);
});
for (const [name, override] of [
  ["public endpoint", { ERPNEXT_BASE_URL: "http://example.com:8104" }],
  [
    "credentials in URL",
    { ERPNEXT_BASE_URL: "http://user:pass@127.0.0.1:8104" },
  ],
  ["wrong configured scope", { CLINIC_ERP_CLINIC_ID: "other" }],
])
  test(name, async () => {
    await assert.rejects(() =>
      collectItemQueryControl(input, { ...env, ...override }, fake()),
    );
  });
