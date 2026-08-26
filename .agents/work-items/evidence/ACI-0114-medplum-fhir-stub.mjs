/**
 * ACI-0114 受控 FHIR stub（合成 Medplum 联调用，VR-0114-R4 验收前置 2/2）。
 *
 * 范围声明：
 * - 仅服务本地合成联调，绝不连接真实 Medplum，不承载任何真实患者数据。
 * - 只实现 @medplum/core 5.x 客户端在本切片中实际使用的线上契约：
 *   1) POST /oauth2/token：HTTP Basic 客户端凭据 -> JWT 形状 access_token（含 cid/exp）；
 *   2) GET  /fhir/R4/{type}/{id}：读取（未命中返回 not-found OperationOutcome）；
 *   3) GET  /fhir/R4/{type}?params：searchset Bundle（支持 _tag、patient、identifier、
 *      telecom、name、status 过滤与 _sort=-_lastUpdated、_count）；
 *   4) POST /fhir/R4/{type} + If-None-Exist 头：条件创建（命中返回 200 既有资源，
 *      未命中落盘并返回 201 新建资源）。
 * - 故障注入：POST /__control 可武装 "timeout-after-success"（先持久化写入，
 *   再销毁 socket 不返回响应），用于验证同幂等键重放与 OUTCOME_UNKNOWN 对账。
 * - 所有请求写一行 stdout 日志（方法/路径/结果），供证据捕获。
 *
 * 启动方式（凭据经环境变量注入，不写入仓库）：
 *   ACI0114_STUB_CLIENT_ID=... ACI0114_STUB_CLIENT_SECRET=... node ACI-0114-medplum-fhir-stub.mjs
 */
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.ACI0114_STUB_PORT ?? 54330);
const CLIENT_ID = process.env.ACI0114_STUB_CLIENT_ID;
const CLIENT_SECRET = process.env.ACI0114_STUB_CLIENT_SECRET;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(
    "[aci0114-stub] 缺少 ACI0114_STUB_CLIENT_ID / ACI0114_STUB_CLIENT_SECRET 环境变量",
  );
  process.exit(1);
}

/** resourceType -> (id -> resource)，全部为合成数据。 */
const storage = new Map();
const stats = { tokenIssued: 0, requests: 0, conditionalCreates: 0 };
let armedFault = undefined;

function log(message) {
  console.log(`[aci0114-stub] ${new Date().toISOString()} ${message}`);
}

function base64url(input) {
  return Buffer.from(input, "utf8").toString("base64url");
}

function signJwt(payload) {
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(JSON.stringify(payload));
  const signature = createHmac("sha256", CLIENT_SECRET)
    .update(`${header}.${body}`)
    .digest("base64url");
  return `${header}.${body}.${signature}`;
}

function issueToken() {
  stats.tokenIssued += 1;
  return signJwt({
    cid: CLIENT_ID,
    exp: Math.floor(Date.now() / 1000) + 3600,
    token_type: "Bearer",
  });
}

function verifyToken(authorizationHeader) {
  if (!authorizationHeader?.startsWith("Bearer ")) return false;
  const token = authorizationHeader.slice("Bearer ".length);
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const expected = createHmac("sha256", CLIENT_SECRET)
    .update(`${parts[0]}.${parts[1]}`)
    .digest("base64url");
  if (expected !== parts[2]) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (payload.cid !== CLIENT_ID) return false;
    return Date.now() / 1000 < payload.exp;
  } catch {
    return false;
  }
}

function operationOutcome(code, diagnostics) {
  return {
    resourceType: "OperationOutcome",
    issue: [{ severity: "error", code, diagnostics }],
  };
}

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/fhir+json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  });
  response.end(payload);
  return status;
}

function resourcesOfType(resourceType) {
  if (!storage.has(resourceType)) storage.set(resourceType, new Map());
  return storage.get(resourceType);
}

/**
 * 极简 FHIR search 参数匹配，只覆盖本网关实际使用的查询：
 * _tag=system|code、identifier=system|value、patient=Patient/{id}、
 * telecom、name（包含）、status、_count、_sort=-_lastUpdated。
 */
function matchesQuery(resource, query) {
  for (const [key, rawValue] of query.entries()) {
    const value = rawValue;
    switch (key) {
      case "_count":
      case "_sort":
      case "_total":
        break;
      case "_tag": {
        const [system, code] = value.split("|");
        if (
          !tagsOf(resource).some(
            (tag) =>
              (!system || tag.system === system) &&
              (!code || tag.code === code),
          )
        ) {
          return false;
        }
        break;
      }
      case "identifier": {
        const [system, identifierValue] = value.split("|");
        if (
          !(resource.identifier ?? []).some(
            (identifier) =>
              (!system || identifier.system === system) &&
              (!identifierValue || identifier.value === identifierValue),
          )
        ) {
          return false;
        }
        break;
      }
      case "patient": {
        const reference = value.startsWith("Patient/")
          ? value
          : `Patient/${value}`;
        if (
          resource.subject?.reference !== reference &&
          resource.patient?.reference !== reference
        ) {
          return false;
        }
        break;
      }
      case "telecom": {
        if (!(resource.telecom ?? []).some((entry) => entry.value === value)) {
          return false;
        }
        break;
      }
      case "name": {
        const haystack = (resource.name ?? [])
          .map((name) => name.text ?? "")
          .join(" ");
        if (!haystack.includes(value)) return false;
        break;
      }
      default: {
        if (String(resource[key]) !== value) return false;
      }
    }
  }
  return true;
}

function tagsOf(resource) {
  return resource.meta?.tag ?? [];
}

function searchResources(resourceType, query) {
  let results = [...resourcesOfType(resourceType).values()].filter((resource) =>
    matchesQuery(resource, query),
  );
  if (query.get("_sort") === "-_lastUpdated") {
    results.sort((a, b) =>
      String(b.meta?.lastUpdated ?? "").localeCompare(
        String(a.meta?.lastUpdated ?? ""),
      ),
    );
  }
  const count = Number(query.get("_count") ?? results.length);
  if (Number.isFinite(count) && count >= 0) {
    results = results.slice(0, count);
  }
  return results;
}

/**
 * 条件创建：If-None-Exist 查询命中即返回既有资源（200），否则落盘新建（201）。
 * 武装了 timeout-after-success 故障时：先完成持久化，再销毁 socket 不给响应，
 * 以模拟"平台已写入但客户端超时/断开"的真实不确定结果。
 */
function conditionalCreate(resourceType, resource, query) {
  stats.conditionalCreates += 1;
  const existing = searchResources(resourceType, query);
  if (existing.length > 0) {
    log(
      `conditional-create ${resourceType} REPLAY existing=${existing[0].id}（If-None-Exist 命中，未重复写入）`,
    );
    return { status: 200, resource: existing[0], created: false };
  }

  const id = randomUUID();
  const stored = {
    ...resource,
    id,
    meta: {
      ...resource.meta,
      lastUpdated: new Date().toISOString(),
      versionId: "1",
    },
  };
  resourcesOfType(resourceType).set(id, stored);
  log(`conditional-create ${resourceType} CREATED id=${id}`);
  return { status: 201, resource: stored, created: true };
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

const server = createServer(async (request, response) => {
  stats.requests += 1;
  const url = new URL(request.url ?? "/", "http://stub.local");
  const path = url.pathname;

  try {
    // ---- 测试控制面 ----
    if (path === "/__control" && request.method === "POST") {
      const body = JSON.parse((await readBody(request)) || "{}");
      armedFault = body.arm ? { ...body } : undefined;
      log(`control fault=${armedFault?.arm ?? "cleared"}`);
      sendJson(response, 200, { armed: armedFault ?? null });
      return;
    }
    if (path === "/__state" && request.method === "GET") {
      const counts = {};
      for (const [type, map] of storage.entries()) counts[type] = map.size;
      sendJson(response, 200, {
        counts,
        stats,
        armedFault: armedFault ?? null,
      });
      return;
    }

    // ---- OAuth2 token ----
    if (path === "/oauth2/token" && request.method === "POST") {
      const authorized =
        request.headers.authorization ===
        `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`;
      if (!authorized) {
        log("token DENIED（客户端凭据不匹配）");
        sendJson(response, 401, operationOutcome("login", "invalid client"));
        return;
      }
      const status = sendJson(response, 200, {
        access_token: issueToken(),
        token_type: "Bearer",
        expires_in: 3600,
        scope: "openid",
      });
      log(`token ISSUED（#${stats.tokenIssued}）-> ${status}`);
      return;
    }

    // ---- FHIR R4 ----
    if (path.startsWith("/fhir/R4/")) {
      if (!verifyToken(request.headers.authorization)) {
        log(`${request.method} ${path} -> 401（token 无效）`);
        sendJson(response, 401, operationOutcome("login", "unauthenticated"));
        return;
      }
      const relative = path.slice("/fhir/R4/".length);
      const [type, id] = relative.split("/");

      if (request.method === "GET" && id) {
        const resource = resourcesOfType(type).get(id);
        if (!resource) {
          const status = sendJson(
            response,
            404,
            operationOutcome("not-found", `${type}/${id} not found`),
          );
          log(`GET ${type}/${id} -> ${status}`);
          return;
        }
        const status = sendJson(response, 200, resource);
        log(`GET ${type}/${id} -> ${status}`);
        return;
      }

      if (request.method === "GET") {
        const entries = searchResources(type, url.searchParams);
        const bundle = {
          resourceType: "Bundle",
          type: "searchset",
          total: entries.length,
          entry: entries.map((resource) => ({ resource })),
        };
        const status = sendJson(response, 200, bundle);
        log(`SEARCH ${type}?${url.search} -> ${status} hits=${entries.length}`);
        return;
      }

      if (request.method === "POST") {
        const body = await readBody(request);
        const resource = JSON.parse(body || "{}");
        // FHIR 条件创建：搜索条件位于 If-None-Exist 头（URL 无参数）。
        const ifNoneExist = String(request.headers["if-none-exist"] ?? "");
        const conditionQuery = new URLSearchParams(ifNoneExist);
        if (resource.resourceType !== type) {
          const status = sendJson(
            response,
            400,
            operationOutcome("structure", "resourceType 与端点不一致"),
          );
          log(`POST ${type} -> ${status}`);
          return;
        }
        const outcome = conditionalCreate(type, resource, conditionQuery);
        // 武装期间：对该幂等标记的"新建与自动重试重放"一律断开，
        // 使客户端确定性地观察到传输层失败（OUTCOME_UNKNOWN 路径）；
        // 由测试控制面显式解除后，同标记请求才安全 REPLAY。
        const faultMatches =
          armedFault?.arm === "timeout-after-success" &&
          armedFault.resourceType === type &&
          (!armedFault.matchTagCode ||
            ifNoneExist.includes(armedFault.matchTagCode));
        if (faultMatches) {
          log(
            `FAULT timeout-after-success on ${type}：${outcome.created ? "已持久化(id=" + outcome.resource.id + ")" : "REPLAY 命中(id=" + outcome.resource.id + ")"}，销毁 socket 不返回响应`,
          );
          request.socket.destroy();
          return;
        }
        const status = sendJson(response, outcome.status, outcome.resource);
        log(`POST ${type}（If-None-Exist）-> ${status}`);
        return;
      }
    }

    const status = sendJson(
      response,
      404,
      operationOutcome("not-supported", `unsupported endpoint ${path}`),
    );
    log(`${request.method} ${path} -> ${status}`);
  } catch (error) {
    log(`ERROR ${request.method} ${path}: ${String(error)}`);
    if (!response.headersSent) {
      sendJson(response, 500, operationOutcome("exception", "stub error"));
    } else {
      response.destroy();
    }
  }
});

server.listen(PORT, "127.0.0.1", () => {
  log(
    `受控 FHIR stub 监听 http://127.0.0.1:${PORT}（仅合成数据；条件创建走 If-None-Exist 头）`,
  );
});
