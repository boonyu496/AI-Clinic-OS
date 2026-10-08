import {
  readFileSync,
  fstatSync,
  openSync,
  closeSync,
  constants,
} from "node:fs";
import { pathToFileURL } from "node:url";
import {
  OidcVerifiedIdentityResolver,
  type OidcVerifiedIdentityResolverOptions,
} from "./oidc-verified-identity-resolver.js";

/** Verifies identity only. Authorization and new-account lifecycle remain in the bootstrap transaction. */
export async function verifyBootstrapIdentity(
  token: string,
  expected: {
    issuer: string;
    audience: string;
    subject: string;
    email: string;
  },
  options: Pick<
    OidcVerifiedIdentityResolverOptions,
    "fetchImpl" | "clock"
  > = {},
): Promise<boolean> {
  try {
    const identity = await new OidcVerifiedIdentityResolver({
      ...options,
      issuer: expected.issuer,
      audience: expected.audience,
      clockSkewSeconds: 0,
    }).resolveVerifiedIdentity({
      headers: { authorization: `Bearer ${token}` },
    });
    if (
      identity.authenticationState !== "AUTHENTICATED" ||
      identity.subject !== expected.subject
    )
      return false;
    // Claims are read only AFTER the same token's signature and time/issuer/audience checks passed.
    const claims: unknown = JSON.parse(
      Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"),
    );
    if (!claims || typeof claims !== "object") return false;
    const record = claims as Record<string, unknown>;
    return (
      typeof record.email === "string" &&
      record.email.toLowerCase() === expected.email.toLowerCase() &&
      record.email_verified === true
    );
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const tokenPath = process.env.PLATFORM_ADMIN_ID_TOKEN_FILE;
  if (!tokenPath) throw new Error("IDENTITY_PROOF_REQUIRED");
  const descriptor = openSync(
    tokenPath,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  let token: string;
  try {
    const stat = fstatSync(descriptor);
    if (
      !stat.isFile() ||
      (stat.mode & 0o077) !== 0 ||
      stat.uid !== process.getuid?.() ||
      stat.size > 32768
    )
      throw new Error("IDENTITY_PROOF_FILE_UNSAFE");
    token = readFileSync(descriptor, "utf8").trim();
  } finally {
    closeSync(descriptor);
  }
  if (token.length === 0 || token.length > 32768)
    throw new Error("IDENTITY_PROOF_INVALID");
  if (
    !(await verifyBootstrapIdentity(token, {
      issuer: process.env.OIDC_ISSUER ?? "",
      audience: process.env.CLIENT_ID ?? "",
      subject: process.env.PLATFORM_ADMIN_SUBJECT ?? "",
      email: process.env.PLATFORM_ADMIN_EMAIL ?? "",
    }))
  )
    throw new Error("IDENTITY_PROOF_INVALID");
  process.stdout.write("IDENTITY_VERIFIED\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    // Never print token bytes, provider bodies, file contents or stack traces.
    process.stderr.write("IDENTITY_PROOF_REJECTED\n");
    process.exitCode = 1;
  });
}
