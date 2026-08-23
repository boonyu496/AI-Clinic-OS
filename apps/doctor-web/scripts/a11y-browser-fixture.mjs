import { createServer } from "node:http";

const port = 3001;
let displayPreference = {
  fontSize: "STANDARD",
  bodyFontSizePx: 14,
  version: 0,
  source: "DEFAULT",
};

function send(response, statusCode, body) {
  response.writeHead(statusCode, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
  if (request.method === "GET" && url.pathname === "/health/ready") {
    send(response, 200, {
      status: "ok",
      checks: { clinicalPlatform: "ok", identityRuntime: "synthetic-test" },
    });
    return;
  }
  if (
    request.method === "GET" &&
    url.pathname === "/v1/internal-workspaces/doctor"
  ) {
    if (request.headers.cookie?.includes("aci0111_access=unauthenticated")) {
      send(response, 401, {
        error: {
          code: "AUTHENTICATION_REQUIRED",
          message: "需要员工身份认证。",
        },
      });
      return;
    }
    send(response, 200, {
      data: {
        workspace: {
          id: "doctor",
          route: "/doctor",
          state: "PROTECTED_SHELL",
        },
      },
    });
    return;
  }
  if (url.pathname === "/v1/display-preferences") {
    if (request.method === "GET") {
      send(response, 200, { data: displayPreference });
      return;
    }
    if (request.method === "PUT") {
      let rawBody = "";
      request.on("data", (chunk) => {
        rawBody += chunk;
      });
      request.on("end", () => {
        const body = JSON.parse(rawBody);
        const sizes = { STANDARD: 14, LARGE: 16, EXTRA_LARGE: 18 };
        if (!(body.fontSize in sizes)) {
          send(response, 400, { error: { code: "VALIDATION_ERROR" } });
          return;
        }
        displayPreference = {
          fontSize: body.fontSize,
          bodyFontSizePx: sizes[body.fontSize],
          version: displayPreference.version + 1,
          source: "PERSISTED",
        };
        send(response, 200, { data: displayPreference });
      });
      return;
    }
  }
  if (request.method === "GET" && url.pathname === "/v1/patients/search") {
    send(response, 200, { data: { candidates: [] } });
    return;
  }
  send(response, 404, { error: { code: "NOT_FOUND" } });
});

server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`ACI-0111 synthetic fixture ready on ${port}\n`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
