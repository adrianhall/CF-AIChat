/**
 * AI adapter for streaming chat completions through Cloudflare AI Gateway.
 *
 * Uses a TransformStream to simultaneously:
 *  1. Pass SSE events through to the client response.
 *  2. Collect the full response text and usage data (tokens, cost).
 *  3. Append a custom `event: usage` SSE event with billing metadata.
 */

/** A message in the conversation history. */
export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

/** Result available after the AI stream completes. */
export interface AICompletionResult {
  content: string;
  tokensIn: number;
  tokensOut: number;
  cost: number;
}

/** Returned by streamAIChat: a stream for the client and a promise for post-processing. */
export interface AIStreamResult {
  /** SSE ReadableStream to return as the HTTP response body. */
  stream: ReadableStream;
  /** Resolves with the full assistant content once the stream ends. */
  completion: Promise<AICompletionResult>;
}

/** The model to use for all AI calls (dynamic routing deferred to a later phase). */
export const HARDCODED_MODEL = "@cf/zai-org/glm-4.7-flash";

/** Usage data extracted from SSE events. */
export interface SSEUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

/**
 * Per-token cost (USD) for Workers AI models.
 * Workers AI charges per "neuron" which maps roughly 1:1 to tokens.
 * Prices sourced from https://developers.cloudflare.com/workers-ai/platform/pricing/
 */
export const MODEL_COSTS: Record<string, { perTokenIn: number; perTokenOut: number }> = {
  "@cf/zai-org/glm-4.7-flash": { perTokenIn: 0.011e-6, perTokenOut: 0.011e-6 },
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { perTokenIn: 0.011e-6, perTokenOut: 0.011e-6 },
  "@cf/openai/gpt-oss-120b": { perTokenIn: 0.011e-6, perTokenOut: 0.011e-6 },
};

const DEFAULT_COST = { perTokenIn: 0.011e-6, perTokenOut: 0.011e-6 };

/** Calculate cost in USD from token counts and model pricing. */
export function calculateCost(model: string, tokensIn: number, tokensOut: number): number {
  const pricing = MODEL_COSTS[model] ?? DEFAULT_COST;
  return tokensIn * pricing.perTokenIn + tokensOut * pricing.perTokenOut;
}

/**
 * Extract delta content from a single SSE data line.
 * Returns the content string, or empty string for non-content lines.
 */
function extractDeltaContent(line: string): string {
  if (!line.startsWith("data: ")) return "";
  const payload = line.slice("data: ".length).trim();
  if (payload === "[DONE]") return "";
  try {
    const parsed = JSON.parse(payload);
    return parsed?.choices?.[0]?.delta?.content ?? "";
  } catch {
    return "";
  }
}

/**
 * Extract usage data from a single SSE data line.
 * Returns the usage object if present, or null.
 */
function extractUsage(line: string): SSEUsage | null {
  if (!line.startsWith("data: ")) return null;
  const payload = line.slice("data: ".length).trim();
  if (payload === "[DONE]") return null;
  try {
    const parsed = JSON.parse(payload);
    if (parsed?.usage) {
      return {
        prompt_tokens: parsed.usage.prompt_tokens ?? 0,
        completion_tokens: parsed.usage.completion_tokens ?? 0,
        total_tokens: parsed.usage.total_tokens ?? 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Process buffered lines: extract delta content and usage, updating
 * the mutable accumulators.
 */
function processLines(lines: string[], state: { content: string; usage: SSEUsage | null }): void {
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    state.content += extractDeltaContent(trimmed);
    const usage = extractUsage(trimmed);
    if (usage) state.usage = usage;
  }
}

/**
 * Create a TransformStream that passes SSE events through to the client
 * while collecting content and usage data. After the upstream ends, it
 * appends a custom `event: usage` SSE event with billing metadata.
 *
 * @param model  The model name (for cost calculation)
 * @returns The transform stream and a promise that resolves with the full result.
 */
export function createUsageTransformStream(model: string): {
  transform: TransformStream<Uint8Array, Uint8Array>;
  completion: Promise<AICompletionResult>;
} {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  const state = { content: "", usage: null as SSEUsage | null };
  let buffer = "";

  let resolveCompletion!: (result: AICompletionResult) => void;
  let rejectCompletion!: (err: unknown) => void;
  const completion = new Promise<AICompletionResult>((resolve, reject) => {
    resolveCompletion = resolve;
    rejectCompletion = reject;
  });

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      // Pass the original chunk through to the client unchanged
      controller.enqueue(chunk);

      // Parse for content and usage
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      processLines(lines, state);
    },

    flush(controller) {
      try {
        // Process any remaining buffered data
        if (buffer.trim()) {
          processLines([buffer], state);
        }

        const tokensIn = state.usage?.prompt_tokens ?? 0;
        const tokensOut = state.usage?.completion_tokens ?? 0;
        const cost = calculateCost(model, tokensIn, tokensOut);

        // Append custom usage metadata event after the AI stream ends
        const metadata = JSON.stringify({ tokensIn, tokensOut, cost });
        const usageEvent = `event: usage\ndata: ${metadata}\n\n`;
        controller.enqueue(encoder.encode(usageEvent));

        resolveCompletion({ content: state.content, tokensIn, tokensOut, cost });
      } catch (err) {
        rejectCompletion(err);
      }
    },
  });

  return { transform, completion };
}

/**
 * Consume an SSE ReadableStream, parsing delta content chunks and
 * accumulating the full assistant response text.
 */
export async function collectSSEContent(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // Split on newlines; last element may be an incomplete line
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) content += extractDeltaContent(trimmed);
      }
    }

    // Flush any remaining content in the buffer
    const trimmed = buffer.trim();
    if (trimmed) content += extractDeltaContent(trimmed);
  } finally {
    reader.releaseLock();
  }

  return content;
}

/**
 * Stream a chat completion through Cloudflare AI Gateway.
 *
 * @param ai          The Workers AI binding (env.AI)
 * @param gatewayName AI Gateway name (env.AI_GATEWAY_NAME)
 * @param _model      Requested model (ignored; hardcoded for this phase)
 * @param messages    Full conversation history
 * @returns SSE stream for the client + completion promise for post-processing
 */
export async function streamAIChat(
  ai: Ai,
  gatewayName: string,
  _model: string,
  messages: ChatMessage[],
): Promise<AIStreamResult> {
  console.log(
    `[AI] Calling ${HARDCODED_MODEL} via gateway "${gatewayName}" with ${messages.length} messages`,
  );

  // ai.run() with stream:true returns a ReadableStream, but the overloaded
  // type signature resolves to a union — cast through unknown.
  const aiStream = (await ai.run(
    HARDCODED_MODEL as Parameters<typeof ai.run>[0],
    { messages, stream: true },
    { gateway: { id: gatewayName } },
  )) as unknown as ReadableStream<Uint8Array>;

  const { transform, completion: rawCompletion } = createUsageTransformStream(HARDCODED_MODEL);
  const clientStream = aiStream.pipeThrough(transform);

  const completion = rawCompletion.then((result) => {
    console.log(
      `[AI] Completed — ${result.content.length} chars, ` +
        `${result.tokensIn} tokens in, ${result.tokensOut} tokens out, ` +
        `$${result.cost.toFixed(8)} cost`,
    );
    return result;
  });

  return { stream: clientStream, completion };
}
