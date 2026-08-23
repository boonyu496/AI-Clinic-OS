import {
  fontSizeProfile,
  type FontSizePreference,
} from "../domain/display-preferences.js";
import type {
  DisplayPreferencesRepository,
  DisplayPreferencesScope,
  SaveDisplayPreferencesInput,
} from "../ports/display-preferences-repository.js";

export interface DisplayPreferencesView {
  fontSize: FontSizePreference;
  bodyPx: 14 | 16 | 18;
  version: number;
  source: "DEFAULT" | "SAVED";
}

export class DisplayPreferencesVersionConflictError extends Error {
  constructor() {
    super("DISPLAY_PREFERENCES_VERSION_CONFLICT");
    this.name = "DisplayPreferencesVersionConflictError";
  }
}

export class DisplayPreferencesService {
  constructor(private readonly repository: DisplayPreferencesRepository) {}

  async get(scope: DisplayPreferencesScope): Promise<DisplayPreferencesView> {
    const saved = await this.repository.find(scope);
    const profile = fontSizeProfile(saved?.fontSize ?? "STANDARD");
    return {
      ...profile,
      version: saved?.version ?? 0,
      source: saved ? "SAVED" : "DEFAULT",
    };
  }

  async update(
    input: SaveDisplayPreferencesInput,
  ): Promise<DisplayPreferencesView> {
    const saved = await this.repository.save(input);
    if (!saved) throw new DisplayPreferencesVersionConflictError();
    return {
      ...fontSizeProfile(saved.fontSize),
      version: saved.version,
      source: "SAVED",
    };
  }
}
