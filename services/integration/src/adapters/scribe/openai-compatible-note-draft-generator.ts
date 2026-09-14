import {
  ScribeNoteDraftGeneratorError,
  type ScribeNoteDraftGenerator,
  type ScribeNoteDraftGeneratorField,
  type ScribeNoteDraftGeneratorInput,
  type ScribeNoteDraftGeneratorResult,
} from "../../ports/scribe-note-draft-generator.js";
import type { LlmVendor } from "../../domain/scribe-runtime-policy.js";
import {
  assertProviderEndpointSafe,
  type ProviderEndpointPolicy,
} from "../provider/provider-outbound-policy.js";

const SYSTEM_PROMPT = `You are a clinical note fact-organizing assistant. Return exactly one JSON object and no markdown. Allowed keys: chiefComplaint, exam, limitations. chiefComplaint and exam must each be one plain string or null. limitations must be an array of short plain strings. Only restate facts explicitly provided in the input spans. Preserve uncertainty; do not guess unrecognized speech. Do not diagnose, assess, prescribe, mention medications, doses, treatment, plan, recommendation, or risk score. Output remains a draft for a clinician to confirm.`;

const PROHIBITED =
  /诊断|处方|用药|剂量|治疗方案|建议用药|risk score|prescribe|diagnosis/iu;

export interface OpenAiCompatibleNoteDraftGeneratorOptions {
  vendor: LlmVendor;
  apiKey: string;
  endpoint: string;
  model?: string;
  fetchImplementation?: typeof fetch;
  timeoutMs?: number;
  endpointPolicy?: ProviderEndpointPolicy;
}

interface ChatChoice {
  finish_reason?: string | null;
  message?: { content?: string | null };
}

interface ChatResponse {
  choices?: ChatChoice[];
}

export class OpenAiCompatibleNoteDraftGenerator implements ScribeNoteDraftGenerator {
  private readonly fetchImplementation: typeof fetch;
  private readonly endpoint: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly options: OpenAiCompatibleNoteDraftGeneratorOptions,
  ) {
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.endpoint = options.endpoint.replace(/\/$/u, "");
    this.model = options.model ?? defaultModel(options.vendor);
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  async generate(
    input: ScribeNoteDraftGeneratorInput,
  ): Promise<ScribeNoteDraftGeneratorResult> {
    const usable = input.spans.filter(
      (span) => span.uncertainty !== "UNRECOGNIZED",
    );
    const userContent = usable
      .map(
        (span) =>
          `[${span.id}|${span.speaker}|${span.uncertainty}] ${span.text}`,
      )
      .join("\n");
    const payload = await this.complete(input.correlationId, userContent);
    return {
      formalState: "DRAFT_AI_GENERATED",
      draftOnly: true,
      provider: this.options.vendor,
      model: this.model,
      modelVersion: "openai-compatible-http-v1",
      fields: mapLlmFields(payload, input),
    };
  }

  private async complete(
    correlationId: string,
    userContent: string,
  ): Promise<unknown> {
    let response: Response;
    try {
      await assertProviderEndpointSafe(this.endpoint, {
        ...(this.options.endpointPolicy ?? {}),
        ...(this.options.fetchImplementation
          ? { skipDnsResolution: true }
          : {}),
      });
      response = await this.fetchImplementation(
        `${this.endpoint}/chat/completions`,
        {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            "Content-Type": "application/json",
            "X-Client-Request-Id": correlationId,
          },
          body: JSON.stringify({
            model: this.model,
            temperature: 0.1,
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              {
                role: "user",
                content: `Spans:\n${userContent}\nReturn JSON only.`,
              },
            ],
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new ScribeNoteDraftGeneratorError(
          "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
          true,
        );
      }
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
        true,
      );
    }
    if (!response.ok) {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
        response.status >= 500,
      );
    }
    let body: ChatResponse;
    try {
      body = (await response.json()) as ChatResponse;
    } catch {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
      );
    }
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
      );
    }
    if (PROHIBITED.test(content)) {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
      );
    }
    try {
      return JSON.parse(content) as unknown;
    } catch {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
      );
    }
  }
}

function defaultModel(vendor: LlmVendor): string {
  return vendor === "DEEPSEEK" ? "deepseek-chat" : "gpt-compatible";
}

export function mapLlmFields(
  payload: unknown,
  input: ScribeNoteDraftGeneratorInput,
): ScribeNoteDraftGeneratorField[] {
  if (!payload || typeof payload !== "object") {
    throw new ScribeNoteDraftGeneratorError(
      "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
      false,
    );
  }
  const record = payload as Record<string, unknown>;
  if (PROHIBITED.test(JSON.stringify(record))) {
    throw new ScribeNoteDraftGeneratorError(
      "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
      false,
    );
  }
  const fields: ScribeNoteDraftGeneratorField[] = [];
  const complaint = optionalPlainString(record.chiefComplaint);
  const exam = optionalPlainString(record.exam);
  const patientIds = input.spans
    .filter(
      (span) =>
        span.speaker === "PATIENT" && span.uncertainty !== "UNRECOGNIZED",
    )
    .map((span) => span.id);
  const doctorIds = input.spans
    .filter(
      (span) =>
        span.speaker === "DOCTOR" && span.uncertainty !== "UNRECOGNIZED",
    )
    .map((span) => span.id);
  if (complaint) {
    fields.push({
      field: "CHIEF_COMPLAINT",
      text: complaint,
      sourceSpanIds: patientIds,
      uncertaintyPreserved: input.spans.some(
        (span) => span.speaker === "PATIENT" && span.uncertainty !== "NONE",
      ),
    });
  }
  if (exam) {
    fields.push({
      field: "EXAM",
      text: exam,
      sourceSpanIds: doctorIds,
      uncertaintyPreserved: input.spans.some(
        (span) => span.speaker === "DOCTOR" && span.uncertainty !== "NONE",
      ),
    });
  }
  return fields;
}

function optionalPlainString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 4000) : undefined;
}
