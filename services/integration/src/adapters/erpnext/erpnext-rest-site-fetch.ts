import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

function requestUrl(input: Parameters<typeof fetch>[0]): URL {
  if (typeof input === "string" || input instanceof URL) {
    return new URL(input);
  }
  return new URL(String(input));
}

/**
 * Node's default fetch (undici) may replace `Host` with the URL hostname.
 * Frappe site routing needs the laboratory Host header even when the TCP
 * target is loopback or a Docker host-gateway name.
 */
export function createErpNextSiteFetch(): typeof fetch {
  return (async (input, init) => {
    const url = requestUrl(input);
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const body = typeof init?.body === "string" ? init.body : undefined;
    const transport = url.protocol === "https:" ? httpsRequest : httpRequest;
    return await new Promise<Response>((resolveResponse, reject) => {
      const request = transport(
        {
          host: url.hostname,
          port: url.port || (url.protocol === "https:" ? 443 : 80),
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
