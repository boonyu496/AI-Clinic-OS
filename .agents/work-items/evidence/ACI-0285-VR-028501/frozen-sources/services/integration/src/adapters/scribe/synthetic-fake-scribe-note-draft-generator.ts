import type {
  ScribeNoteDraftGenerator,
  ScribeNoteDraftGeneratorInput,
  ScribeNoteDraftGeneratorResult,
} from "../../ports/scribe-note-draft-generator.js";

/** Contract-test adapter. It must never be used as a production generator. */
export class SyntheticFakeScribeNoteDraftGenerator implements ScribeNoteDraftGenerator {
  readonly classification = "SYNTHETIC_TEST_ONLY" as const;

  async generate(
    input: ScribeNoteDraftGeneratorInput,
  ): Promise<ScribeNoteDraftGeneratorResult> {
    const usable = input.spans.filter(
      (span) => span.uncertainty !== "UNRECOGNIZED",
    );
    const patient = usable.filter((span) => span.speaker === "PATIENT");
    const doctor = usable.filter((span) => span.speaker === "DOCTOR");
    const fields: ScribeNoteDraftGeneratorResult["fields"] = [];
    if (patient.length > 0) {
      fields.push({
        field: "CHIEF_COMPLAINT",
        text: patient.map((span) => span.text).join(" "),
        sourceSpanIds: patient.map((span) => span.id),
        uncertaintyPreserved: patient.some(
          (span) => span.uncertainty !== "NONE",
        ),
      });
    }
    if (doctor.length > 0) {
      fields.push({
        field: "EXAM",
        text: doctor.map((span) => span.text).join(" "),
        sourceSpanIds: doctor.map((span) => span.id),
        uncertaintyPreserved: doctor.some(
          (span) => span.uncertainty !== "NONE",
        ),
      });
    }
    return {
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      provider: "SYNTHETIC_TEST_ONLY",
      model: "synthetic-note-draft-fixture",
      modelVersion: "1",
      fields,
    };
  }
}
