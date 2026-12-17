import { type Prompt, askPrompt, lookupPrompt } from "./ai/prompts";
import { type Subject, assertHeadroom, consumeRateLimit, planOf, reserve, resolveSubject } from "./usage";
import { askSchema, lookupRequestSchema, parse, parseJsonBody } from "./validation";
import { costMicros, estimateInputTokens, streamClaude } from "./ai/claude";
import type { HttpRequest, Responder } from "./http";

import type { StreamEvent } from "./contract";
import { authenticate } from "./auth";
import { config } from "./config";
import { lookupSchema } from "./ai/schema";
import { toAppError } from "./errors";
import type { z } from "zod";

/** Output ceilings (thinking included). They bound worst-case spend per request. */
const MAX_TOKENS = { lookup: 4000, ask: 3000 };

interface Task {
  name: keyof typeof MAX_TOKENS;
  prompt: Prompt;
  schema?: z.ZodType;
}

/** Runs one metered Claude call and streams it to the client as NDJSON StreamEvents. */
const runTask = async (req: HttpRequest, res: Responder, subject: Subject, task: Task) => {
  await consumeRateLimit(subject);
  await assertHeadroom(subject);

  const maxTokens = MAX_TOKENS[task.name];
  const estimatedInput = estimateInputTokens(task.prompt);
  const worstCase = costMicros(estimatedInput, maxTokens);
  const reservation = await reserve(subject, worstCase);

  const sink = res.stream(200, "application/x-ndjson; charset=utf-8");
  const emit = (event: StreamEvent) => sink.write(`${JSON.stringify(event)}\n`);
  const started = Date.now();
  let usage: { inputTokens: number; outputTokens: number } | undefined;

  emit({ type: "start" });
  try {
    usage = await streamClaude(task.prompt, {
      maxTokens,
      signal: sink.signal,
      schema: task.schema,
      onText: (text) => emit({ type: "delta", text }),
    });
  } catch (error) {
    if (!sink.signal.aborted) {
      const { code, message } = toAppError(error);
      emit({ type: "error", code, message });
    }
  } finally {
    // Without a usage report (e.g. the call was cut off) assume the worst case.
    const cost = usage ? costMicros(usage.inputTokens, usage.outputTokens) : worstCase;
    await reservation.settle(cost).catch((error) => console.error("Failed to settle spend", error));
    emit({ type: "done" });
    console.info(
      JSON.stringify({
        msg: task.name,
        model: config.model,
        plan: planOf(subject),
        ms: Date.now() - started,
        ...usage,
        costMicros: cost,
      })
    );
    await sink.end();
  }
};

const subjectOf = async (req: HttpRequest) => {
  const user = await authenticate(req);
  return resolveSubject(user?.userId ?? null, req.sourceIp);
};

export const handleLookup = async (req: HttpRequest, res: Responder) => {
  const body = parse(lookupRequestSchema, parseJsonBody(req.body));
  const subject = await subjectOf(req);
  await runTask(req, res, subject, {
    name: "lookup",
    prompt: lookupPrompt(body.query, body),
    schema: lookupSchema,
  });
};

export const handleAsk = async (req: HttpRequest, res: Responder) => {
  const body = parse(askSchema, parseJsonBody(req.body));
  const subject = await subjectOf(req);
  await runTask(req, res, subject, {
    name: "ask",
    prompt: askPrompt(body.query, body.result, body.messages, body),
  });
};
