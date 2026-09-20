import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const productionDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../infra/docker/production",
);

function readProduction(name: string): string {
  return readFileSync(join(productionDir, name), "utf8");
}

describe("ACI-0248 Beijing dual-host production BOM files", () => {
  it("keeps independent clinical and operations compose files without public binds or secrets", () => {
    const clinical = readProduction("compose.clinical.yml");
    const operations = readProduction("compose.operations.yml");
    const files = readdirSync(productionDir);

    expect(files).toEqual(
      expect.arrayContaining([
        "compose.clinical.yml",
        "compose.operations.yml",
        "clinical.env.example",
        "operations.env.example",
        "dex.yaml.example",
        "host-prep-clean-reinstall.md",
        "cross-host-tunnel.md",
        "staff-identity-plan.md",
        "Dockerfile.integration",
        "Dockerfile.erpnext",
        "release-production-images.md",
        "register-healthcare.py",
      ]),
    );

    expect(clinical).toContain("name: clinic-os-production-clinical");
    expect(clinical).toContain("medplum-server:");
    expect(clinical).toContain("dex:");
    expect(clinical).toContain("integration:");
    expect(clinical).toContain("127.0.0.1:3001:3001");
    expect(clinical).toContain("127.0.0.1:5556:5556");
    expect(clinical).not.toMatch(/^\s+- ['"]?\d+:\d+/m);
    expect(clinical).not.toContain("mariadb:");
    expect(clinical).not.toContain("erpnext:");
    expect(clinical).not.toContain("cloud-test");
    expect(clinical).not.toContain("erpnext-lab");
    expect(clinical).toContain(
      "image: ${PROD_INTEGRATION_IMAGE:?PROD_INTEGRATION_IMAGE must be pinned by digest}",
    );
    expect(clinical).toContain("Not PRODUCTION-READY");
    expect(clinical).not.toMatch(/^staticPasswords:/m);

    expect(operations).toContain("name: clinic-os-production-operations");
    expect(operations).toContain("mariadb:");
    expect(operations).toContain("erpnext-backend:");
    expect(operations).toContain("127.0.0.1:8104:8080");
    expect(operations).not.toContain("medplum-server:");
    expect(operations).not.toContain("dex:");
    expect(operations).not.toContain("integration:");
    expect(operations).not.toContain("cloud-test");
    expect(operations).not.toContain("erpnext-lab");
    expect(operations).toContain(
      "image: ${PROD_ERPNEXT_IMAGE:?PROD_ERPNEXT_IMAGE must be pinned by digest}",
    );
    expect(operations).toContain("erpnext-backend:");
    expect(operations).toContain("erpnext-frontend:");
    expect(operations).toContain("erpnext-websocket:");
    expect(operations).toContain("erpnext-queue-short:");
    expect(operations).toContain("erpnext-queue-long:");
    expect(operations).toContain("erpnext-scheduler:");
    expect(clinical).toContain("pull_policy: never");
    expect(operations).toContain("pull_policy: never");
  });

  it("requires console Debian 12 reinstall, swap sizes, and a self-healing tunnel", () => {
    const prep = readProduction("host-prep-clean-reinstall.md");
    const tunnel = readProduction("cross-host-tunnel.md");
    const identity = readProduction("staff-identity-plan.md");
    const dex = readProduction("dex.yaml.example");
    const env = readProduction("clinical.env.example");
    const readme = readProduction("README.md");

    expect(readme).toContain("HOST_KEY_CONSOLE_VERIFIED");
    expect(readme).not.toContain("HOST_KEY_CONSOLE_VERIFY_MUST");
    expect(readme).toContain("FIREWALL_HOST_CLOSED");
    expect(readme).toContain("IMAGE_DIGEST_HOST_PINNED");
    expect(readme).toContain("COMPOSE_STARTED");
    expect(readme).not.toContain("LIVE_ASSEMBLY_WITHHELD");
    expect(readme).not.toContain("本工单 **未授权** SSH、重装");

    expect(prep).toContain("Debian 12");
    expect(prep).toContain("8 GiB");
    expect(prep).toContain("4 GiB");
    expect(prep).toContain("宝塔");
    expect(prep).toContain("FIREWALL_HOST_CLOSED");
    expect(prep).toContain("IMAGE_DIGEST_HOST_PINNED");
    expect(prep).not.toContain("LIVE_REBUILD_WITHHELD");
    expect(prep).not.toContain("本工单实施者 **MUST NOT** SSH 这两台主机");
    expect(tunnel).toContain("Restart=always");
    expect(tunnel).toContain("127.0.0.1:8104");
    expect(tunnel).toContain("手工");
    expect(tunnel).toContain("HOST_KEY_CONSOLE_VERIFIED");
    expect(tunnel).not.toContain("HOST_KEY_CONSOLE_VERIFY_MUST");
    expect(tunnel).toContain("ERP ready");
    expect(tunnel).toContain("持久隧道已启用");
    expect(tunnel).toContain("SELF_HEAL_UNVERIFIED");
    expect(identity).toContain("TOTP");
    expect(identity).toContain("physician-01@clinic.local");
    expect(identity).toContain("不得");
    expect(dex).toContain("https://clinic.boonai.cn/dex");
    expect(dex).toContain("skipApprovalScreen: false");
    expect(dex).not.toMatch(/^staticPasswords:/m);
    expect(env).toMatch(/PROD_INTEGRATION_PASSWORD=\s*$/m);
    expect(env).not.toMatch(/PASSWORD=.+/);
  });

  it("wires Dex/Postgres/TOTP and persists Medplum binary storage", () => {
    const clinical = readProduction("compose.clinical.yml");
    const dex = readProduction("dex.yaml.example");
    const env = readProduction("clinical.env.example");

    for (const key of [
      "DEX_POSTGRES_DATABASE",
      "DEX_POSTGRES_USER",
      "DEX_POSTGRES_PASSWORD",
      "DEX_POSTGRES_HOST",
      "DEX_OIDC_CLIENT_ID",
    ]) {
      expect(clinical).toContain(`${key}: \${${key}`);
      expect(env).toMatch(new RegExp(`^${key}=`, "m"));
    }
    expect(clinical).toContain(
      "MFA_ENCRYPTION_KEY_HEX: ${MFA_ENCRYPTION_KEY_HEX:?MFA_ENCRYPTION_KEY_HEX is required}",
    );
    expect(clinical).toContain(
      "./init/00-create-dex-database.sh:/docker-entrypoint-initdb.d/00-create-dex-database.sh:ro",
    );
    expect(dex).toContain("caFile: /etc/dex/postgres/ca.crt");
    expect(clinical).toContain(
      "prod-clinical-medplum-binary:/app/medplum/binary",
    );
    expect(clinical).toContain(
      "MEDPLUM_BINARY_STORAGE: file:/app/medplum/binary",
    );
  });

  it("renders one deterministic autossh topology and validates all production files", () => {
    const tunnel = readProduction("cross-host-tunnel.md");
    const unit = readProduction("clinic-erp-tunnel.service.example");
    const validator = join(productionDir, "validate-production-bom.mjs");

    expect(tunnel).not.toContain("WireGuard");
    expect(unit).toContain("EnvironmentFile=/etc/clinic-os/tunnel.env");
    expect(unit).toContain("BatchMode=yes");
    expect(unit).toContain("StrictHostKeyChecking=yes");
    expect(unit).toContain("UserKnownHostsFile=/etc/clinic-os/known_hosts");
    expect(unit).toContain("tunnel@${OPERATIONS_HOST}");
    expect(unit).not.toContain("OPERATIONS_HOST_IP");

    const result = spawnSync(process.execPath, [validator, "--self-test"], {
      encoding: "utf8",
    });
    expect(`${result.stdout}${result.stderr}`).toContain(
      "ACI-0248 production BOM validator self-test: PASS",
    );
    expect(result.status).toBe(0);
  });
});
