export interface SSEStreamOptions {
  messageId: string;
  model: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  cost: number;
}

interface ChunkData {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: { content?: string };
    finish_reason: string | null;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  cost?: number;
}

function formatSSEEvent(data: ChunkData | string): string {
  if (typeof data === "string") {
    return `data: ${data}\n\n`;
  }
  return `data: ${JSON.stringify(data)}\n\n`;
}

function buildChunk(
  messageId: string,
  model: string,
  created: number,
  delta: { content?: string },
  finishReason: string | null,
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number },
  cost?: number,
): ChunkData {
  const chunk: ChunkData = {
    id: messageId,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
  if (usage) chunk.usage = usage;
  if (cost !== undefined) chunk.cost = cost;
  return chunk;
}

/**
 * Create a ReadableStream that emits OpenAI-compatible SSE events.
 * Words are streamed one at a time with ~50ms delays.
 */
export function createSSEStream(opts: SSEStreamOptions): ReadableStream {
  const { messageId, model, content, promptTokens, completionTokens, cost } = opts;
  const words = content.split(/\s+/).filter(Boolean);
  const created = Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      // Stream each word as a token
      for (let i = 0; i < words.length; i++) {
        const word = i === 0 ? words[i] : " " + words[i];
        const chunk = buildChunk(messageId, model, created, { content: word }, null);
        controller.enqueue(encoder.encode(formatSSEEvent(chunk)));
        // Delay between tokens
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      // Final chunk with finish_reason and usage
      const finalChunk = buildChunk(
        messageId,
        model,
        created,
        {},
        "stop",
        {
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: promptTokens + completionTokens,
        },
        cost,
      );
      controller.enqueue(encoder.encode(formatSSEEvent(finalChunk)));

      // Done sentinel
      controller.enqueue(encoder.encode(formatSSEEvent("[DONE]")));

      controller.close();
    },
  });
}
