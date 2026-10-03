import { lookup } from "node:dns/promises";
import {
  isProviderEndpointAllowed,
  type ProviderEndpointPolicy as ProviderEndpointAllowlist,
} from "../../domain/scribe-runtime-policy.js";
import { AppError } from "../../errors.js";

export interface ProviderEndpointPolicy extends ProviderEndpointAllowlist {
  skipDnsResolution?: boolean;
  lookupImplementation?: (
    hostname: string,
  ) => Promise<Array<{ address: string; family: number }>>;
}

function isPrivateOrReserved(address: string): boolean {
  const normalized = address.toLowerCase();
  if (normalized.startsWith("::ffff:") && normalized.slice(7).includes(".")) {
    return isPrivateOrReserved(normalized.slice(7));
  }
  if (
    normalized === "::1" ||
    normalized === "::" ||
    /^fe[89ab][0-9a-f]:/u.test(normalized) ||
    normalized.startsWith("ff")
  ) {
    return true;
  }
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  const parts = normalized.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0) ||
    a! >= 224
  );
}

export async function assertProviderEndpointSafe(
  endpoint: string,
  policy: ProviderEndpointPolicy = {},
): Promise<void> {
  if (!isProviderEndpointAllowed(endpoint, policy)) {
    throw new AppError(
      503,
      "PROVIDER_ENDPOINT_FORBIDDEN",
      "供应商地址未通过服务器出站策略。",
      false,
    );
  }
  if (policy.skipDnsResolution) return;
  const hostname = new URL(endpoint).hostname;
  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = policy.lookupImplementation
      ? await policy.lookupImplementation(hostname)
      : await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new AppError(
      503,
      "PROVIDER_ENDPOINT_UNRESOLVABLE",
      "供应商地址暂不可解析。",
      true,
    );
  }
  if (
    addresses.length === 0 ||
    addresses.some((entry) => isPrivateOrReserved(entry.address))
  ) {
    throw new AppError(
      503,
      "PROVIDER_ENDPOINT_FORBIDDEN",
      "供应商地址解析到不允许的网络范围。",
      false,
    );
  }
}
