import { describe, expect, it } from "vitest";
import { DisplayPreferencesService } from "./display-preferences-service.js";
import { DisplayPreferencesVersionConflictError } from "./display-preferences-service.js";
import type {
  DisplayPreferencesRecord,
  DisplayPreferencesRepository,
  DisplayPreferencesScope,
  SaveDisplayPreferencesInput,
} from "../ports/display-preferences-repository.js";

class InMemoryDisplayPreferencesRepository implements DisplayPreferencesRepository {
  readonly records = new Map<string, DisplayPreferencesRecord>();

  async find(
    scope: DisplayPreferencesScope,
  ): Promise<DisplayPreferencesRecord | undefined> {
    return this.records.get(this.key(scope));
  }

  async save(
    input: SaveDisplayPreferencesInput,
  ): Promise<DisplayPreferencesRecord | undefined> {
    const key = this.key(input);
    const current = this.records.get(key);
    if ((current?.version ?? 0) !== input.expectedVersion) return undefined;
    const saved: DisplayPreferencesRecord = {
      tenantId: input.tenantId,
      clinicId: input.clinicId,
      staffId: input.staffId,
      fontSize: input.fontSize,
      version: input.expectedVersion + 1,
      updatedAt: new Date("2026-08-23T12:00:00.000Z"),
    };
    this.records.set(key, saved);
    return saved;
  }

  private key(scope: DisplayPreferencesScope): string {
    return `${scope.tenantId}:${scope.clinicId}:${scope.staffId}`;
  }
}

describe("DisplayPreferencesService", () => {
  it("returns the backward-compatible STANDARD profile without persisting a row", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    const service = new DisplayPreferencesService(repository);

    await expect(
      service.get({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId: "staff-a",
      }),
    ).resolves.toEqual({
      fontSize: "STANDARD",
      bodyPx: 14,
      version: 0,
      source: "DEFAULT",
    });
    expect(repository.records).toHaveLength(0);
  });

  it("saves an approved font tier and returns its versioned profile", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    const service = new DisplayPreferencesService(repository);

    await expect(
      service.update({
        tenantId: "tenant-a",
        clinicId: "clinic-a",
        staffId: "staff-a",
        fontSize: "EXTRA_LARGE",
        expectedVersion: 0,
        idempotencyKey: "service-update-1",
      }),
    ).resolves.toEqual({
      fontSize: "EXTRA_LARGE",
      bodyPx: 18,
      version: 1,
      source: "SAVED",
    });
  });

  it("rejects a stale version without overwriting the saved preference", async () => {
    const repository = new InMemoryDisplayPreferencesRepository();
    const service = new DisplayPreferencesService(repository);
    const scope = {
      tenantId: "tenant-a",
      clinicId: "clinic-a",
      staffId: "staff-a",
    };
    await service.update({
      ...scope,
      fontSize: "LARGE",
      expectedVersion: 0,
      idempotencyKey: "service-conflict-setup",
    });

    await expect(
      service.update({
        ...scope,
        fontSize: "EXTRA_LARGE",
        expectedVersion: 0,
        idempotencyKey: "service-conflict-stale",
      }),
    ).rejects.toBeInstanceOf(DisplayPreferencesVersionConflictError);
    await expect(service.get(scope)).resolves.toMatchObject({
      fontSize: "LARGE",
      bodyPx: 16,
      version: 1,
    });
  });
});
