import type { FontSizePreference } from "../domain/display-preferences.js";

export interface DisplayPreferencesScope {
  tenantId: string;
  clinicId: string;
  staffId: string;
}

export interface DisplayPreferencesRecord extends DisplayPreferencesScope {
  fontSize: FontSizePreference;
  version: number;
  updatedAt: Date;
}

export interface SaveDisplayPreferencesInput extends DisplayPreferencesScope {
  fontSize: FontSizePreference;
  expectedVersion: number;
  idempotencyKey: string;
}

export class DisplayPreferencesIdempotencyConflictError extends Error {
  constructor() {
    super("DISPLAY_PREFERENCES_IDEMPOTENCY_CONFLICT");
    this.name = "DisplayPreferencesIdempotencyConflictError";
  }
}

export interface DisplayPreferencesRepository {
  find(
    scope: DisplayPreferencesScope,
  ): Promise<DisplayPreferencesRecord | undefined>;
  save(
    input: SaveDisplayPreferencesInput,
  ): Promise<DisplayPreferencesRecord | undefined>;
}
