/**
 * AI adapter for streaming chat completions through Cloudflare AI Gateway.
 *
 * Provides a clean interface for calling Workers AI models, returning both
 * a passthrough SSE stream (for the client) and a completion promise (for
 * server-side content collection and persistence).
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

  const [clientStream, collectorStream] = aiStream.tee();

  const completion = collectSSEContent(collectorStream).then((content) => {
    console.log(`[AI] Completed — ${content.length} chars collected`);
    return {
      content,
      tokensIn: 0,
      tokensOut: 0,
      cost: 0,
    };
  });

  return { stream: clientStream, completion };
}
