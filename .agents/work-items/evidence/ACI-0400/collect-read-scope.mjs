// Operator-only native metadata observation; never an access grant or migration permit.
export const targetDocTypes = [
  "Item",
  "Stock Ledger Entry",
  "Bin",
  "Stock Reservation Entry",
  "Sales Order",
  "Purchase Order",
  "Material Request",
  "Company",
  "Warehouse",
  "Server Script",
];
const isObject = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);
export function applicableReadRows(metadata, roles) {
  if (
    metadata.error ||
    !Array.isArray(metadata.permissions) ||
    !Array.isArray(roles)
  )
    return { state: "UNVERIFIED", rows: [], complete_read_scope: false };
  const rows = metadata.permissions.filter(
    (x) =>
      roles.includes(x.role) &&
      x.permlevel === 0 &&
      (x.read === 1 || x.select === 1),
  );
  return {
    state: rows.some((x) => x.if_owner === 0)
      ? "NON_OWNER_READ_ROW_OBSERVED"
      : rows.length
        ? "OWNER_OR_UNKNOWN_READ_ROWS_ONLY"
        : "NO_EXPLICIT_CHILD_ROLE_READ_ROW",
    rows,
    complete_read_scope: false,
  };
}
export async function collectReadScope(input, env, fetchImpl = fetch) {
  if (
    !input?.scope?.tenant ||
    !input.scope.clinic ||
    input.scope.tenant !== env.CLINIC_ERP_TENANT_ID ||
    input.scope.clinic !== env.CLINIC_ERP_CLINIC_ID ||
    !Array.isArray(input.items) ||
    input.items.length !== 3 ||
    new Set(input.items.map((x) => x.item_code)).size !== 3 ||
    input.items.some((x) => !x.item_code || !x.stock_uom) ||
    !input.correlation_id ||
    !env.ERPNEXT_INVENTORY_API_KEY ||
    !env.ERPNEXT_INVENTORY_API_SECRET
  )
    throw Error("INPUT_OR_SCOPE_INVALID");
  const requests = [];
  const headers = {
    Authorization: `token ${env.ERPNEXT_INVENTORY_API_KEY}:${env.ERPNEXT_INVENTORY_API_SECRET}`,
    Host: env.ERPNEXT_SITE_HOST,
    "X-Correlation-Id": input.correlation_id,
  };
  async function read(path, params, operation) {
    const request = { operation, method: "GET", status: 0 };
    requests.push(request);
    const url = new URL(path, env.ERPNEXT_BASE_URL);
    for (const [key, v] of Object.entries(params))
      url.searchParams.set(
        key,
        typeof v === "object" ? JSON.stringify(v) : String(v),
      );
    try {
      const r = await fetchImpl(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(10000),
      });
      request.status = r.status;
      if (!r.ok) return { status: r.status, error: "NATIVE_READ_REFUSED" };
      return { status: r.status, body: await r.json() };
    } catch {
      return { status: 0, error: "NATIVE_TRANSPORT_OR_PARSE_FAILURE" };
    }
  }
  // All document reads require scope to be rechecked before related metadata observations.
  const items = [];
  for (const target of input.items) {
    const r = await read(
      "/api/resource/Item/" + encodeURIComponent(target.item_code),
      {},
      "SCOPED_ITEM",
    );
    const x = r.body?.data;
    if (
      r.error ||
      !x ||
      x.name !== target.item_code ||
      x.item_code !== target.item_code ||
      x.stock_uom !== target.stock_uom ||
      x.disabled !== 0 ||
      x.custom_ai_clinic_tenant_id !== input.scope.tenant ||
      x.custom_ai_clinic_clinic_id !== input.scope.clinic
    ) {
      items.push({
        item_code: target.item_code,
        status: r.status,
        error: r.error || "ITEM_SCOPE_ID_BASIS_INVALID",
      });
      continue;
    }
    if (
      !Array.isArray(x.item_defaults) ||
      x.item_defaults.some((y) => typeof y.company !== "string" || !y.company)
    ) {
      items.push({
        item_code: target.item_code,
        status: r.status,
        error: "ITEM_DEFAULTS_INVALID",
      });
      continue;
    }
    items.push({
      item_code: target.item_code,
      status: r.status,
      stock_uom: x.stock_uom,
      scope_checked: true,
      item_default_companies: x.item_defaults.map((y) => y.company),
      configured_company_default_present: x.item_defaults.some(
        (y) => y.company === env.ERPNEXT_COMPANY,
      ),
    });
  }
  if (items.some((x) => x.error))
    return {
      operation: "NATIVE_READ_SCOPE_METADATA",
      scope: input.scope,
      items,
      requests,
      error: "TARGET_PREFLIGHT_NOT_COMPLETE",
      complete_read_scope: false,
      stock_mutations_requested: 0,
    };
  const id = await read(
    "/api/method/frappe.auth.get_logged_user",
    {},
    "CURRENT_AUTH_IDENTITY",
  );
  const identity = { status: id.status };
  if (
    id.error ||
    typeof id.body?.message !== "string" ||
    !id.body.message ||
    id.body.message === "Guest"
  )
    identity.error = id.error || "IDENTITY_ENVELOPE_INVALID";
  else identity.user = id.body.message;
  const user = { status: 0, roles: [] };
  if (!identity.error) {
    const r = await read(
      "/api/resource/User/" + encodeURIComponent(identity.user),
      {},
      "SELF_USER_ROLE_ROWS",
    );
    const x = r.body?.data;
    user.status = r.status;
    if (
      r.error ||
      !x ||
      x.name !== identity.user ||
      x.enabled !== 1 ||
      !Array.isArray(x.roles) ||
      x.roles.some((y) => typeof y.role !== "string" || !y.role)
    )
      user.error = r.error || "SELF_USER_ENVELOPE_INVALID";
    else {
      user.name = x.name;
      user.enabled = x.enabled;
      user.roles = [...new Set(x.roles.map((y) => y.role))];
      user.role_rows_semantics =
        "EXPLICIT_USER_CHILD_ROWS;NOT_EFFECTIVE_IMPLICIT_OR_CACHED_ROLES";
      user.user_type = typeof x.user_type === "string" ? x.user_type : null;
      user.role_profile_name =
        typeof x.role_profile_name === "string" ? x.role_profile_name : null;
    }
  } else user.error = "IDENTITY_NOT_VERIFIED";
  const ur = await read(
    "/api/method/frappe.core.doctype.user_permission.user_permission.get_user_permissions",
    {},
    "SELF_NATIVE_USER_PERMISSIONS",
  );
  const user_permissions = { status: ur.status };
  const up = ur.body?.message;
  if (
    ur.error ||
    !isObject(up) ||
    Object.values(up).some(
      (xs) =>
        !Array.isArray(xs) ||
        xs.some((x) => !isObject(x) || typeof x.doc !== "string" || !x.doc),
    )
  )
    user_permissions.error = ur.error || "USER_PERMISSION_ENVELOPE_INVALID";
  else {
    user_permissions.relevant = Object.fromEntries(
      Object.entries(up)
        .filter(([dt]) => targetDocTypes.includes(dt))
        .map(([dt, xs]) => [
          dt,
          xs.map((x) => ({
            doc: x.doc,
            applicable_for: x.applicable_for ?? null,
            is_default: x.is_default ?? null,
            hide_descendants: x.hide_descendants ?? null,
          })),
        ]),
    );
    user_permissions.other_doctype_groups = Object.keys(up).filter(
      (dt) => !targetDocTypes.includes(dt),
    ).length;
    user_permissions.cache_state = "NATIVE_CACHED_CURRENT_USER_NO_CACHE_CLEAR";
  }
  const vr = await read(
    "/api/method/frappe.utils.change_log.get_versions",
    {},
    "NATIVE_SITE_INSTALLED_APPS_ON_BENCH",
  );
  const versions = { status: vr.status };
  if (
    vr.error ||
    !isObject(vr.body?.message) ||
    !Object.keys(vr.body.message).length ||
    Object.entries(vr.body.message).some(
      ([app, x]) =>
        !/^\w+$/.test(app) || !isObject(x) || typeof x.version !== "string",
    )
  )
    versions.error = vr.error || "APPS_ENVELOPE_INVALID";
  else {
    versions.apps = Object.fromEntries(
      Object.entries(vr.body.message).map(([app, x]) => [
        app,
        { version: x.version },
      ]),
    );
    versions.scope =
      "SITE_INSTALLED_APPS_FILTERED_TO_AVAILABLE_BENCH;NOT_IMAGE_PROVENANCE";
  }
  const metadata = [];
  for (const doctype of targetDocTypes) {
    const r = await read(
      "/api/method/frappe.desk.form.load.getdoctype",
      { doctype },
      "EFFECTIVE_META_" + doctype,
    );
    const docs = r.body?.docs;
    const matches = Array.isArray(docs)
      ? docs.filter((x) => x.doctype === "DocType" && x.name === doctype)
      : [];
    const x = matches[0];
    const record = { doctype, status: r.status };
    if (
      r.error ||
      matches.length !== 1 ||
      !Array.isArray(x.permissions) ||
      x.permissions.some(
        (p) =>
          !isObject(p) ||
          typeof p.role !== "string" ||
          !Number.isInteger(p.permlevel) ||
          p.permlevel < 0,
      )
    )
      record.error = r.error || "META_ENVELOPE_INVALID";
    else {
      record.permissions = x.permissions.map((p) => ({
        role: p.role,
        permlevel: p.permlevel,
        read: p.read ?? null,
        select: p.select ?? null,
        if_owner: p.if_owner ?? null,
      }));
      record.metadata_cache =
        "NATIVE_FORM_META_CUSTOM_DOCPERM_APPLIED_BUT_FRESHNESS_NOT_VERIFIED";
    }
    record.applicable = applicableReadRows(
      record,
      user.error ? undefined : user.roles,
    );
    metadata.push(record);
  }
  const mapping = {
    company_configured: !!env.ERPNEXT_COMPANY,
    warehouse_configured: !!env.ERPNEXT_WAREHOUSE,
    company_scope:
      "CONFIGURED_IN_EXISTING_INTEGRATION_NOT_PARENT_DOCUMENT_PROOF",
  };
  if (env.ERPNEXT_COMPANY) {
    const r = await read(
      "/api/resource/Company/" + encodeURIComponent(env.ERPNEXT_COMPANY),
      {},
      "CONFIGURED_COMPANY",
    );
    mapping.company_status = r.status;
    if (r.error || r.body?.data?.name !== env.ERPNEXT_COMPANY)
      mapping.company_error = r.error || "COMPANY_ID_INVALID";
    else mapping.company = env.ERPNEXT_COMPANY;
  }
  if (env.ERPNEXT_WAREHOUSE) {
    const r = await read(
      "/api/resource/Warehouse/" + encodeURIComponent(env.ERPNEXT_WAREHOUSE),
      {},
      "CONFIGURED_WAREHOUSE",
    );
    const x = r.body?.data;
    mapping.warehouse_status = r.status;
    if (
      r.error ||
      !x ||
      x.name !== env.ERPNEXT_WAREHOUSE ||
      x.company !== env.ERPNEXT_COMPANY ||
      x.disabled !== 0 ||
      x.is_group !== 0
    )
      mapping.warehouse_error = r.error || "WAREHOUSE_COMPANY_OR_STATE_INVALID";
    else {
      mapping.warehouse = x.name;
      mapping.warehouse_company = x.company;
    }
  }
  const filters = [
    ["script_type", "=", "Permission Query"],
    ["disabled", "=", 0],
    ["reference_doctype", "in", targetDocTypes],
  ];
  const sc = await read(
    "/api/method/frappe.client.get_count",
    { doctype: "Server Script", filters },
    "VISIBLE_ACTIVE_PERMISSION_SCRIPT_COUNT",
  );
  const sl = await read(
    "/api/resource/Server Script",
    {
      filters,
      fields: ["name", "reference_doctype", "script_type", "disabled"],
      limit_page_length: 100,
      order_by: "name asc",
    },
    "VISIBLE_ACTIVE_PERMISSION_SCRIPT_LIST",
  );
  const scripts = {
    count_status: sc.status,
    list_status: sl.status,
    count: sc.body?.message,
    rows: [],
    complete: false,
  };
  if (
    sc.error ||
    sl.error ||
    !Number.isInteger(scripts.count) ||
    scripts.count < 0 ||
    !Array.isArray(sl.body?.data) ||
    sl.body.data.length >= 100 ||
    sl.body.data.some(
      (x) =>
        typeof x.name !== "string" ||
        !targetDocTypes.includes(x.reference_doctype) ||
        x.script_type !== "Permission Query" ||
        x.disabled !== 0,
    ) ||
    new Set(sl.body.data.map((x) => x.name)).size !== sl.body.data.length ||
    sl.body.data.length !== scripts.count
  )
    scripts.error = sc.error || sl.error || "SCRIPT_COUNT_LIST_NOT_COMPLETE";
  else {
    scripts.rows = sl.body.data.map((x) => ({
      name: x.name,
      reference_doctype: x.reference_doctype,
      disabled: x.disabled,
    }));
    scripts.state =
      "VISIBLE_PERMISSION_SCRIPTS_ONLY;NOT_EFFECTIVE_DYNAMIC_CACHE_CLEARANCE";
  }
  return {
    operation: "NATIVE_READ_SCOPE_METADATA",
    scope: input.scope,
    correlation_id: input.correlation_id,
    recorded_at: new Date().toISOString(),
    items,
    identity,
    user,
    user_permissions,
    versions,
    metadata,
    mapping,
    scripts,
    requests,
    complete_read_scope: false,
    parent_document_scope_verified: false,
    atomic_snapshot: false,
    stock_mutations_requested: 0,
    full_docs_credentials_errors_patient_data_persisted: false,
  };
}
