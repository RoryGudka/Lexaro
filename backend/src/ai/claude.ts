import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "../errors";
import type { Prompt } from "./prompts";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "../config";
import { getSecrets } from "../secrets";
import type { z } from "zod";

/** USD per 1M tokens: [input, output]. Unknown models are priced like Opus to stay conservative. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** Models that support server-side refusal fallbacks. */
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"]);

const price = () => PRICES[config.model] ?? [4, 20];

/** Cost in micro-dollars. Prices are $/1M tokens, which is exactly µ$/token. */
export const costMicros = (inputTokens: number, outputTokens: number) => {
  const [input, output] = price();
  return Math.ceil(inputTokens * input + outputTokens * output);
};

/** Conservative token estimate: CJK text is close to one token per character. */
export const estimateInputTokens = (prompt: Prompt) => {
  const chars = prompt.system.length + prompt.messages.reduce((sum, m) => sum + m.content.length, 0);
  return Math.ceil(chars / 2) + 600; // + schema and message overhead
};

let client: { key: string; instance: Anthropic } | undefined;

const getClient = async () => {
  const { ANTHROPIC_API_KEY } = await getSecrets();
  if (!ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is not configured");
    throw new AppError("UPSTREAM", "Uni-Dictionary isn't available right now. Please try again later.");
  }
  if (client?.key !== ANTHROPIC_API_KEY) {
    client = { key: ANTHROPIC_API_KEY, instance: new Anthropic({ apiKey: ANTHROPIC_API_KEY, maxRetries: 1 }) };
  }
  return client.instance;
};

const upstreamError = (error: unknown): AppError => {
  if (error instanceof AppError) return error;
  if (error instanceof Anthropic.RateLimitError) {
    return new AppError("UPSTREAM", "Claude is very busy right now. Please try again in a moment.");
  }
  if (error instanceof Anthropic.APIError) {
    console.warn("Claude API error", { status: error.status, message: error.message });
    return new AppError("UPSTREAM", "Claude couldn't answer just now. Please try again.");
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AppError("UPSTREAM", "Couldn't reach Claude. Please try again.");
  }
  return new AppError("INTERNAL", "Something went wrong. Please try again.");
};

export interface CompletionOptions {
  maxTokens: number;
  signal: AbortSignal;
  /** Constrain the output to JSON matching this schema. */
  schema?: z.ZodType;
  onText(text: string): void;
}

export interface CompletionUsage {
  inputTokens: number;
  outputTokens: number;
}

/** Streams one Claude response, calling onText for each text chunk. Resolves with token usage. */
export const streamClaude = async (
  prompt: Prompt,
  { maxTokens, signal, schema, onText }: CompletionOptions
): Promise<CompletionUsage> => {
  const anthropic = await getClient();
  const useFallbacks = FALLBACK_MODELS.has(config.model);

  try {
    const stream = anthropic.beta.messages.stream(
      {
        model: config.model,
        max_tokens: maxTokens,
        system: prompt.system,
        messages: prompt.messages,
        // Dictionary lookups are latency-sensitive and don't need deep reasoning.
        output_config: {
          effort: "low",
          ...(schema ? { format: betaZodOutputFormat(schema) } : {}),
        },
        ...(useFallbacks
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      },
      { signal }
    );

    stream.on("text", (text) => onText(text));
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") {
      throw new AppError("UPSTREAM", "Claude declined to answer that. Try rephrasing your search.");
    }
    if (message.stop_reason === "max_tokens") {
      throw new AppError("UPSTREAM", "That answer was too long to finish. Try a shorter search.");
    }
    const usage = message.usage;
    return {
      inputTokens:
        usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
      outputTokens: usage.output_tokens,
    };
  } catch (error) {
    if (signal.aborted) throw error;
    throw upstreamError(error);
  }
};
