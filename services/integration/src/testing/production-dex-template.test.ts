import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dockerDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../infra/docker",
);

describe("production Dex template is not the lab Dex", () => {
  it("keeps TOTP/HTTPS production constraints and omits lab passwords", () => {
    const config = readFileSync(
      join(dockerDir, "dex.production.yaml.example"),
      "utf8",
    );
    const compose = readFileSync(
      join(dockerDir, "compose.production-dex.yml.example"),
      "utf8",
    );
    const lab = readFileSync(
      join(dockerDir, "dex.integration-lab.yaml"),
      "utf8",
    );

    expect(config).toContain("https://clinic.boonai.cn/dex");
    expect(config).toContain("skipApprovalScreen: false");
    expect(config).not.toContain("staticPasswords");
    expect(config).not.toContain("synthetic-doctor");
    expect(lab).toContain("staticPasswords");
    expect(compose).toContain("internal: true");
    expect(compose).not.toContain("127.0.0.1:5556");
    expect(compose).toContain("Chengdu VPC");
  });
});
