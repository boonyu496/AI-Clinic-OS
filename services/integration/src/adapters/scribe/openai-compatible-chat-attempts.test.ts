import { describe, expect, it } from "vitest";
import { buildOpenAiCompatibleChatAttempts } from "./openai-compatible-chat-attempts.js";

const messages = [{ role: "user", content: "Return JSON only." }];

describe("buildOpenAiCompatibleChatAttempts", () => {
  it("falls back to deepseek-chat only for DeepSeek custom models", () => {
    const deepseek = buildOpenAiCompatibleChatAttempts({
      vendor: "DEEPSEEK",
      model: "deepseek-v4-flash",
      messages,
    });
    expect(deepseek.map((attempt) => attempt.model)).toEqual([
      "deepseek-v4-flash",
      "deepseek-v4-flash",
      "deepseek-v4-flash",
      "deepseek-chat",
    ]);
    expect(deepseek[0]).toMatchObject({
      response_format: { type: "json_object" },
    });
    expect(deepseek.at(-1)).not.toHaveProperty("thinking");
  });

  it("does not invent a gpt-compatible fallback for another domestic vendor", () => {
    const qwen = buildOpenAiCompatibleChatAttempts({
      vendor: "OPENAI_COMPATIBLE",
      model: "qwen-plus",
      messages,
    });
    expect(qwen.map((attempt) => attempt.model)).toEqual([
      "qwen-plus",
      "qwen-plus",
      "qwen-plus",
    ]);
    expect(qwen.some((attempt) => attempt.model === "gpt-compatible")).toBe(
      false,
    );
    expect(qwen.some((attempt) => "thinking" in attempt)).toBe(false);
  });
});
