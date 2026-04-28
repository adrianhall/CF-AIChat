import { describe, it, expect, vi } from "vitest";
import {
  collectSSEContent,
  streamAIChat,
  createUsageTransformStream,
  calculateCost,
  MODEL_COSTS,
  HARDCODED_MODEL,
  type ChatMessage,
} from "../../../src/lib/ai-adapter";

/** Helper: create a ReadableStream from raw text chunks. */
function makeStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

/** Helper: build an SSE data line from a delta content string (no usage). */
function deltaLine(content: string): string {
  return `data: ${JSON.stringify({
    id: "test-id",
    object: "chat.completion.chunk",
    created: 1700000000,
    model: HARDCODED_MODEL,
    choices: [{ index: 0, delta: { content }, finish_reason: null }],
  })}\n\n`;
}

/**
 * Helper: build an SSE data line with delta content AND usage data,
 * matching the real Workers AI format discovered in the research spike.
 */
function deltaLineWithUsage(
  content: string,
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number },
): string {
  return `data: ${JSON.stringify({
    id: "test-id",
    object: "chat.completion.chunk",
    created: 1700000000,
    model: HARDCODED_MODEL,
    choices: [{ index: 0, delta: { content }, finish_reason: null }],
    usage,
  })}\n\n`;
}

/** Helper: build a final SSE chunk with finish_reason and usage. */
function finalChunkWithUsage(
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number },
): string {
  return `data: ${JSON.stringify({
    id: "test-id",
    object: "chat.completion.chunk",
    created: 1700000000,
    model: HARDCODED_MODEL,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    usage,
  })}\n\n`;
}

/** Helper: build a [DONE] SSE sentinel. */
const DONE_LINE = "data: [DONE]\n\n";

/** Helper: consume a ReadableStream and return full text. */
async function drainStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
  }
  return text;
}

describe("ai-adapter", () => {
  describe("collectSSEContent", () => {
    it("accumulates delta content from SSE events", async () => {
      const stream = makeStream([deltaLine("Hello"), deltaLine(", "), deltaLine("world!")]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("Hello, world!");
    });

    it("handles [DONE] sentinel without adding content", async () => {
      const stream = makeStream([deltaLine("Hi"), DONE_LINE]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("Hi");
    });

    it("returns empty string for empty stream", async () => {
      const stream = makeStream([]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("");
    });

    it("returns empty string for stream with only [DONE]", async () => {
      const stream = makeStream([DONE_LINE]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("");
    });

    it("handles partial line buffering across chunk boundaries", async () => {
      // Split a single SSE event across two chunks
      const fullLine = deltaLine("buffered");
      const midpoint = Math.floor(fullLine.length / 2);
      const stream = makeStream([fullLine.slice(0, midpoint), fullLine.slice(midpoint)]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("buffered");
    });

    it("skips non-data lines", async () => {
      const stream = makeStream([
        "event: message\n",
        deltaLine("kept"),
        ": this is a comment\n\n",
      ]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("kept");
    });

    it("skips malformed JSON in data lines", async () => {
      const stream = makeStream([
        "data: {not valid json}\n\n",
        deltaLine("valid"),
      ]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("valid");
    });

    it("skips data lines with no delta content", async () => {
      // Final chunk with finish_reason but no content
      const finalChunk = `data: ${JSON.stringify({
        id: "test-id",
        object: "chat.completion.chunk",
        created: 1700000000,
        model: HARDCODED_MODEL,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      })}\n\n`;

      const stream = makeStream([deltaLine("text"), finalChunk, DONE_LINE]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("text");
    });

    it("handles multiple events in a single chunk", async () => {
      const combined = deltaLine("one") + deltaLine("two") + deltaLine("three");
      const stream = makeStream([combined]);

      const result = await collectSSEContent(stream);
      expect(result).toBe("onetwothree");
    });

    it("handles content remaining in buffer after stream ends", async () => {
      // Send a line without a trailing newline — it stays in the buffer
      const encoder = new TextEncoder();
      const line = `data: ${JSON.stringify({
        id: "test",
        object: "chat.completion.chunk",
        created: 1700000000,
        model: HARDCODED_MODEL,
        choices: [{ index: 0, delta: { content: "tail" }, finish_reason: null }],
      })}`;

      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(line));
          controller.close();
        },
      });

      const result = await collectSSEContent(stream);
      expect(result).toBe("tail");
    });
  });

  describe("calculateCost", () => {
    it("returns cost based on model pricing table", () => {
      const cost = calculateCost(HARDCODED_MODEL, 100, 200);
      const pricing = MODEL_COSTS[HARDCODED_MODEL]!;
      const expected = 100 * pricing.perTokenIn + 200 * pricing.perTokenOut;
      expect(cost).toBeCloseTo(expected, 12);
    });

    it("uses default pricing for unknown models", () => {
      const cost = calculateCost("unknown/model", 100, 200);
      expect(cost).toBeGreaterThan(0);
    });

    it("returns 0 for zero tokens", () => {
      expect(calculateCost(HARDCODED_MODEL, 0, 0)).toBe(0);
    });
  });

  describe("createUsageTransformStream", () => {
    it("passes through SSE events unchanged", async () => {
      const input = makeStream([deltaLine("hello"), DONE_LINE]);
      const { transform } = createUsageTransformStream(HARDCODED_MODEL);

      const output = await drainStream(input.pipeThrough(transform));

      // Original events should be present
      expect(output).toContain('"delta":{"content":"hello"}');
      expect(output).toContain("[DONE]");
    });

    it("appends usage metadata event at the end", async () => {
      const input = makeStream([
        deltaLineWithUsage("hi", { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }),
        DONE_LINE,
      ]);
      const { transform } = createUsageTransformStream(HARDCODED_MODEL);

      const output = await drainStream(input.pipeThrough(transform));

      // Should contain the custom usage event
      expect(output).toContain("event: usage");
      expect(output).toContain('"tokensIn":10');
      expect(output).toContain('"tokensOut":5');
      expect(output).toContain('"cost":');
    });

    it("extracts usage from SSE events into completion", async () => {
      const usage = { prompt_tokens: 131, completion_tokens: 772, total_tokens: 903 };
      const input = makeStream([
        deltaLineWithUsage("Hello", { prompt_tokens: 131, completion_tokens: 10, total_tokens: 141 }),
        deltaLineWithUsage(" world", usage),
        DONE_LINE,
      ]);
      const { transform, completion } = createUsageTransformStream(HARDCODED_MODEL);

      await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.content).toBe("Hello world");
      // Should use the LAST usage data (most complete)
      expect(result.tokensIn).toBe(131);
      expect(result.tokensOut).toBe(772);
      expect(result.cost).toBeGreaterThan(0);
    });

    it("resolves completion with zero tokens when no usage in stream", async () => {
      const input = makeStream([deltaLine("text"), DONE_LINE]);
      const { transform, completion } = createUsageTransformStream(HARDCODED_MODEL);

      await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.content).toBe("text");
      expect(result.tokensIn).toBe(0);
      expect(result.tokensOut).toBe(0);
      expect(result.cost).toBe(0);
    });

    it("handles final chunk with finish_reason and usage", async () => {
      const usage = { prompt_tokens: 50, completion_tokens: 100, total_tokens: 150 };
      const input = makeStream([
        deltaLine("content"),
        finalChunkWithUsage(usage),
        DONE_LINE,
      ]);
      const { transform, completion } = createUsageTransformStream(HARDCODED_MODEL);

      await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.tokensIn).toBe(50);
      expect(result.tokensOut).toBe(100);
    });

    it("handles partial line buffering across chunk boundaries", async () => {
      const fullLine = deltaLineWithUsage("buffered", {
        prompt_tokens: 20,
        completion_tokens: 30,
        total_tokens: 50,
      });
      const midpoint = Math.floor(fullLine.length / 2);
      const input = makeStream([
        fullLine.slice(0, midpoint),
        fullLine.slice(midpoint),
        DONE_LINE,
      ]);
      const { transform, completion } = createUsageTransformStream(HARDCODED_MODEL);

      await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.content).toBe("buffered");
      expect(result.tokensIn).toBe(20);
      expect(result.tokensOut).toBe(30);
    });
  });

  describe("streamAIChat", () => {
    function createMockAI(stream: ReadableStream<Uint8Array>) {
      return { run: vi.fn().mockResolvedValue(stream) } as unknown as Ai;
    }

    const sampleMessages: ChatMessage[] = [
      { role: "user", content: "Hello" },
    ];

    it("calls ai.run with hardcoded model regardless of requested model", async () => {
      const fakeStream = makeStream([deltaLine("hi"), DONE_LINE]);
      const mockAI = createMockAI(fakeStream);

      await streamAIChat(mockAI, "test-gw", "dynamic/fast", sampleMessages);

      expect(mockAI.run).toHaveBeenCalledWith(
        HARDCODED_MODEL,
        { messages: sampleMessages, stream: true },
        { gateway: { id: "test-gw" } },
      );
    });

    it("passes gateway name to ai.run options", async () => {
      const fakeStream = makeStream([deltaLine("hi"), DONE_LINE]);
      const mockAI = createMockAI(fakeStream);

      await streamAIChat(mockAI, "my-gateway", "dynamic/normal", sampleMessages);

      const callArgs = vi.mocked(mockAI.run).mock.calls[0];
      expect(callArgs[2]).toEqual({ gateway: { id: "my-gateway" } });
    });

    it("returns a readable stream for the client", async () => {
      const fakeStream = makeStream([deltaLine("response"), DONE_LINE]);
      const mockAI = createMockAI(fakeStream);

      const { stream } = await streamAIChat(mockAI, "gw", "dynamic/fast", sampleMessages);

      expect(stream).toBeInstanceOf(ReadableStream);

      const text = await drainStream(stream);
      expect(text).toContain("response");
      expect(text).toContain("[DONE]");
      // Should also contain the injected usage event
      expect(text).toContain("event: usage");
    });

    it("completion resolves with accumulated content", async () => {
      const fakeStream = makeStream([
        deltaLine("Hello"),
        deltaLine(" world"),
        DONE_LINE,
      ]);
      const mockAI = createMockAI(fakeStream);

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
      );

      // Must consume the client stream for the transform to drain
      await drainStream(stream);

      const result = await completion;
      expect(result.content).toBe("Hello world");
    });

    it("completion returns real tokens and cost when usage present in stream", async () => {
      const usage = { prompt_tokens: 42, completion_tokens: 128, total_tokens: 170 };
      const fakeStream = makeStream([
        deltaLineWithUsage("text", usage),
        DONE_LINE,
      ]);
      const mockAI = createMockAI(fakeStream);

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
      );

      await drainStream(stream);

      const result = await completion;
      expect(result.tokensIn).toBe(42);
      expect(result.tokensOut).toBe(128);
      expect(result.cost).toBeGreaterThan(0);
    });

    it("completion returns zero tokens when no usage in stream", async () => {
      const fakeStream = makeStream([deltaLine("text"), DONE_LINE]);
      const mockAI = createMockAI(fakeStream);

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
      );

      await drainStream(stream);

      const result = await completion;
      expect(result.tokensIn).toBe(0);
      expect(result.tokensOut).toBe(0);
      expect(result.cost).toBe(0);
    });

    it("propagates errors from ai.run", async () => {
      const mockAI = {
        run: vi.fn().mockRejectedValue(new Error("AI service unavailable")),
      } as unknown as Ai;

      await expect(
        streamAIChat(mockAI, "gw", "dynamic/fast", sampleMessages),
      ).rejects.toThrow("AI service unavailable");
    });

    it("passes full message history to ai.run", async () => {
      const fakeStream = makeStream([deltaLine("reply"), DONE_LINE]);
      const mockAI = createMockAI(fakeStream);

      const history: ChatMessage[] = [
        { role: "user", content: "Hello" },
        { role: "assistant", content: "Hi there!" },
        { role: "user", content: "How are you?" },
      ];

      await streamAIChat(mockAI, "gw", "dynamic/fast", history);

      const callArgs = vi.mocked(mockAI.run).mock.calls[0];
      expect(callArgs[1]).toEqual({ messages: history, stream: true });
    });
  });
});
