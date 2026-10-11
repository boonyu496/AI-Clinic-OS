import { AppError } from "../../errors.js";
import type { LlmVendor } from "../../domain/scribe-runtime-policy.js";
import {
  ScribeNoteDraftGeneratorError,
  type ScribeNoteDraftGenerator,
  type ScribeNoteDraftGeneratorField,
  type ScribeNoteDraftGeneratorInput,
  type ScribeNoteDraftGeneratorResult,
} from "../../ports/scribe-note-draft-generator.js";
import { deepSeekChatCompletionsUrl } from "../deepseek/deepseek-provider-adapter.js";
import {
  assertProviderEndpointSafe,
  type ProviderEndpointPolicy,
} from "../provider/provider-outbound-policy.js";

const SYSTEM_PROMPT = `You are a clinical note fact-organizing assistant. Return exactly one JSON object and no markdown. Example: {"chiefComplaint":"cough for two days","exam":null,"limitations":[]}. Allowed keys: chiefComplaint, exam, limitations. chiefComplaint and exam must each be one plain string or null. limitations must be an array of short plain strings. Only restate facts explicitly provided in the input spans. Preserve uncertainty; do not guess unrecognized speech. Do not diagnose, assess, prescribe, mention medications, doses, treatment, plan, recommendation, or risk score. Output remains a draft for a clinician to confirm.`;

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
    try {
      await assertProviderEndpointSafe(this.endpoint, {
        ...(this.options.endpointPolicy ?? {}),
        ...(this.options.fetchImplementation
          ? { skipDnsResolution: true }
          : {}),
      });
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
        true,
        "LLM_TRANSPORT",
      );
    }
    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: `Spans:\n${userContent}\nReturn JSON only.`,
      },
    ];
    let response: Response | undefined;
    for (const body of this.chatAttempts(messages)) {
      response = await this.postChat(correlationId, body);
      if (response.ok || response.status !== 400) {
        break;
      }
    }
    if (!response) {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
        true,
        "LLM_TRANSPORT",
      );
    }
    if (!response.ok) {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
        response.status >= 500,
        await llmHttpDetail(response),
      );
    }
    let body: ChatResponse;
    try {
      body = (await response.json()) as ChatResponse;
    } catch {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
        "LLM_BODY_NOT_JSON",
      );
    }
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
        "LLM_EMPTY_CONTENT",
      );
    }
    let parsed: unknown;
    try {
      parsed = parseModelJson(content);
    } catch {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
        "LLM_CONTENT_NOT_JSON",
      );
    }
    if (PROHIBITED.test(JSON.stringify(parsed))) {
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
        false,
        "LLM_PROHIBITED_OUTPUT",
      );
    }
    return parsed;
  }

  private chatAttempts(
    messages: Array<{ role: string; content: string }>,
  ): Record<string, unknown>[] {
    const jsonObject = { type: "json_object" };
    const attempts: Record<string, unknown>[] = [];
    if (this.options.vendor === "DEEPSEEK") {
      attempts.push({
        model: this.model,
        messages,
        response_format: jsonObject,
        thinking: { type: "disabled" },
      });
    }
    attempts.push({
      model: this.model,
      temperature: 0.1,
      response_format: jsonObject,
      messages,
    });
    attempts.push({
      model: this.model,
      temperature: 0.1,
      messages,
    });
    attempts.push({
      model: this.model,
      messages,
    });
    const fallbackModel = defaultModel(this.options.vendor);
    if (this.model !== fallbackModel) {
      attempts.push({
        model: fallbackModel,
        messages,
      });
    }
    return attempts;
  }

  private async postChat(
    correlationId: string,
    body: Record<string, unknown>,
  ): Promise<Response> {
    try {
      return await this.fetchImplementation(
        deepSeekChatCompletionsUrl(this.endpoint),
        {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            "Content-Type": "application/json",
            "X-Client-Request-Id": correlationId,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (error instanceof ScribeNoteDraftGeneratorError) {
        throw error;
      }
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new ScribeNoteDraftGeneratorError(
          "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
          true,
          "LLM_TIMEOUT",
        );
      }
      throw new ScribeNoteDraftGeneratorError(
        "NOTE_DRAFT_GENERATOR_UNAVAILABLE",
        true,
        "LLM_TRANSPORT",
      );
    }
  }
}

async function llmHttpDetail(response: Response): Promise<string> {
  const fallback = `LLM_HTTP_${response.status}`;
  try {
    const payload = (await response.json()) as {
      error?: { code?: unknown; type?: unknown };
    };
    const code = payload.error?.code ?? payload.error?.type;
    if (typeof code === "string" && /^[a-zA-Z0-9_.-]{1,80}$/u.test(code)) {
      return `${fallback}_${code}`;
    }
  } catch {
    /* Keep the status-only code; never attach provider body text. */
  }
  return fallback;
}

function parseModelJson(content: string): unknown {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(trimmed);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim()) as unknown;
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    }
    throw new SyntaxError("LLM_CONTENT_NOT_JSON");
  }
}

function defaultModel(vendor: LlmVendor): string {
  return vendor === "DEEPSEEK" ? "deepseek-chat" : "gpt-compatible";
}

export function mapLlmFields(
  payload: unknown,
  input: ScribeNoteDraftGeneratorInput,
): ScribeNoteDraftGeneratorField[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ScribeNoteDraftGeneratorError(
      "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
      false,
    );
  }
  const record = payload as Record<string, unknown>;
  if (
    Object.keys(record).some(
      (key) => !["chiefComplaint", "exam", "limitations"].includes(key),
    ) ||
    [record.chiefComplaint, record.exam].some(
      (value) =>
        value !== undefined && value !== null && typeof value !== "string",
    ) ||
    (record.limitations !== undefined &&
      (!Array.isArray(record.limitations) ||
        record.limitations.some((value) => typeof value !== "string")))
  ) {
    throw new ScribeNoteDraftGeneratorError(
      "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
      false,
      "LLM_FIELD_SCHEMA_INVALID",
    );
  }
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
        ["PATIENT", "UNKNOWN"].includes(span.speaker) &&
        span.uncertainty !== "UNRECOGNIZED" &&
        Boolean(span.text.trim()),
    )
    .map((span) => span.id);
  const doctorIds = input.spans
    .filter(
      (span) =>
        ["DOCTOR", "UNKNOWN"].includes(span.speaker) &&
        span.uncertainty !== "UNRECOGNIZED" &&
        Boolean(span.text.trim()),
    )
    .map((span) => span.id);
  if (complaint) {
    fields.push({
      field: "CHIEF_COMPLAINT",
      text: complaint,
      sourceSpanIds: patientIds,
      uncertaintyPreserved: input.spans.some(
        (span) =>
          patientIds.includes(span.id) &&
          (span.speaker === "UNKNOWN" || span.uncertainty !== "NONE"),
      ),
    });
  }
  if (exam) {
    fields.push({
      field: "EXAM",
      text: exam,
      sourceSpanIds: doctorIds,
      uncertaintyPreserved: input.spans.some(
        (span) =>
          doctorIds.includes(span.id) &&
          (span.speaker === "UNKNOWN" || span.uncertainty !== "NONE"),
      ),
    });
  }
  if (!fields.length) {
    throw new ScribeNoteDraftGeneratorError(
      "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
      true,
      "LLM_NO_EXTRACTABLE_FACTS",
    );
  }
  if (fields.some((field) => !field.sourceSpanIds.length)) {
    throw new ScribeNoteDraftGeneratorError(
      "NOTE_DRAFT_GENERATOR_INVALID_OUTPUT",
      false,
      "LLM_NO_USABLE_SOURCE",
    );
  }
  return fields;
}

function optionalPlainString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 4000) : undefined;
}
