import {
  aiDraftCandidateSchema,
  containsProhibitedAiFields,
} from "../../domain/ai-draft.js";
import {
  AiProviderFailure,
  type AiProvider,
  type GenerateStructuredAiDraftInput,
  type GeneratedStructuredAiDraft,
} from "../../ports/ai-provider.js";

const SYSTEM_PROMPT = `You are a clinical note fact-organizing assistant for synthetic test data only. Return exactly one JSON object and no markdown. The exact allowed keys are schemaVersion, subjective, objective, and limitations. schemaVersion must be the string "ai-note-draft-v1". subjective must be one plain JSON string or null, never an object or array. objective must be one plain JSON string or null, never an object or array. limitations must be an array of short plain strings. Only restate facts explicitly provided in the input. Use null when a fact is not provided; for example, if no examination is supplied, set objective to null. Do not diagnose, assess, prescribe, mention medications, doses, treatment, plan, recommendation, or risk score. Do not add any field beyond the required schema.`;

interface DeepSeekChoice {
  finish_reason?: string | null;
  message?: { content?: string | null };
}

interface DeepSeekResponse {
  choices?: DeepSeekChoice[];
}

export interface DeepSeekProviderAdapterOptions {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  fetchImplementation?: typeof fetch;
}

export function deepSeekChatCompletionsUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/u, "");
  if (normalized.endsWith("/chat/completions")) {
    return normalized;
  }
  return `${normalized}/chat/completions`;
}

export class DeepSeekProviderAdapter implements AiProvider {
  private readonly fetchImplementation: typeof fetch;

  constructor(private readonly options: DeepSeekProviderAdapterOptions) {
    this.fetchImplementation = options.fetchImplementation ?? fetch;
  }

  async generateStructuredDraft(
    input: GenerateStructuredAiDraftInput,
  ): Promise<GeneratedStructuredAiDraft> {
    const startedAt = performance.now();
    let response: Response;
    try {
      response = await this.fetchImplementation(
        deepSeekChatCompletionsUrl(this.options.baseUrl),
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            "Content-Type": "application/json",
            "X-Client-Request-Id": input.runId,
          },
          body: JSON.stringify({
            model: input.model,
            temperature: 0,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              {
                role: "user",
                content: `Synthetic test narrative:\n${input.syntheticNarrative}\nReturn JSON only.`,
              },
            ],
          }),
          signal: AbortSignal.timeout(this.options.timeoutMs),
        },
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new AiProviderFailure("TIMEOUT", true, "AI Provider 请求超时。");
      }
      throw new AiProviderFailure(
        "PROVIDER_UNAVAILABLE",
        true,
        "AI Provider 暂时不可用。",
      );
    }

    if (response.status === 429) {
      throw new AiProviderFailure(
        "RATE_LIMITED",
        true,
        "AI Provider 当前限流。",
      );
    }
    if (!response.ok) {
      throw new AiProviderFailure(
        "PROVIDER_UNAVAILABLE",
        response.status >= 500,
        "AI Provider 返回不可用响应。",
      );
    }

    let payload: DeepSeekResponse;
    try {
      payload = (await response.json()) as DeepSeekResponse;
    } catch {
      throw new AiProviderFailure(
        "INVALID_OUTPUT",
        false,
        "AI Provider 未返回有效 JSON。",
      );
    }

    const choice = payload.choices?.[0];
    const content = choice?.message?.content;
    if (choice?.finish_reason !== "stop" || typeof content !== "string") {
      throw new AiProviderFailure(
        "INVALID_OUTPUT",
        false,
        "AI Provider 输出不完整或不可用。",
      );
    }

    let candidatePayload: unknown;
    try {
      candidatePayload = JSON.parse(content);
    } catch {
      throw new AiProviderFailure(
        "INVALID_OUTPUT",
        false,
        "AI Provider 输出不是有效的候选 JSON。",
      );
    }
    if (containsProhibitedAiFields(candidatePayload)) {
      throw new AiProviderFailure(
        "INVALID_OUTPUT",
        false,
        "AI Provider 输出包含禁止字段。",
      );
    }

    const parsed = aiDraftCandidateSchema.safeParse(candidatePayload);
    if (!parsed.success) {
      throw new AiProviderFailure(
        "INVALID_OUTPUT",
        false,
        "AI Provider 输出不符合候选结构。",
      );
    }

    return {
      candidate: parsed.data,
      responseHashMaterial: content,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  }
}
