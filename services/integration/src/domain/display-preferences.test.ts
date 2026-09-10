import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppError } from "../errors.js";
import {
  FONT_SCALE_TABLE,
  evaluateDisplayPreferenceUpdate,
  getDisplayPreferences,
  updateDisplayPreferences,
  type DisplayPreferenceRecord,
  type DisplayPreferencesRepository,
} from "./display-preferences.js";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

const scope = {
  tenantId: "tenant-a",
  clinicId: "clinic-a",
  principalId: "doctor-1",
};

function hash(parts: string[]): string {
  return createHash("sha256").update(parts.join(":")).digest("hex");
}

function existing(
  overrides: Partial<DisplayPreferenceRecord> = {},
): DisplayPreferenceRecord {
  return {
    id: "pref-1",
    ...scope,
    fontScale: "standard",
    version: 1,
    lastIdempotencyKey: "pref-key-0001",
    lastCorrelationId: "corr-1",
    createdAt: "2026-09-10T00:00:00.000Z",
    updatedAt: "2026-09-10T00:00:00.000Z",
    ...overrides,
  };
}

class MemoryRepository implements DisplayPreferencesRepository {
  constructor(
    private row: DisplayPreferenceRecord | null = null,
    private readonly failAudit = false,
  ) {}

  async findByPrincipal() {
    return this.row;
  }

  async saveWithAudit(input: {
    record: DisplayPreferenceRecord;
  }): Promise<void> {
    if (this.failAudit) {
      throw new Error("audit unavailable");
    }
    this.row = input.record;
  }
}

describe("DisplayPreferences", () => {
  it("defaults to the owner-approved standard 16px tier", () => {
    expect(getDisplayPreferences(null)).toEqual({
      fontScale: "standard",
      label: "标准",
      baseFontSizePx: 16,
      factor: "1",
      version: 0,
      updatedAt: null,
      source: "default",
      contractVersion: "aci0110-font-scale-v1",
    });
    expect(FONT_SCALE_TABLE.large).toMatchObject({
      baseFontSizePx: 19,
      factor: "1.1875",
    });
    expect(FONT_SCALE_TABLE["extra-large"]).toMatchObject({
      baseFontSizePx: 22,
      factor: "1.375",
    });
  });

  it("keeps design-token CSS factors aligned with the frozen table", () => {
    const css = readFileSync(
      path.join(REPO_ROOT, "packages/design-tokens/tokens.css"),
      "utf8",
    );
    expect(css).toContain(`--font-scale: ${FONT_SCALE_TABLE.standard.factor};`);
    expect(css).toContain(
      `:root[data-font-scale="large"] {\n  --font-scale: ${FONT_SCALE_TABLE.large.factor};`,
    );
    expect(css).toContain(
      `:root[data-font-scale="extra-large"] {\n  --font-scale: ${FONT_SCALE_TABLE["extra-large"].factor};`,
    );
  });

  it("creates the first stored preference at version 1", () => {
    const decision = evaluateDisplayPreferenceUpdate({
      existing: null,
      scope,
      fontScale: "large",
      expectedVersion: 0,
      idempotencyKey: "pref-key-0002",
      correlationId: "corr-2",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      now: new Date("2026-09-10T01:00:00.000Z"),
      newId: "pref-new",
      resourceHash: hash(["large", "1"]),
    });
    expect(decision.replay).toBe(false);
    if (decision.replay) return;
    expect(decision.record.version).toBe(1);
    expect(decision.view.source).toBe("stored");
    expect(decision.audit.eventType).toBe("DISPLAY_PREFERENCE_UPDATED");
  });

  it("replays the same idempotency key and payload without bumping version", () => {
    const decision = evaluateDisplayPreferenceUpdate({
      existing: existing({ fontScale: "large" }),
      scope,
      fontScale: "large",
      expectedVersion: 1,
      idempotencyKey: "pref-key-0001",
      correlationId: "corr-replay",
      actorId: "doctor-1",
      actorRole: "DOCTOR",
      now: new Date("2026-09-10T02:00:00.000Z"),
      newId: "unused",
      resourceHash: hash(["large", "1"]),
    });
    expect(decision).toEqual({
      replay: true,
      view: getDisplayPreferences(existing({ fontScale: "large" })),
    });
  });

  it("rejects the same idempotency key with a different font scale", () => {
    expect(() =>
      evaluateDisplayPreferenceUpdate({
        existing: existing(),
        scope,
        fontScale: "extra-large",
        expectedVersion: 1,
        idempotencyKey: "pref-key-0001",
        correlationId: "corr-3",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        now: new Date("2026-09-10T02:00:00.000Z"),
        newId: "unused",
        resourceHash: hash(["extra-large", "2"]),
      }),
    ).toThrow(AppError);
  });

  it("rejects stale expectedVersion", () => {
    expect(() =>
      evaluateDisplayPreferenceUpdate({
        existing: existing({ version: 2 }),
        scope,
        fontScale: "large",
        expectedVersion: 1,
        idempotencyKey: "pref-key-0009",
        correlationId: "corr-4",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        now: new Date("2026-09-10T02:00:00.000Z"),
        newId: "unused",
        resourceHash: hash(["large", "3"]),
      }),
    ).toThrow(/显示偏好已被其他会话更新/);
  });

  it("does not persist when audit write fails", async () => {
    const repository = new MemoryRepository(existing(), true);
    await expect(
      updateDisplayPreferences({
        repository,
        scope,
        fontScale: "large",
        expectedVersion: 1,
        idempotencyKey: "pref-key-0010",
        correlationId: "corr-5",
        actorId: "doctor-1",
        actorRole: "DOCTOR",
        now: new Date("2026-09-10T02:00:00.000Z"),
        newId: "unused",
        resourceHash: hash(["large", "2"]),
      }),
    ).rejects.toMatchObject({ code: "DISPLAY_PREFERENCE_AUDIT_FAILED" });
    expect(await repository.findByPrincipal()).toEqual(existing());
  });
});
