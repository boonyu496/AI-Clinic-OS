import {
  ScribeNoteDraftGeneratorError,
  type ScribeNoteDraftGenerator,
  type ScribeNoteDraftGeneratorResult,
} from "../../ports/scribe-note-draft-generator.js";

/** Default adapter until D-03 approves and configures a real generator. */
export class RuntimeLockedScribeNoteDraftGenerator implements ScribeNoteDraftGenerator {
  async generate(): Promise<ScribeNoteDraftGeneratorResult> {
    throw new ScribeNoteDraftGeneratorError(
      "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
      false,
    );
  }
}
