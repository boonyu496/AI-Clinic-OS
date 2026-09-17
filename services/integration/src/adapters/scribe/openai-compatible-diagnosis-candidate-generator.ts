import { AppError } from "../../errors.js";
import { diagnosisCandidatePromptVersion } from "../../domain/diagnosis-code-candidates.js";
import type { LlmVendor } from "../../domain/scribe-runtime-policy.js";
import {
  DiagnosisCandidateGeneratorError,
  type DiagnosisCandidateGeneratorInput,
  type DiagnosisCandidateGeneratorResult,
  type DiagnosisCodeCandidateGenerator,
} from "../../ports/diagnosis-code-candidate-generator.js";
import { deepSeekChatCompletionsUrl } from "../deepseek/deepseek-provider-adapter.js";
import {
  assertProviderEndpointSafe,
  type ProviderEndpointPolicy,
} from "../provider/provider-outbound-policy.js";
import {
  buildOpenAiCompatibleChatAttempts,
  defaultOpenAiCompatibleModel,
} from "./openai-compatible-chat-attempts.js";

const SYSTEM_PROMPT = `You are a clinic coding assistant. Return exactly one JSON object and no markdown. Example: {"impressions":[{"name":"急性上呼吸道感染","evidenceQuote":"咳嗽3天","field":"subjective"}],"missingFacts":[]}. Allowed keys: impressions, missingFacts. impressions is an array of at most 4 objects. Each impression has name (Chinese disease name only, never an ICD code), evidenceQuote (verbatim substring of the supplied subjective or objective text), and field ("subjective" or "objective"). missingFacts is an optional array of short strings. Do not invent symptoms. Do not prescribe, mention medications, doses, treatment, plan, recommendation, or risk score. Do not supply ICD codes. This is not a signed diagnosis.`;

const PROHIBITED = /处方|用药|剂量|治疗方案|建议用药|risk score|prescribe/iu;

export interface OpenAiCompatibleDiagnosisCandidateGeneratorOptions {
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

export class OpenAiCompatibleDiagnosisCandidateGenerator implements DiagnosisCodeCandidateGenerator {
  private readonly fetchImplementation: typeof fetch;
  private readonly endpoint: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly options: OpenAiCompatibleDiagnosisCandidateGeneratorOptions,
  ) {
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.endpoint = options.endpoint.replace(/\/$/u, "");
    this.model = options.model ?? defaultOpenAiCompatibleModel(options.vendor);
    this.timeoutMs = options.timeoutMs ?? 20_000;
  }

  get runtimeProvider(): string {
    return this.options.vendor;
  }

  async generate(
    input: DiagnosisCandidateGeneratorInput,
  ): Promise<DiagnosisCandidateGeneratorResult> {
    const userContent = [
      `Subjective:\n${input.subjective || "(empty)"}`,
      `Objective:\n${input.objective || "(empty)"}`,
      input.facts.ageYears !== undefined
        ? `AgeYears: ${input.facts.ageYears}`
        : undefined,
      input.facts.gender ? `Gender: ${input.facts.gender}` : undefined,
      input.facts.vitals.length > 0
        ? `Vitals: ${JSON.stringify(input.facts.vitals)}`
        : undefined,
      "If a vital and the note disagree, keep both facts. Do not resolve the conflict.",
      "Return JSON only.",
    ]
      .filter(Boolean)
      .join("\n");
    const payload = await this.complete(input.correlationId, userContent);
    return {
      provider: this.options.vendor,
      model: this.model,
      promptVersion: diagnosisCandidatePromptVersion,
      payload,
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
      if (error instanceof AppError) throw error;
      throw new DiagnosisCandidateGeneratorError(
        "GENERATOR_UNAVAILABLE",
        true,
        "LLM_TRANSPORT",
      );
    }
    const messages = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ];
    let response: Response | undefined;
    for (const body of this.chatAttempts(messages)) {
      response = await this.postChat(correlationId, body);
      if (response.ok || response.status !== 400) break;
    }
    if (!response) {
      throw new DiagnosisCandidateGeneratorError(
        "GENERATOR_UNAVAILABLE",
        true,
        "LLM_TRANSPORT",
      );
    }
    if (!response.ok) {
      throw new DiagnosisCandidateGeneratorError(
        "GENERATOR_UNAVAILABLE",
        response.status >= 500,
        await llmHttpDetail(response),
      );
    }
    let body: ChatResponse;
    try {
      body = (await response.json()) as ChatResponse;
    } catch {
      throw new DiagnosisCandidateGeneratorError(
        "INVALID_OUTPUT",
        false,
        "LLM_BODY_NOT_JSON",
      );
    }
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new DiagnosisCandidateGeneratorError(
        "INVALID_OUTPUT",
        false,
        "LLM_EMPTY_CONTENT",
      );
    }
    let parsed: unknown;
    try {
      parsed = parseModelJson(content);
    } catch {
      throw new DiagnosisCandidateGeneratorError(
        "INVALID_OUTPUT",
        false,
        "LLM_CONTENT_NOT_JSON",
      );
    }
    if (PROHIBITED.test(JSON.stringify(parsed))) {
      throw new DiagnosisCandidateGeneratorError(
        "INVALID_OUTPUT",
        false,
        "LLM_PROHIBITED_OUTPUT",
      );
    }
    return parsed;
  }

  private chatAttempts(
    messages: Array<{ role: string; content: string }>,
  ): Record<string, unknown>[] {
    return buildOpenAiCompatibleChatAttempts({
      vendor: this.options.vendor,
      model: this.model,
      messages,
      maxTokens: 400,
    });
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
      if (error instanceof AppError) throw error;
      if (error instanceof DiagnosisCandidateGeneratorError) throw error;
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new DiagnosisCandidateGeneratorError(
          "GENERATOR_UNAVAILABLE",
          true,
          "LLM_TIMEOUT",
        );
      }
      throw new DiagnosisCandidateGeneratorError(
        "GENERATOR_UNAVAILABLE",
        true,
        "LLM_TRANSPORT",
      );
    }
  }
}

function parseModelJson(content: string): unknown {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(trimmed);
    if (fenced?.[1]) return JSON.parse(fenced[1].trim()) as unknown;
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    }
    throw new SyntaxError("LLM_CONTENT_NOT_JSON");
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
