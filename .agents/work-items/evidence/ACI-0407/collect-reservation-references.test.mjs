import test from "node:test";
import assert from "node:assert/strict";
import {
  collectReservationReferences,
  targetDocTypes,
} from "./collect-reservation-references.mjs";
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
    else if (p.endsWith("getdoctype")) {
      assert.equal(u.searchParams.get("with_parent"), "0");
      assert.ok(targetDocTypes.includes(u.searchParams.get("doctype")));
      body = {
        docs: [
          {
            doctype: "DocType",
            name: u.searchParams.get("doctype"),
            fields: [
              { fieldname: "company", fieldtype: "Link", options: "Company" },
              { fieldname: "items", fieldtype: "Table", options: "Detail" },
            ],
            permissions: [{ role: "sensitive-field" }],
            __js: "sensitive-field",
          },
          {
            doctype: "DocType",
            name: "Detail",
            fields: [
              { fieldname: "item_code", fieldtype: "Link", options: "Item" },
              {
                fieldname: "qty",
                fieldtype: "Float",
                options: "sensitive-field",
              },
            ],
          },
        ],
      };
    } else throw Error("unexpected path");
    const context = { body, status: 200, u, calls };
    change(context);
    return {
      ok: context.status === 200,
      status: context.status,
      json: async () => context.body,
    };
  };
}
test("20 fixedGETs:8 minimal schema bundles plus2 scope snapshots;not live usage/permission proof", async () => {
  const r = await collectReservationReferences(input, env, fake());
  assert.equal(r.completed, true);
  assert.equal(r.requests.length, 20);
  assert.equal(r.metadata.length, 8);
  assert.equal(r.snapshots.length, 2);
  assert.equal(r.global_history_visibility_proven, false);
  assert.equal(
    r.metadata_read_does_not_prove_business_permission_or_usage,
    true,
  );
  const s = JSON.stringify(r);
  for (const v of [
    "hidden-key",
    "hidden-secret",
    "sensitive-field",
    "permissions",
    "__js",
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
    "Item scope mismatch",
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
    "warehouse company mismatch",
    (x) => {
      if (x.body.data?.doctype === "Warehouse") x.body.data.company = "other";
    },
  ],
  [
    "after unit drift",
    (x) => {
      if (x.calls > 14 && x.body.data?.doctype === "Item")
        x.body.data.stock_uom = "tablet";
    },
  ],
  [
    "missing docs",
    (x) => {
      if (x.body.docs) delete x.body.docs;
    },
  ],
  [
    "wrong root",
    (x) => {
      if (x.body.docs) x.body.docs[0].name = "Wrong";
    },
  ],
  [
    "duplicate schema",
    (x) => {
      if (x.body.docs) x.body.docs.push(x.body.docs[0]);
    },
  ],
  [
    "fields missing",
    (x) => {
      if (x.body.docs) delete x.body.docs[0].fields;
    },
  ],
  [
    "field type invalid",
    (x) => {
      if (x.body.docs) x.body.docs[0].fields[0].fieldtype = 1;
    },
  ],
  [
    "field name invalid",
    (x) => {
      if (x.body.docs) x.body.docs[0].fields[0].fieldname = "bad field";
    },
  ],
  [
    "Link option invalid",
    (x) => {
      if (x.body.docs) x.body.docs[0].fields[0].options = 0;
    },
  ],
  [
    "missing child",
    (x) => {
      if (x.body.docs) x.body.docs.pop();
    },
  ],
  [
    "duplicate fields",
    (x) => {
      if (x.body.docs) x.body.docs[0].fields.push(x.body.docs[0].fields[0]);
    },
  ],
  [
    "HTTP403 notabsence",
    (x) => {
      if (x.body.docs) x.status = 403;
    },
  ],
])
  test(name, async () => {
    const r = await collectReservationReferences(input, env, fake(change));
    assert.equal(r.completed, false);
    assert.ok(r.error);
  });
test("transport/parse failure doesnot leak secrets", async () => {
  const r = await collectReservationReferences(input, env, async () => {
    throw Error("hidden-secret");
  });
  assert.equal(r.completed, false);
  assert.equal(JSON.stringify(r).includes("hidden-secret"), false);
});
for (const [name, override] of [
  ["public endpoint", { ERPNEXT_BASE_URL: "http://example.com:8104" }],
  ["URL credentials", { ERPNEXT_BASE_URL: "http://u:p@127.0.0.1:8104" }],
  ["configuredscope mismatch", { CLINIC_ERP_CLINIC_ID: "other" }],
])
  test(name, async () =>
    assert.rejects(() =>
      collectReservationReferences(input, { ...env, ...override }, fake()),
    ),
  );

test("same child schema referenced twice by table fields is deduplicated with exact normalized field equality", async () => {
  const r = await collectReservationReferences(
    input,
    env,
    fake((x) => {
      if (x.body.docs) x.body.docs.push(structuredClone(x.body.docs[1]));
    }),
  );
  assert.equal(r.completed, true);
  assert.ok(
    r.metadata.every(
      (x) =>
        x.duplicate_child_schema_entries_identical === 1 &&
        x.schemas.length === 2,
    ),
  );
});
test("conflicting duplicate child schema fails closed", async () => {
  const r = await collectReservationReferences(
    input,
    env,
    fake((x) => {
      if (x.body.docs) {
        const d = structuredClone(x.body.docs[1]);
        d.fields[1].fieldtype = "Int";
        x.body.docs.push(d);
      }
    }),
  );
  assert.equal(r.completed, false);
  assert.equal(r.error, "METADATA_DUPLICATE_CHILD_CONFLICT");
});

test("all repeated minimal child field arrays remain retained for independent comparison", async () => {
  const r = await collectReservationReferences(
    input,
    env,
    fake((x) => {
      if (x.body.docs) x.body.docs.push(structuredClone(x.body.docs[1]));
    }),
  );
  assert.equal(r.completed, true);
  for (const x of r.metadata) {
    assert.equal(x.schema_occurrences.length, 3);
    assert.deepEqual(
      x.schema_occurrences[1].fields,
      x.schema_occurrences[2].fields,
    );
    assert.equal(x.schema_occurrences[2].occurrence_index, 2);
  }
});
test("dynamic link and targeted SRE Select options are retained as exact strings", async () => {
  const r = await collectReservationReferences(
    input,
    env,
    fake((x) => {
      if (x.body.docs)
        x.body.docs[0].fields.push(
          {
            fieldname: "voucher_type",
            fieldtype: "Select",
            options: "\nSales Order\nWork Order",
          },
          {
            fieldname: "voucher_no",
            fieldtype: "Dynamic Link",
            options: "voucher_type",
          },
        );
    }),
  );
  assert.equal(r.completed, true);
  assert.deepEqual(r.metadata[0].schemas[0].fields.slice(-2), [
    {
      fieldname: "voucher_type",
      fieldtype: "Select",
      options: "\nSales Order\nWork Order",
    },
    {
      fieldname: "voucher_no",
      fieldtype: "Dynamic Link",
      options: "voucher_type",
    },
  ]);
});
for (const type of ["Dynamic Link", "Select"])
  test(type + " options malformed fail closed", async () => {
    const r = await collectReservationReferences(
      input,
      env,
      fake((x) => {
        if (x.body.docs)
          x.body.docs[0].fields.push({
            fieldname: "voucher_type",
            fieldtype: type,
            options: 7,
          });
      }),
    );
    assert.equal(r.completed, false);
  });
