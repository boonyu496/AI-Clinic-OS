import type { LlmVendor } from "../../domain/scribe-runtime-policy.js";

export function defaultOpenAiCompatibleModel(vendor: LlmVendor): string {
  return vendor === "DEEPSEEK" ? "deepseek-chat" : "gpt-compatible";
}

/** Only DeepSeek has a documented default fallback. Other vendors use the assigned model. */
export function vendorFallbackChatModel(vendor: LlmVendor): string | undefined {
  return vendor === "DEEPSEEK" ? "deepseek-chat" : undefined;
}

export function buildOpenAiCompatibleChatAttempts(input: {
  vendor: LlmVendor;
  model: string;
  messages: Array<{ role: string; content: string }>;
  maxTokens?: number;
}): Record<string, unknown>[] {
  const maxTokens = input.maxTokens ?? 400;
  const jsonObject = { type: "json_object" };
  const attempts: Record<string, unknown>[] = [
    {
      model: input.model,
      messages: input.messages,
      temperature: 0.1,
      max_tokens: maxTokens,
      response_format: jsonObject,
    },
  ];
  if (input.vendor === "DEEPSEEK" && /reasoner/i.test(input.model)) {
    attempts.unshift({
      model: input.model,
      messages: input.messages,
      temperature: 0.1,
      max_tokens: maxTokens,
      response_format: jsonObject,
      thinking: { type: "disabled" },
    });
  }
  attempts.push({
    model: input.model,
    temperature: 0.1,
    messages: input.messages,
  });
  attempts.push({
    model: input.model,
    messages: input.messages,
  });
  const fallback = vendorFallbackChatModel(input.vendor);
  if (fallback && input.model !== fallback) {
    attempts.push({
      model: fallback,
      messages: input.messages,
    });
  }
  return attempts;
}
