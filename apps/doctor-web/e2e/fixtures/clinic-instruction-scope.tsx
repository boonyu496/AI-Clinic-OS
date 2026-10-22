/**
 * ACI0489 — development-only rendered-component harness.
 * Mounts the unchanged production InstructionOriginMappingPanel behind a
 * browser-local synthetic fetch. Never production entry / auth / backend.
 */
import { createRoot } from "react-dom/client";
import { useEffect, useState, type ReactNode } from "react";
import "@ai-clinic/design-tokens/tokens.css";
import "@ai-clinic/ui/styles.css";
import "../../src/styles.css";
import { InstructionOriginMappingPanel } from "../../src/workspace/InstructionOriginMappingPanel";

if (!import.meta.env.DEV) {
  throw new Error("ACI0489 synthetic harness is DEV-only");
}

const RELEASE_ID = "11111111-1111-4111-8111-111111111111";
const INSTRUCTION_A = "22222222-2222-4222-8222-222222222222";
const INSTRUCTION_B = "33333333-3333-4333-8333-333333333333";
const SHA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const STRUCT_SHA =
  "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

type ScenarioId =
  | "ordinary"
  | "metadata-unavailable"
  | "mapping-a503-b409"
  | "scope-a503-switch";

type RequestRecord = {
  seq: number;
  at: string;
  method: string;
  url: string;
  idempotencyKey: string | null;
  body: string | null;
};

type MappingRow = {
  knowledgeReleaseId: string;
  instructionId: string;
  status: "BOUND" | "REVOKED" | null;
  revision: number;
  unbound: boolean;
  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  currentlyEffective: boolean;
};

type ScopeRow = {
  knowledgeReleaseId: string;
  instructionId: string;
  status: "CONFIRMED" | "REVOKED" | null;
  revision: number;
  unbound: boolean;
  catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" | null;
  sourceId: string | null;
  versionId: string | null;
  contentSha256: string | null;
  mappingRevision: number | null;
  instructionStructuredContentSha256: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  indicationIcd10Codes: string[];
  scopePayloadSha256: string | null;
  effectiveForClinic: boolean;
};

const harnessState: {
  scenario: ScenarioId;
  requestLog: RequestRecord[];
  listeners: Array<() => void>;
  mappings: Record<string, MappingRow>;
  scopes: Record<string, ScopeRow>;
} = {
  scenario: "ordinary",
  requestLog: [],
  listeners: [],
  mappings: {},
  scopes: {},
};

function notify() {
  for (const listener of harnessState.listeners) listener();
}

function targetKey(knowledgeReleaseId: string, instructionId: string) {
  return `${knowledgeReleaseId}|${instructionId}`;
}

function releasePayload() {
  return {
    id: RELEASE_ID,
    datasetId: "dataset-1",
    title: "假设知识批次（合成浏览器）",
    sourceKind: "PRODUCT_INSTRUCTION",
    licenseKind: "INTERNAL",
    rowCount: 2,
    status: "PUBLISHED",
    reviewStatus: "APPROVED",
    importedAt: "2026-10-01T00:00:00.000Z",
    reviewedAt: "2026-10-01T01:00:00.000Z",
    publishedClinicScoped: true,
    isPatientRecord: false as const,
    isL4: false as const,
  };
}

function instructionPayload(overrides: Record<string, unknown> = {}) {
  return {
    id: INSTRUCTION_A,
    releaseId: RELEASE_ID,
    drugCode: "DRUG-A",
    genericName: "假设通用名A（单元测试）",
    manufacturer: "假设厂家A",
    strength: "10mg",
    dosageForm: "片剂",
    versionLabel: "aci0488-inst-v1",
    reviewStatus: "APPROVED",
    reviewedBy: "PractitionerRole/doctor-1",
    reviewedAt: "2026-10-01T02:00:00.000Z",
    sourceFileSha256: SHA,
    indications: [
      { text: "成人感染", icd10Code: "J18.9" },
      { text: "社区获得性肺炎", icd10Code: "J15.9" },
    ],
    approvalNumber: "国药准字H00000001",
    ...overrides,
  };
}

function versionPayload() {
  return {
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    approvalNumber: "国药准字H00000001",
    genericName: "假设平台通用名（单元测试）",
    dosageForm: "片剂",
    strength: "10mg",
    manufacturer: "假设平台厂家",
    versionLabel: "aci0488-platform-v1",
    platformGate: {
      currentlyEligible: true,
      ready: true,
      catalogState: "ready",
      abstentionCode: null,
      abstentionMessage: null,
      reason: null,
    },
  };
}

function unboundMapping(instructionId: string): MappingRow {
  return {
    knowledgeReleaseId: RELEASE_ID,
    instructionId,
    status: null,
    revision: 0,
    unbound: true,
    catalogKind: null,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    currentlyEffective: false,
  };
}

function unboundScope(instructionId: string): ScopeRow {
  return {
    knowledgeReleaseId: RELEASE_ID,
    instructionId,
    status: null,
    revision: 0,
    unbound: true,
    catalogKind: null,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    mappingRevision: null,
    instructionStructuredContentSha256: null,
    reviewedBy: null,
    reviewedAt: null,
    indicationIcd10Codes: [],
    scopePayloadSha256: null,
    effectiveForClinic: false,
  };
}

function completeAuthority(instructionId: string) {
  const forA = instructionId === INSTRUCTION_A;
  return {
    knowledgeReleaseId: RELEASE_ID,
    instructionId,
    reviewStatus: "APPROVED" as const,
    reviewedBy: "PractitionerRole/doctor-1",
    reviewedAt: "2026-10-01T02:00:00.000Z",
    instructionStructuredContentSha256: STRUCT_SHA,
    supportedIndicationIcd10Codes: ["J15.9", "J18.9"],
    genericName: forA ? "假设通用名A（单元测试）" : "假设通用名B（单元测试）",
    manufacturer: forA ? "假设厂家A" : "假设厂家B",
    strength: "10mg",
    dosageForm: "片剂",
    versionLabel: forA ? "aci0488-inst-v1" : "aci0488-inst-v2",
    sourceFileSha256: SHA,
    mappingStatus: "BOUND" as const,
    mappingRevision: 1,
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION" as const,
    sourceId: "ref-product-1",
    versionId: "ver-product-1",
    contentSha256: SHA,
    adoptionEffectiveForClinic: true,
  };
}

function incompleteAuthority(instructionId: string) {
  return {
    ...completeAuthority(instructionId),
    mappingStatus: null,
    mappingRevision: null,
    catalogKind: null,
    sourceId: null,
    versionId: null,
    contentSha256: null,
    adoptionEffectiveForClinic: false,
  };
}

function mappingView(row: MappingRow) {
  return {
    mapping: {
      ...row,
      practitionerReference: null,
      actorId: null,
      decidedAt: null,
      platformGate: null,
      clinicalSuggestionsEnabled: false as const,
      ownershipScope: "CLINIC" as const,
      isPatientRecord: false as const,
      notice: "说明书来源映射不是纳入",
    },
    clinicalSuggestionsEnabled: false as const,
    isPatientRecord: false as const,
    notice: "说明书来源映射不是纳入",
  };
}

function scopeView(row: ScopeRow, authorityComplete: boolean) {
  return {
    scope: {
      ...row,
      practitionerReference: null,
      actorId: null,
      decidedAt: null,
      clinicalSuggestionsEnabled: false as const,
      ownershipScope: "CLINIC" as const,
      isPatientRecord: false as const,
      notice: "说明书临床适用范围不是纳入",
    },
    authoritySnapshot: authorityComplete
      ? completeAuthority(row.instructionId)
      : incompleteAuthority(row.instructionId),
    clinicalSuggestionsEnabled: false as const,
    isPatientRecord: false as const,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function ensureRows(instructionId: string) {
  const key = targetKey(RELEASE_ID, instructionId);
  if (!harnessState.mappings[key]) {
    harnessState.mappings[key] = unboundMapping(instructionId);
  }
  if (!harnessState.scopes[key]) {
    harnessState.scopes[key] = unboundScope(instructionId);
  }
  return key;
}

function resetStoresForScenario(scenario: ScenarioId) {
  harnessState.mappings = {};
  harnessState.scopes = {};
  ensureRows(INSTRUCTION_A);
  ensureRows(INSTRUCTION_B);
  if (scenario === "scope-a503-switch") {
    for (const id of [INSTRUCTION_A, INSTRUCTION_B]) {
      const key = ensureRows(id);
      harnessState.mappings[key] = {
        knowledgeReleaseId: RELEASE_ID,
        instructionId: id,
        status: "BOUND",
        revision: 1,
        unbound: false,
        catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
        sourceId: "ref-product-1",
        versionId: "ver-product-1",
        contentSha256: SHA,
        currentlyEffective: true,
      };
    }
  }
}

function pathnameOf(url: string): string {
  try {
    return new URL(url, "http://127.0.0.1:5189").pathname;
  } catch {
    return url;
  }
}

function queryOf(url: string): URLSearchParams {
  try {
    return new URL(url, "http://127.0.0.1:5189").searchParams;
  } catch {
    return new URLSearchParams();
  }
}

function bodyInitToText(body: BodyInit | null | undefined): string | null {
  if (body == null) return null;
  if (typeof body === "string") return body;
  if (
    typeof URLSearchParams !== "undefined" &&
    body instanceof URLSearchParams
  ) {
    return body.toString();
  }
  return String(body);
}

type NormalizedFetch = {
  url: string;
  method: string;
  headers: Headers;
  bodyText: string | null;
};

/** Resolve string | URL | Request with Fetch init override semantics. Never touches network. */
async function normalizeFetchInput(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<NormalizedFetch> {
  let url: string;
  let method = "GET";
  let headers = new Headers();
  let bodyText: string | null = null;

  if (typeof input === "string") {
    url = input;
  } else if (typeof URL !== "undefined" && input instanceof URL) {
    url = input.href;
  } else if (typeof Request !== "undefined" && input instanceof Request) {
    url = input.url;
    method = input.method || "GET";
    headers = new Headers(input.headers);
    if (init?.body === undefined && method !== "GET" && method !== "HEAD") {
      try {
        bodyText = await input.clone().text();
      } catch {
        bodyText = null;
      }
    }
  } else {
    url = String(input);
  }

  if (init?.method) {
    method = init.method;
  }
  if (init?.headers) {
    const overrides = new Headers(init.headers);
    overrides.forEach((value, key) => {
      headers.set(key, value);
    });
  }
  if (init && "body" in init) {
    bodyText = bodyInitToText(init.body);
  }

  return {
    url,
    method: method.toUpperCase(),
    headers,
    bodyText,
  };
}

/** Only explicit local synthetic /api paths; external hosts never qualify. */
function isRecognizedLocalSyntheticApi(url: string): boolean {
  if (url.startsWith("/api/") || url === "/api") {
    return true;
  }
  if (!/^https?:\/\//i.test(url)) {
    try {
      const path = new URL(url, "http://127.0.0.1:5189").pathname;
      return path === "/api" || path.startsWith("/api/");
    } catch {
      return false;
    }
  }
  try {
    const absolute = new URL(url);
    const localHost =
      absolute.hostname === "127.0.0.1" || absolute.hostname === "localhost";
    if (!localHost) return false;
    return (
      absolute.pathname === "/api" || absolute.pathname.startsWith("/api/")
    );
  } catch {
    return false;
  }
}

async function handleSynthetic(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const normalized = await normalizeFetchInput(input, init);
  const { url, method, headers, bodyText } = normalized;
  const idempotencyKey = headers.get("Idempotency-Key");

  harnessState.requestLog.push({
    seq: harnessState.requestLog.length + 1,
    at: new Date().toISOString(),
    method,
    url,
    idempotencyKey,
    body: bodyText,
  });
  notify();

  if (!isRecognizedLocalSyntheticApi(url)) {
    return jsonResponse(599, {
      error: {
        code: "SYNTHETIC_UNKNOWN_ROUTE",
        message: `合成入口拒绝未知/外部请求且未发网: ${method} ${url}`,
      },
    });
  }

  const path = pathnameOf(url);
  const apiPath = path.startsWith("/api") ? path.slice(4) : path;
  const params = queryOf(url);
  const scenario = harnessState.scenario;

  if (scenario === "metadata-unavailable") {
    if (
      apiPath === "/v1/knowledge/releases" ||
      apiPath.includes("/product-instruction-versions")
    ) {
      return jsonResponse(503, {
        error: {
          code: "SYNTHETIC_METADATA_UNAVAILABLE",
          message: "合成：元数据暂不可用（未转发远端）",
        },
      });
    }
  }

  if (apiPath === "/v1/knowledge/releases" && method === "GET") {
    return jsonResponse(200, {
      data: {
        releases: [releasePayload()],
        isPatientRecord: false,
        isL4: false,
      },
    });
  }

  if (
    apiPath.startsWith("/v1/knowledge/releases/") &&
    apiPath.endsWith("/drug-instructions") &&
    method === "GET"
  ) {
    return jsonResponse(200, {
      data: {
        instructions: [
          instructionPayload(),
          instructionPayload({
            id: INSTRUCTION_B,
            genericName: "假设通用名B（单元测试）",
            manufacturer: "假设厂家B",
            versionLabel: "aci0488-inst-v2",
          }),
        ],
        isPatientRecord: false,
        isL4: false,
      },
    });
  }

  if (
    apiPath.includes(
      "/v1/clinic/platform-source-adoptions/product-instruction-versions",
    ) &&
    method === "GET"
  ) {
    return jsonResponse(200, {
      data: {
        versions: [versionPayload()],
        clinicalSuggestionsEnabled: false,
        isPatientRecord: false,
      },
    });
  }

  if (
    apiPath.includes(
      "/v1/clinic/platform-source-adoptions/instruction-origin-mappings",
    )
  ) {
    if (method === "GET") {
      const instructionId = params.get("instructionId") ?? INSTRUCTION_A;
      const key = ensureRows(instructionId);
      return jsonResponse(200, {
        data: mappingView(harnessState.mappings[key]!),
      });
    }
    if (method === "POST") {
      const parsed = JSON.parse(bodyText ?? "{}") as {
        instructionId?: string;
        decision?: string;
        expectedRevision?: number;
        sourceId?: string;
        versionId?: string;
        contentSha256?: string;
      };
      const instructionId = parsed.instructionId ?? INSTRUCTION_A;
      const key = ensureRows(instructionId);

      if (scenario === "mapping-a503-b409") {
        if (instructionId === INSTRUCTION_A) {
          return jsonResponse(503, {
            error: {
              code: "INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN",
              message: "author A mapping unknown",
            },
          });
        }
        if (instructionId === INSTRUCTION_B) {
          return jsonResponse(409, {
            error: {
              code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
              message: "author B mapping conflict",
            },
          });
        }
      }

      const current = harnessState.mappings[key]!;
      if (
        typeof parsed.expectedRevision === "number" &&
        parsed.expectedRevision !== current.revision
      ) {
        return jsonResponse(409, {
          error: {
            code: "INSTRUCTION_ORIGIN_MAPPING_CAS_CONFLICT",
            message: "映射版本冲突",
          },
        });
      }

      if (parsed.decision === "CONFIRM") {
        harnessState.mappings[key] = {
          knowledgeReleaseId: RELEASE_ID,
          instructionId,
          status: "BOUND",
          revision: current.revision + 1,
          unbound: false,
          catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
          sourceId: parsed.sourceId ?? "ref-product-1",
          versionId: parsed.versionId ?? "ver-product-1",
          contentSha256: parsed.contentSha256 ?? SHA,
          currentlyEffective: true,
        };
      } else if (parsed.decision === "REVOKE") {
        harnessState.mappings[key] = {
          ...current,
          status: "REVOKED",
          revision: current.revision + 1,
          unbound: false,
          currentlyEffective: false,
        };
      }

      const next = harnessState.mappings[key]!;
      return jsonResponse(200, {
        data: {
          ok: true,
          replayed: false,
          decisionReceipt: {
            operationId: `synthetic-mapping-${next.revision}`,
            decision: parsed.decision,
            toStatus: next.status,
            toRevision: next.revision,
            knowledgeReleaseId: RELEASE_ID,
            instructionId,
          },
          currentMapping: mappingView(next).mapping,
          clinicalSuggestionsEnabled: false,
          isPatientRecord: false,
          notice: "说明书来源映射不是纳入",
        },
      });
    }
  }

  if (
    apiPath.includes(
      "/v1/clinic/platform-source-adoptions/instruction-clinical-scopes",
    )
  ) {
    if (method === "GET") {
      const instructionId = params.get("instructionId") ?? INSTRUCTION_A;
      const key = ensureRows(instructionId);
      const mapping = harnessState.mappings[key]!;
      const authorityComplete =
        scenario === "scope-a503-switch" ||
        (mapping.status === "BOUND" && mapping.currentlyEffective);
      return jsonResponse(200, {
        data: scopeView(harnessState.scopes[key]!, authorityComplete),
      });
    }
    if (method === "POST") {
      const parsed = JSON.parse(bodyText ?? "{}") as {
        instructionId?: string;
        decision?: string;
        expectedRevision?: number;
        expectedMappingRevision?: number;
        expectedInstructionStructuredContentSha256?: string;
        expectedReviewedBy?: string;
        expectedReviewedAt?: string;
        indicationIcd10Codes?: string[];
      };
      const instructionId = parsed.instructionId ?? INSTRUCTION_A;
      const key = ensureRows(instructionId);

      if (scenario === "scope-a503-switch") {
        if (instructionId === INSTRUCTION_A) {
          return jsonResponse(503, {
            error: {
              code: "CLINICAL_SCOPE_OUTCOME_UNKNOWN",
              message: "适用范围决策提交结果未知，请重试原操作",
            },
          });
        }
        return jsonResponse(409, {
          error: {
            code: "CLINICAL_SCOPE_CAS_CONFLICT",
            message: "适用范围版本冲突（合成 B）",
          },
        });
      }

      const current = harnessState.scopes[key]!;
      if (
        typeof parsed.expectedRevision === "number" &&
        parsed.expectedRevision !== current.revision
      ) {
        return jsonResponse(409, {
          error: {
            code: "CLINICAL_SCOPE_CAS_CONFLICT",
            message: "适用范围版本冲突",
          },
        });
      }

      if (parsed.decision === "CONFIRM") {
        harnessState.scopes[key] = {
          knowledgeReleaseId: RELEASE_ID,
          instructionId,
          status: "CONFIRMED",
          revision: current.revision + 1,
          unbound: false,
          catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
          sourceId: "ref-product-1",
          versionId: "ver-product-1",
          contentSha256: SHA,
          mappingRevision: parsed.expectedMappingRevision ?? 1,
          instructionStructuredContentSha256:
            parsed.expectedInstructionStructuredContentSha256 ?? STRUCT_SHA,
          reviewedBy: parsed.expectedReviewedBy ?? "PractitionerRole/doctor-1",
          reviewedAt: parsed.expectedReviewedAt ?? "2026-10-01T02:00:00.000Z",
          indicationIcd10Codes: [...(parsed.indicationIcd10Codes ?? [])],
          scopePayloadSha256: "synthetic-scope-payload",
          effectiveForClinic: true,
        };
      } else if (parsed.decision === "REVOKE") {
        harnessState.scopes[key] = {
          ...current,
          status: "REVOKED",
          revision: current.revision + 1,
          unbound: false,
          effectiveForClinic: false,
        };
      }

      const next = harnessState.scopes[key]!;
      return jsonResponse(200, {
        data: {
          ok: true,
          replayed: false,
          decisionReceipt: {
            operationId: `synthetic-scope-${next.revision}`,
            decision: parsed.decision,
            toStatus: next.status,
            toRevision: next.revision,
            knowledgeReleaseId: RELEASE_ID,
            instructionId,
          },
          currentScope: scopeView(next, true).scope,
          clinicalSuggestionsEnabled: false,
          isPatientRecord: false,
          notice: "说明书临床适用范围不是纳入",
        },
      });
    }
  }

  return jsonResponse(599, {
    error: {
      code: "SYNTHETIC_UNKNOWN_ROUTE",
      message: `合成入口拒绝未知/外部请求且未发网: ${method} ${url}`,
    },
  });
}

function installSyntheticFetch() {
  // Terminal local mock: every window.fetch ends here. No original transport.
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    handleSynthetic(input, init)) as typeof window.fetch;
}

installSyntheticFetch();
resetStoresForScenario("ordinary");

const SCENARIOS: Array<{ id: ScenarioId; label: string; hint: string }> = [
  {
    id: "ordinary",
    label: "普通加载/确认/撤回",
    hint: "元数据可用；映射确认成功后权威快照完整，可确认适用范围。",
  },
  {
    id: "metadata-unavailable",
    label: "元数据不可用",
    hint: "releases/versions 返回 503；应显示阻断与手工替代，不自动确认。",
  },
  {
    id: "mapping-a503-b409",
    label: "映射 A503→B409→A 同键",
    hint: "A POST 503 unknown；B POST 409；回到 A 应保留原 Idempotency-Key/body。",
  },
  {
    id: "scope-a503-switch",
    label: "适用范围 A503→B→A 同键",
    hint: "预置 A/B BOUND+完整权威；A scope POST 503；切换 B 再回 A 同键体重试。",
  },
];

function HarnessShell({ children }: { children: ReactNode }) {
  const [scenario, setScenario] = useState<ScenarioId>("ordinary");
  const [panelKey, setPanelKey] = useState(0);
  const [logVersion, setLogVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setLogVersion((n) => n + 1);
    harnessState.listeners.push(onChange);
    return () => {
      harnessState.listeners = harnessState.listeners.filter(
        (listener) => listener !== onChange,
      );
    };
  }, []);

  const posts = harnessState.requestLog.filter((row) => row.method === "POST");

  function applyScenario(next: ScenarioId) {
    harnessState.scenario = next;
    harnessState.requestLog = [];
    resetStoresForScenario(next);
    setScenario(next);
    setPanelKey((n) => n + 1);
    notify();
  }

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        margin: 0,
        padding: "12px",
        maxWidth: "1100px",
      }}
    >
      <header
        role="banner"
        aria-label="合成浏览器入口横幅"
        style={{
          border: "3px solid #8a1f1f",
          background: "#fff4f0",
          padding: "12px 14px",
          marginBottom: "16px",
        }}
      >
        <strong>ACI0489 合成浏览器入口 · 非生产 · 非真实 API/PG/OIDC</strong>
        <p style={{ margin: "8px 0 0" }}>
          本页仅在本地 Vite 下挂载未改动的生产组件
          InstructionOriginMappingPanel；fetch 在挂载前被纯浏览器合成拦截，未知
          /api 请求拒绝且不转发远端。不构成临床/许可/全链 E2E 证据。
        </p>
      </header>

      <section aria-label="合成场景控制" style={{ marginBottom: "16px" }}>
        <h2 style={{ fontSize: "1.1rem" }}>合成场景控制</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          {SCENARIOS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={scenario === item.id}
              onClick={() => applyScenario(item.id)}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              harnessState.requestLog = [];
              notify();
            }}
          >
            清空请求记录
          </button>
        </div>
        <p role="status" style={{ marginTop: "8px" }}>
          当前场景：{SCENARIOS.find((item) => item.id === scenario)?.label} —{" "}
          {SCENARIOS.find((item) => item.id === scenario)?.hint}
        </p>
        <p>
          合成常量：RELEASE={RELEASE_ID}；A={INSTRUCTION_A}；B=
          {INSTRUCTION_B}；platform=ref-product-1|ver-product-1|
          {SHA.slice(0, 8)}
          …；STRUCT={STRUCT_SHA.slice(0, 8)}…
        </p>
      </section>

      <section aria-label="合成请求记录" style={{ marginBottom: "16px" }}>
        <h2 style={{ fontSize: "1.1rem" }}>
          合成请求记录（method/URL/Idempotency-Key/body，无凭据）· log#
          {logVersion}
        </h2>
        <p>
          POST 计数：{posts.length}；全量：{harnessState.requestLog.length}
        </p>
        <ol
          data-testid="aci0489-request-log"
          style={{
            maxHeight: "240px",
            overflow: "auto",
            border: "1px solid #ccc",
            padding: "8px 8px 8px 28px",
            fontSize: "12px",
            background: "#fafafa",
          }}
        >
          {harnessState.requestLog.length === 0 ? (
            <li>尚无请求</li>
          ) : (
            harnessState.requestLog.map((row) => (
              <li key={row.seq} data-seq={row.seq}>
                <code>
                  #{row.seq} {row.method} {row.url}
                </code>
                <div>Idempotency-Key: {row.idempotencyKey ?? "—"}</div>
                <div>body: {row.body ?? "—"}</div>
              </li>
            ))
          )}
        </ol>
      </section>

      <section aria-label="生产组件挂载区">
        <h2 style={{ fontSize: "1.1rem" }}>生产组件（未改源）</h2>
        <div key={panelKey}>{children}</div>
      </section>
    </main>
  );
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("ACI0489 root element missing");
}

createRoot(rootElement).render(
  <HarnessShell>
    <InstructionOriginMappingPanel />
  </HarnessShell>,
);
