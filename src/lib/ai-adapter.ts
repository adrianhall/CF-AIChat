/**
 * AI adapter for streaming chat completions through Cloudflare AI Gateway.
 *
 * Uses a TransformStream to simultaneously:
 *  1. Pass SSE events through to the client response.
 *  2. Collect the full response text.
 *  3. After the stream ends, fetch authoritative billing data from the
 *     AI Gateway log and append a custom `event: usage` SSE event.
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
  /** AI-generated title, present only on the first message of a chat. */
  title?: string;
}

/** Returned by streamAIChat: a stream for the client and a promise for post-processing. */
export interface AIStreamResult {
  /** SSE ReadableStream to return as the HTTP response body. */
  stream: ReadableStream;
  /** Resolves with the full assistant content once the stream ends. */
  completion: Promise<AICompletionResult>;
}

/** Contextual identifiers attached to billing logs for correlation. */
export interface BillingContext {
  chatId: string;
  messageId: string;
}

/** The model to use for all AI calls (dynamic routing deferred to a later phase). */
export const HARDCODED_MODEL = "@cf/zai-org/glm-4.7-flash";

/** The model used specifically for generating chat titles. */
export const TITLE_MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";

/** System prompt for the title-generation call. */
export const TITLE_SYSTEM_PROMPT =
  "Generate a short, descriptive title (maximum 6 words) for a conversation that starts with the following message. Return ONLY the title text, nothing else. Do not wrap it in quotes.";

/** User prompt template for title generation. {{MESSAGE}} is replaced at runtime. */
export const TITLE_USER_PROMPT_TEMPLATE = "{{MESSAGE}}";

/** Optional config passed through to trigger title generation on the first message. */
export interface TitleConfig {
  userMessage: string;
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
 * Fetch billing data from the AI Gateway log.
 *
 * Uses `ai.aiGatewayLogId` (set after the most recent `ai.run()` call)
 * to retrieve the authoritative token counts and cost from AI Gateway.
 * Emits a structured log for every call to aid debugging of zero-cost issues.
 * Returns zeros on any failure so callers never reject.
 */
/** Delays for gateway log retry attempts (ms). */
const BILLING_RETRY_DELAYS = [300, 600];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchGatewayBilling(
  ai: Ai,
  gatewayName: string,
  ctx: BillingContext,
): Promise<{ tokensIn: number; tokensOut: number; cost: number }> {
  const zeros = { tokensIn: 0, tokensOut: 0, cost: 0 };

  const logId = ai.aiGatewayLogId;
  if (!logId) {
    console.log(
      JSON.stringify({
        event: "gateway_billing",
        chatId: ctx.chatId,
        messageId: ctx.messageId,
        gatewayLogId: null,
        status: "no_log_id",
        message:
          "[AI Billing] No gateway log ID available on AI instance; cannot fetch billing data",
      }),
    );
    return zeros;
  }

  const gateway = ai.gateway(gatewayName);
  let lastError: unknown;

  // The gateway log may not be queryable immediately after the stream ends.
  // Retry with short delays to handle this propagation lag.
  for (let attempt = 0; attempt <= BILLING_RETRY_DELAYS.length; attempt++) {
    if (attempt > 0) {
      await delay(BILLING_RETRY_DELAYS[attempt - 1]);
    }

    try {
      const log = await gateway.getLog(logId);

      const result = {
        tokensIn: log.tokens_in ?? 0,
        tokensOut: log.tokens_out ?? 0,
        cost: log.cost ?? 0,
      };

      const allZero = result.tokensIn === 0 && result.tokensOut === 0 && result.cost === 0;

      console.log(
        JSON.stringify({
          event: "gateway_billing",
          chatId: ctx.chatId,
          messageId: ctx.messageId,
          gatewayLogId: logId,
          model: log.model,
          provider: log.provider,
          cached: log.cached,
          tokensIn: log.tokens_in,
          tokensOut: log.tokens_out,
          cost: log.cost,
          duration: log.duration,
          status: "ok",
          attempt,
          ...(allZero && { allZero: true, rawLog: JSON.parse(JSON.stringify(log)) }),
          message: `[AI Billing] Billing attempt ${attempt}: in: ${log.tokens_in}, out: ${log.tokens_out}, cost $${log.cost}`,
        }),
      );

      return result;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);

      // Only retry on "not found" — other errors are unlikely to resolve
      if (!msg.toLowerCase().includes("not found")) {
        console.log(
          JSON.stringify({
            event: "gateway_billing",
            chatId: ctx.chatId,
            messageId: ctx.messageId,
            gatewayLogId: logId,
            status: "error",
            error: msg,
            attempt,
            message: `[AI Billing] Error fetching gateway log (not retrying): ${msg}`,
          }),
        );
        return zeros;
      }
    }
  }

  // All retries exhausted
  console.log(
    JSON.stringify({
      event: "gateway_billing",
      chatId: ctx.chatId,
      messageId: ctx.messageId,
      gatewayLogId: logId,
      status: "error",
      error: lastError instanceof Error ? lastError.message : String(lastError),
      attempt: BILLING_RETRY_DELAYS.length,
      retriesExhausted: true,
      message: `[AI Billing] Failed to fetch gateway log after ${BILLING_RETRY_DELAYS.length} attempts`,
    }),
  );
  return zeros;
}

/**
 * Generate a concise chat title using a fast AI model.
 *
 * Calls the title model with a system + user prompt derived from the first
 * user message, fetches billing, and returns the cleaned title with cost data.
 * Returns a fallback title on any failure so callers never reject.
 */
export async function generateTitle(
  ai: Ai,
  gatewayName: string,
  userMessage: string,
  ctx: BillingContext,
): Promise<{ title: string; tokensIn: number; tokensOut: number; cost: number }> {
  const fallback = { title: "New Chat", tokensIn: 0, tokensOut: 0, cost: 0 };

  try {
    const messages: ChatMessage[] = [
      { role: "system", content: TITLE_SYSTEM_PROMPT },
      { role: "user", content: TITLE_USER_PROMPT_TEMPLATE.replace("{{MESSAGE}}", userMessage) },
    ];

    const result = (await ai.run(
      TITLE_MODEL as Parameters<typeof ai.run>[0],
      { messages, stream: false },
      { gateway: { id: gatewayName } },
    )) as unknown as { response: string };

    const raw = (result?.response ?? "").trim().replace(/^["']|["']$/g, "");
    const title = raw || "New Chat";

    const billing = await fetchGatewayBilling(ai, gatewayName, ctx);

    console.log(
      JSON.stringify({
        event: "title_generated",
        chatId: ctx.chatId,
        title,
        tokensIn: billing.tokensIn,
        tokensOut: billing.tokensOut,
        cost: billing.cost,
      }),
    );

    return { title, ...billing };
  } catch (err) {
    console.log(
      JSON.stringify({
        event: "title_generation_error",
        chatId: ctx.chatId,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return fallback;
  }
}

/**
 * Create a TransformStream that passes SSE events through to the client
 * while collecting the response text. After the upstream ends, it fetches
 * billing data from the AI Gateway log and appends a custom `event: usage`
 * SSE event with the authoritative token counts and cost.
 *
 * @param ai           The Workers AI binding (needed for gateway log access)
 * @param gatewayName  AI Gateway name
 * @param ctx          Billing context for structured logging
 * @param titleConfig  When provided, generates a title after the main stream ends
 * @returns The transform stream and a promise that resolves with the full result.
 */
export function createUsageTransformStream(
  ai: Ai,
  gatewayName: string,
  ctx: BillingContext,
  titleConfig?: TitleConfig,
): {
  transform: TransformStream<Uint8Array, Uint8Array>;
  completion: Promise<AICompletionResult>;
} {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let content = "";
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

      // Parse for content
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) content += extractDeltaContent(trimmed);
      }
    },

    async flush(controller) {
      try {
        // Process any remaining buffered data
        if (buffer.trim()) {
          content += extractDeltaContent(buffer.trim());
        }

        // Fetch authoritative billing data from AI Gateway
        let { tokensIn, tokensOut, cost } = await fetchGatewayBilling(ai, gatewayName, ctx);

        // Generate a title on the first message and aggregate its cost
        let title: string | undefined;
        if (titleConfig) {
          const titleResult = await generateTitle(ai, gatewayName, titleConfig.userMessage, ctx);
          title = titleResult.title;
          tokensIn += titleResult.tokensIn;
          tokensOut += titleResult.tokensOut;
          cost += titleResult.cost;
        }

        // Append custom usage metadata event after the AI stream ends
        const metadata = JSON.stringify({
          tokensIn,
          tokensOut,
          cost,
          ...(title ? { title } : {}),
        });
        const usageEvent = `event: usage\ndata: ${metadata}\n\n`;
        controller.enqueue(encoder.encode(usageEvent));

        resolveCompletion({ content, tokensIn, tokensOut, cost, title });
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
 * @param ctx         Billing context (chatId + messageId) for structured logging
 * @param titleConfig When provided, generates a title after the main stream ends
 * @returns SSE stream for the client + completion promise for post-processing
 */
export async function streamAIChat(
  ai: Ai,
  gatewayName: string,
  _model: string,
  messages: ChatMessage[],
  ctx: BillingContext,
  titleConfig?: TitleConfig,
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

  const { transform, completion: rawCompletion } = createUsageTransformStream(
    ai,
    gatewayName,
    ctx,
    titleConfig,
  );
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
