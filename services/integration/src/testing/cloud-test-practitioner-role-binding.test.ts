import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const cloudTestDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../infra/docker/cloud-test",
);

function readCloudTestFile(name: string): string {
  return readFileSync(join(cloudTestDir, name), "utf8");
}

describe("cloud-test PractitionerRole identity binding", () => {
  it("install script binds PractitionerRole not Practitioner", () => {
    const script = readCloudTestFile("install-on-cvm.sh");
    expect(script).toContain('["practitionerRoleId"]');
    expect(script).toContain("PractitionerRole/${PRACT_ROLE_ID}");
    expect(script).toContain(
      "ON CONFLICT (membership_id, qualification_type) DO UPDATE",
    );
    expect(script).not.toMatch(
      /practitioner_reference.*Practitioner\/\$\{PRACT_ID\}/,
    );
  });

  it("repair script updates the synthetic qualification without recreating Dex", () => {
    const script = readCloudTestFile("bind-practitioner-role-on-cvm.sh");
    expect(script).toContain("PractitionerRole/${PRACT_ROLE_ID}");
    expect(script).toContain("tenant-local");
    expect(script).toContain("clinic-local");
    expect(script).toContain("01620000-0000-4000-8000-000000000004");
    expect(script).not.toContain("install-on-cvm.sh");
    expect(script).not.toContain("force-recreate");
    expect(script).not.toContain("docker compose down");
    expect(script).toContain("split_part(practitioner_reference, '/', 1)");
    expect(script).not.toContain("docker exec -i");
  });

  it("seed comment requires PractitionerRole identity binding", () => {
    const seed = readCloudTestFile("seed-cloud-test-practitioner.mjs");
    expect(seed).toContain("practitionerRoleId");
    expect(seed).toContain("PractitionerRole/{id}");
  });
});
