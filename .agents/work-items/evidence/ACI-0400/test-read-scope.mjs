import test from "node:test";
import assert from "node:assert/strict";
import {
  collectReadScope,
  applicableReadRows,
  targetDocTypes,
} from "./collect-read-scope.mjs";
const env = {
  CLINIC_ERP_TENANT_ID: "test-tenant",
  CLINIC_ERP_CLINIC_ID: "test-clinic",
  ERPNEXT_INVENTORY_API_KEY: "fake",
  ERPNEXT_INVENTORY_API_SECRET: "fake",
  ERPNEXT_BASE_URL: "https://example.invalid",
  ERPNEXT_SITE_HOST: "example.invalid",
  ERPNEXT_COMPANY: "synthetic-company",
  ERPNEXT_WAREHOUSE: "synthetic-warehouse",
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
    assert.ok(!url.searchParams.has("user"));
    assert.ok(!url.searchParams.has("run_method"));
    const altered = change(url);
    if (altered !== undefined) return altered;
    if (url.pathname.startsWith("/api/resource/Item/")) {
      const name = decodeURIComponent(url.pathname.split("/").at(-1));
      return response({
        data: {
          name,
          item_code: name,
          stock_uom: "unit",
          disabled: 0,
          custom_ai_clinic_tenant_id: "test-tenant",
          custom_ai_clinic_clinic_id: "test-clinic",
          item_defaults: [{ company: "synthetic-company" }],
          clinical_note: "SECRET_PATIENT_DATA",
        },
      });
    }
    if (url.pathname.includes("get_logged_user"))
      return response({ message: "synthetic-user" });
    if (url.pathname.includes("/User/"))
      return response({
        data: {
          name: "synthetic-user",
          enabled: 1,
          roles: [{ role: "Test Inventory Reader" }],
          api_key: "SECRET_CREDENTIAL",
          api_secret: "SECRET_CREDENTIAL",
          user_type: "System User",
        },
      });
    if (url.pathname.includes("get_user_permissions"))
      return response({
        message: {
          Company: [
            {
              doc: "synthetic-company",
              applicable_for: null,
              is_default: 1,
              hide_descendants: 0,
            },
          ],
          Patient: [{ doc: "SECRET_PATIENT_DATA" }],
        },
      });
    if (url.pathname.includes("get_versions"))
      return response({
        message: {
          frappe: { version: "test", description: "SECRET_PATIENT_DATA" },
          erpnext: { version: "test" },
        },
      });
    if (url.pathname.includes("getdoctype")) {
      const name = url.searchParams.get("doctype");
      return response({
        docs: [
          {
            doctype: "DocType",
            name,
            permissions: [
              {
                role: "Test Inventory Reader",
                permlevel: 0,
                read: 1,
                select: 0,
                if_owner: 0,
              },
            ],
            __custom_js: "SECRET_CREDENTIAL",
          },
        ],
      });
    }
    if (url.pathname.includes("/Company/"))
      return response({ data: { name: "synthetic-company" } });
    if (url.pathname.includes("/Warehouse/"))
      return response({
        data: {
          name: "synthetic-warehouse",
          company: "synthetic-company",
          disabled: 0,
          is_group: 0,
        },
      });
    return response(
      url.pathname.includes("/api/method/") ? { message: 0 } : { data: [] },
    );
  };
}
test("21 native GETs: positive company/default observations cannot clear global scope", async () => {
  const r = await collectReadScope(input, env, fixture());
  assert.equal(r.requests.length, 21);
  assert.ok(r.requests.every((x) => x.status === 200));
  assert.equal(r.metadata.length, targetDocTypes.length);
  assert.equal(r.mapping.warehouse_company, "synthetic-company");
  assert.ok(r.items.every((x) => x.configured_company_default_present));
  assert.equal(r.complete_read_scope, false);
  assert.equal(r.parent_document_scope_verified, false);
  assert.equal(r.atomic_snapshot, false);
  assert.equal(r.scripts.complete, false);
  assert.equal(r.stock_mutations_requested, 0);
  assert.ok(!JSON.stringify(r).includes("SECRET_"));
  assert.equal(r.user_permissions.other_doctype_groups, 1);
});
test("self User child rows never replace implicit/cached effective roles", () => {
  const q = applicableReadRows(
    {
      permissions: [
        { role: "All", permlevel: 0, read: 1, select: 0, if_owner: 0 },
      ],
    },
    [],
  );
  assert.equal(q.state, "NO_EXPLICIT_CHILD_ROLE_READ_ROW");
  assert.equal(q.complete_read_scope, false);
});
test("owner-only and missing owner flag remain distinct from unconditional observation", () => {
  for (const if_owner of [1, null])
    assert.equal(
      applicableReadRows(
        { permissions: [{ role: "r", permlevel: 0, read: 1, if_owner }] },
        ["r"],
      ).state,
      "OWNER_OR_UNKNOWN_READ_ROWS_ONLY",
    );
});
test("read flag string and higher field level do not produce applicable rows", () => {
  for (const row of [
    { role: "r", permlevel: 0, read: "1", if_owner: 0 },
    { role: "r", permlevel: 1, read: 1, if_owner: 0 },
  ])
    assert.equal(
      applicableReadRows({ permissions: [row] }, ["r"]).rows.length,
      0,
    );
});
for (const [label, alter] of [
  ["wrong scope", (x) => ({ ...x, scope: { ...x.scope, tenant: "wrong" } })],
  [
    "duplicate target",
    (x) => ({ ...x, items: [x.items[0], x.items[0], x.items[2]] }),
  ],
])
  test(label + " blocks before all calls", async () => {
    let called = false;
    await assert.rejects(
      collectReadScope(alter(input), env, async () => {
        called = true;
      }),
    );
    assert.equal(called, false);
  });
test("Item mismatch stops after three preflight GETs", async () => {
  const r = await collectReadScope(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("/Item/")
        ? response({ data: { name: "wrong" } })
        : undefined,
    ),
  );
  assert.equal(r.requests.length, 3);
  assert.equal(r.error, "TARGET_PREFLIGHT_NOT_COMPLETE");
});
test("identity Guest and wrong self User cannot supply usable roles", async () => {
  const guest = await collectReadScope(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("get_logged_user")
        ? response({ message: "Guest" })
        : undefined,
    ),
  );
  assert.equal(guest.identity.error, "IDENTITY_ENVELOPE_INVALID");
  assert.ok(guest.metadata.every((x) => x.applicable.state === "UNVERIFIED"));
  const wrong = await collectReadScope(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("/User/")
        ? response({ data: { name: "other", enabled: 1, roles: [] } })
        : undefined,
    ),
  );
  assert.equal(wrong.user.error, "SELF_USER_ENVELOPE_INVALID");
});
test("Server Script 403 stays refusal, not zero or no dynamic hooks", async () => {
  const r = await collectReadScope(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("Server%20Script") ||
      (url.searchParams.get("doctype") === "Server Script" &&
        url.pathname.includes("get_count"))
        ? response({}, 403)
        : undefined,
    ),
  );
  assert.equal(r.scripts.error, "NATIVE_READ_REFUSED");
  assert.equal(r.scripts.complete, false);
  assert.ok(
    !Object.hasOwn(r.scripts, "count") || r.scripts.count === undefined,
  );
});
test("malformed user permissions, apps and metadata remain unverified", async () => {
  const r = await collectReadScope(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("get_user_permissions")
        ? response({ message: [] })
        : url.pathname.includes("get_versions")
          ? response({ message: { frappe: { version: 3 } } })
          : url.pathname.includes("getdoctype")
            ? response({
                docs: [
                  {
                    doctype: "DocType",
                    name: url.searchParams.get("doctype"),
                    permissions: [null],
                  },
                ],
              })
            : undefined,
    ),
  );
  assert.equal(r.user_permissions.error, "USER_PERMISSION_ENVELOPE_INVALID");
  assert.equal(r.versions.error, "APPS_ENVELOPE_INVALID");
  assert.ok(r.metadata.every((x) => x.error));
});
test("warehouse company mismatch and absent Item default never establish company scope", async () => {
  const r = await collectReadScope(
    input,
    env,
    fixture((url) =>
      url.pathname.includes("/Warehouse/")
        ? response({
            data: {
              name: "synthetic-warehouse",
              company: "different",
              disabled: 0,
              is_group: 0,
            },
          })
        : undefined,
    ),
  );
  assert.equal(r.mapping.warehouse_error, "WAREHOUSE_COMPANY_OR_STATE_INVALID");
  assert.equal(r.complete_read_scope, false);
  const absent = await collectReadScope(
    input,
    env,
    fixture((url) => {
      if (!url.pathname.includes("/Item/")) return undefined;
      const name = decodeURIComponent(url.pathname.split("/").at(-1));
      return response({
        data: {
          name,
          item_code: name,
          stock_uom: "unit",
          disabled: 0,
          custom_ai_clinic_tenant_id: "test-tenant",
          custom_ai_clinic_clinic_id: "test-clinic",
          item_defaults: [],
        },
      });
    }),
  );
  assert.ok(absent.items.every((x) => !x.configured_company_default_present));
  assert.equal(absent.complete_read_scope, false);
});
test("script string count, 100-row cap, duplicate rows and count race cannot clear", async () => {
  for (const mode of ["string", "cap", "duplicate", "race"]) {
    const row = {
      name: "script",
      reference_doctype: "Item",
      script_type: "Permission Query",
      disabled: 0,
    };
    const r = await collectReadScope(
      input,
      env,
      fixture((url) =>
        url.pathname.includes("get_count")
          ? response({
              message: mode === "string" ? "0" : mode === "cap" ? 100 : 1,
            })
          : url.pathname.includes("Server%20Script")
            ? response({
                data:
                  mode === "cap"
                    ? Array.from({ length: 100 }, (_, i) => ({
                        ...row,
                        name: "s" + i,
                      }))
                    : mode === "duplicate"
                      ? [row, row]
                      : [],
              })
            : undefined,
      ),
    );
    assert.equal(r.scripts.error, "SCRIPT_COUNT_LIST_NOT_COMPLETE");
    assert.equal(r.scripts.complete, false);
  }
});
test("transport failure is counted and raw exception never persisted", async () => {
  const r = await collectReadScope(input, env, async () => {
    throw Error("SECRET_CREDENTIAL");
  });
  assert.equal(r.requests.length, 3);
  assert.ok(r.requests.every((x) => x.status === 0));
  assert.ok(!JSON.stringify(r).includes("SECRET_"));
});
