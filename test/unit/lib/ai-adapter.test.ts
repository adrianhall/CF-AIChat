import { describe, it, expect, vi } from "vitest";
import {
  collectSSEContent,
  streamAIChat,
  createUsageTransformStream,
  fetchGatewayBilling,
  generateTitle,
  HARDCODED_MODEL,
  TITLE_MODEL,
  TITLE_SYSTEM_PROMPT,
  type ChatMessage,
  type BillingContext,
} from "../../../src/lib/ai-adapter";

const TEST_CTX: BillingContext = { chatId: "chat-test", messageId: "msg-test" };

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

/** Helper: build an SSE data line from a delta content string. */
function deltaLine(content: string): string {
  return `data: ${JSON.stringify({
    id: "test-id",
    object: "chat.completion.chunk",
    created: 1700000000,
    model: HARDCODED_MODEL,
    choices: [{ index: 0, delta: { content }, finish_reason: null }],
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

/** Helper: create a mock Ai binding with gateway log support. */
function createMockAiBinding(
  stream: ReadableStream<Uint8Array>,
  logData?: { tokens_in?: number; tokens_out?: number; cost?: number },
): Ai {
  const logId = logData ? "mock-log-id" : undefined;
  return {
    run: vi.fn().mockResolvedValue(stream),
    aiGatewayLogId: logId,
    gateway: vi.fn().mockReturnValue({
      getLog: vi.fn().mockResolvedValue({
        id: logId ?? "",
        provider: "workers-ai",
        model: HARDCODED_MODEL,
        path: "/",
        duration: 100,
        status_code: 200,
        success: true,
        cached: false,
        tokens_in: logData?.tokens_in ?? 0,
        tokens_out: logData?.tokens_out ?? 0,
        cost: logData?.cost ?? 0,
        request_size: 100,
        request_head_complete: true,
        response_size: 200,
        response_head_complete: true,
        created_at: new Date(),
      }),
    }),
  } as unknown as Ai;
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

  describe("fetchGatewayBilling", () => {
    it("returns billing data from the gateway log", async () => {
      const mockAi = createMockAiBinding(makeStream([]), {
        tokens_in: 100,
        tokens_out: 200,
        cost: 0.005,
      });

      const result = await fetchGatewayBilling(mockAi, "test-gw", TEST_CTX);

      expect(result.tokensIn).toBe(100);
      expect(result.tokensOut).toBe(200);
      expect(result.cost).toBe(0.005);
      expect(mockAi.gateway).toHaveBeenCalledWith("test-gw");
    });

    it("returns zeros when aiGatewayLogId is undefined", async () => {
      const mockAi = {
        aiGatewayLogId: undefined,
        gateway: vi.fn(),
      } as unknown as Ai;

      const result = await fetchGatewayBilling(mockAi, "test-gw", TEST_CTX);

      expect(result).toEqual({ tokensIn: 0, tokensOut: 0, cost: 0 });
      expect(mockAi.gateway).not.toHaveBeenCalled();
    });

    it("returns zeros when getLog throws", async () => {
      const mockAi = {
        aiGatewayLogId: "some-log-id",
        gateway: vi.fn().mockReturnValue({
          getLog: vi.fn().mockRejectedValue(new Error("not found")),
        }),
      } as unknown as Ai;

      const result = await fetchGatewayBilling(mockAi, "test-gw", TEST_CTX);

      expect(result).toEqual({ tokensIn: 0, tokensOut: 0, cost: 0 });
    });

    it("handles null fields in the log gracefully", async () => {
      const mockAi = {
        aiGatewayLogId: "log-id",
        gateway: vi.fn().mockReturnValue({
          getLog: vi.fn().mockResolvedValue({
            tokens_in: null,
            tokens_out: null,
            cost: null,
          }),
        }),
      } as unknown as Ai;

      const result = await fetchGatewayBilling(mockAi, "test-gw", TEST_CTX);

      expect(result).toEqual({ tokensIn: 0, tokensOut: 0, cost: 0 });
    });
  });

  describe("generateTitle", () => {
    it("returns a cleaned title from the AI model", async () => {
      const mockAi = {
        run: vi.fn().mockResolvedValue({ response: '"My Chat Title"' }),
        aiGatewayLogId: "title-log-id",
        gateway: vi.fn().mockReturnValue({
          getLog: vi.fn().mockResolvedValue({
            tokens_in: 10,
            tokens_out: 5,
            cost: 0.0001,
          }),
        }),
      } as unknown as Ai;

      const result = await generateTitle(mockAi, "test-gw", "Hello world", TEST_CTX);

      expect(result.title).toBe("My Chat Title");
      expect(result.tokensIn).toBe(10);
      expect(result.tokensOut).toBe(5);
      expect(result.cost).toBe(0.0001);
      expect(mockAi.run).toHaveBeenCalledWith(
        TITLE_MODEL,
        expect.objectContaining({
          messages: expect.arrayContaining([
            expect.objectContaining({ role: "system", content: TITLE_SYSTEM_PROMPT }),
            expect.objectContaining({ role: "user", content: "Hello world" }),
          ]),
          stream: false,
        }),
        { gateway: { id: "test-gw" } },
      );
    });

    it("returns fallback on AI error", async () => {
      const mockAi = {
        run: vi.fn().mockRejectedValue(new Error("AI failed")),
        aiGatewayLogId: undefined,
        gateway: vi.fn(),
      } as unknown as Ai;

      const result = await generateTitle(mockAi, "test-gw", "Hello", TEST_CTX);

      expect(result.title).toBe("New Chat");
      expect(result.tokensIn).toBe(0);
      expect(result.tokensOut).toBe(0);
      expect(result.cost).toBe(0);
    });

    it("returns fallback when AI returns empty response", async () => {
      const mockAi = {
        run: vi.fn().mockResolvedValue({ response: "" }),
        aiGatewayLogId: "log-id",
        gateway: vi.fn().mockReturnValue({
          getLog: vi.fn().mockResolvedValue({ tokens_in: 5, tokens_out: 2, cost: 0.00005 }),
        }),
      } as unknown as Ai;

      const result = await generateTitle(mockAi, "test-gw", "Hello", TEST_CTX);

      expect(result.title).toBe("New Chat");
    });

    it("strips surrounding quotes from the title", async () => {
      const mockAi = {
        run: vi.fn().mockResolvedValue({ response: "'Quoted Title'" }),
        aiGatewayLogId: "log-id",
        gateway: vi.fn().mockReturnValue({
          getLog: vi.fn().mockResolvedValue({ tokens_in: 5, tokens_out: 3, cost: 0.00005 }),
        }),
      } as unknown as Ai;

      const result = await generateTitle(mockAi, "test-gw", "Hello", TEST_CTX);

      expect(result.title).toBe("Quoted Title");
    });

    it("returns fallback when AI returns non-Error exception", async () => {
      const mockAi = {
        run: vi.fn().mockRejectedValue("string error"),
        aiGatewayLogId: undefined,
        gateway: vi.fn(),
      } as unknown as Ai;

      const result = await generateTitle(mockAi, "test-gw", "Hello", TEST_CTX);

      expect(result.title).toBe("New Chat");
    });
  });

  describe("createUsageTransformStream", () => {
    it("passes through SSE events unchanged", async () => {
      const mockAi = createMockAiBinding(makeStream([]), { tokens_in: 10, tokens_out: 20, cost: 0.001 });
      const input = makeStream([deltaLine("hello"), DONE_LINE]);
      const { transform } = createUsageTransformStream(mockAi, "test-gw", TEST_CTX);

      const output = await drainStream(input.pipeThrough(transform));

      // Original events should be present
      expect(output).toContain('"delta":{"content":"hello"}');
      expect(output).toContain("[DONE]");
    });

    it("appends usage metadata event from gateway log", async () => {
      const mockAi = createMockAiBinding(makeStream([]), { tokens_in: 42, tokens_out: 128, cost: 0.003 });
      const input = makeStream([deltaLine("hi"), DONE_LINE]);
      const { transform } = createUsageTransformStream(mockAi, "test-gw", TEST_CTX);

      const output = await drainStream(input.pipeThrough(transform));

      expect(output).toContain("event: usage");
      expect(output).toContain('"tokensIn":42');
      expect(output).toContain('"tokensOut":128');
      expect(output).toContain('"cost":0.003');
    });

    it("resolves completion with gateway billing data", async () => {
      const mockAi = createMockAiBinding(makeStream([]), { tokens_in: 50, tokens_out: 100, cost: 0.005 });
      const input = makeStream([deltaLine("Hello"), deltaLine(" world"), DONE_LINE]);
      const { transform, completion } = createUsageTransformStream(mockAi, "test-gw", TEST_CTX);

      await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.content).toBe("Hello world");
      expect(result.tokensIn).toBe(50);
      expect(result.tokensOut).toBe(100);
      expect(result.cost).toBe(0.005);
    });

    it("resolves with zeros when gateway log is unavailable", async () => {
      const mockAi = {
        aiGatewayLogId: undefined,
        gateway: vi.fn(),
      } as unknown as Ai;
      const input = makeStream([deltaLine("text"), DONE_LINE]);
      const { transform, completion } = createUsageTransformStream(mockAi, "test-gw", TEST_CTX);

      await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.content).toBe("text");
      expect(result.tokensIn).toBe(0);
      expect(result.tokensOut).toBe(0);
      expect(result.cost).toBe(0);
    });

    it("handles partial line buffering across chunk boundaries", async () => {
      const mockAi = createMockAiBinding(makeStream([]), { tokens_in: 20, tokens_out: 30, cost: 0.001 });
      const fullLine = deltaLine("buffered");
      const midpoint = Math.floor(fullLine.length / 2);
      const input = makeStream([
        fullLine.slice(0, midpoint),
        fullLine.slice(midpoint),
        DONE_LINE,
      ]);
      const { transform, completion } = createUsageTransformStream(mockAi, "test-gw", TEST_CTX);

      await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.content).toBe("buffered");
      expect(result.tokensIn).toBe(20);
    });

    it("generates title and aggregates cost when titleConfig is provided", async () => {
      // ai.run() is only called by generateTitle() inside the flush handler;
      // the main SSE stream is piped in from outside.
      const mockAi = {
        run: vi.fn().mockResolvedValueOnce({ response: "Generated Title" }),
        aiGatewayLogId: "mock-log-id",
        gateway: vi.fn().mockReturnValue({
          getLog: vi.fn().mockResolvedValue({
            tokens_in: 10,
            tokens_out: 20,
            cost: 0.001,
          }),
        }),
      } as unknown as Ai;

      const input = makeStream([deltaLine("hi"), DONE_LINE]);
      const { transform, completion } = createUsageTransformStream(mockAi, "test-gw", TEST_CTX, {
        userMessage: "Hello",
      });

      const output = await drainStream(input.pipeThrough(transform));
      const result = await completion;

      // Costs aggregated: main (10+20+0.001) + title (10+20+0.001)
      expect(result.tokensIn).toBe(20);
      expect(result.tokensOut).toBe(40);
      expect(result.cost).toBe(0.002);
      expect(result.title).toBe("Generated Title");

      // Title should appear in the usage metadata event
      expect(output).toContain('"title":"Generated Title"');
    });

    it("does not generate title when titleConfig is omitted", async () => {
      const mockAi = createMockAiBinding(makeStream([]), { tokens_in: 10, tokens_out: 20, cost: 0.001 });
      const input = makeStream([deltaLine("hi"), DONE_LINE]);
      const { transform, completion } = createUsageTransformStream(mockAi, "test-gw", TEST_CTX);

      const output = await drainStream(input.pipeThrough(transform));
      const result = await completion;

      expect(result.title).toBeUndefined();
      expect(output).not.toContain('"title"');
      // ai.run should only be called for main response billing, not for title
      expect(mockAi.run).not.toHaveBeenCalled();
    });
  });

  describe("streamAIChat", () => {
    const sampleMessages: ChatMessage[] = [
      { role: "user", content: "Hello" },
    ];

    it("calls ai.run with hardcoded model regardless of requested model", async () => {
      const mockAI = createMockAiBinding(
        makeStream([deltaLine("hi"), DONE_LINE]),
        { tokens_in: 5, tokens_out: 2, cost: 0.0001 },
      );

      await streamAIChat(mockAI, "test-gw", "dynamic/fast", sampleMessages, TEST_CTX);

      expect(mockAI.run).toHaveBeenCalledWith(
        HARDCODED_MODEL,
        { messages: sampleMessages, stream: true },
        { gateway: { id: "test-gw" } },
      );
    });

    it("passes gateway name to ai.run options", async () => {
      const mockAI = createMockAiBinding(
        makeStream([deltaLine("hi"), DONE_LINE]),
        { tokens_in: 5, tokens_out: 2, cost: 0.0001 },
      );

      await streamAIChat(mockAI, "my-gateway", "dynamic/normal", sampleMessages, TEST_CTX);

      const callArgs = vi.mocked(mockAI.run).mock.calls[0];
      expect(callArgs[2]).toEqual({ gateway: { id: "my-gateway" } });
    });

    it("returns a readable stream for the client with usage event", async () => {
      const mockAI = createMockAiBinding(
        makeStream([deltaLine("response"), DONE_LINE]),
        { tokens_in: 10, tokens_out: 15, cost: 0.0005 },
      );

      const { stream } = await streamAIChat(mockAI, "gw", "dynamic/fast", sampleMessages, TEST_CTX);

      expect(stream).toBeInstanceOf(ReadableStream);

      const text = await drainStream(stream);
      expect(text).toContain("response");
      expect(text).toContain("[DONE]");
      expect(text).toContain("event: usage");
    });

    it("completion resolves with accumulated content", async () => {
      const mockAI = createMockAiBinding(
        makeStream([deltaLine("Hello"), deltaLine(" world"), DONE_LINE]),
        { tokens_in: 10, tokens_out: 5, cost: 0.0003 },
      );

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
        TEST_CTX,
      );

      await drainStream(stream);

      const result = await completion;
      expect(result.content).toBe("Hello world");
    });

    it("completion returns billing data from gateway log", async () => {
      const mockAI = createMockAiBinding(
        makeStream([deltaLine("text"), DONE_LINE]),
        { tokens_in: 42, tokens_out: 128, cost: 0.00030252 },
      );

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
        TEST_CTX,
      );

      await drainStream(stream);

      const result = await completion;
      expect(result.tokensIn).toBe(42);
      expect(result.tokensOut).toBe(128);
      expect(result.cost).toBe(0.00030252);
    });

    it("completion returns zeros when gateway log unavailable", async () => {
      const mockAI = {
        run: vi.fn().mockResolvedValue(makeStream([deltaLine("text"), DONE_LINE])),
        aiGatewayLogId: undefined,
        gateway: vi.fn(),
      } as unknown as Ai;

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
        TEST_CTX,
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
        streamAIChat(mockAI, "gw", "dynamic/fast", sampleMessages, TEST_CTX),
      ).rejects.toThrow("AI service unavailable");
    });

    it("generates title when titleConfig is provided", async () => {
      const mockAI = {
        run: vi.fn()
          .mockResolvedValueOnce(makeStream([deltaLine("text"), DONE_LINE]))
          .mockResolvedValueOnce({ response: "A Title" }),
        aiGatewayLogId: "mock-log-id",
        gateway: vi.fn().mockReturnValue({
          getLog: vi.fn().mockResolvedValue({
            tokens_in: 10,
            tokens_out: 20,
            cost: 0.001,
          }),
        }),
      } as unknown as Ai;

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
        TEST_CTX,
        { userMessage: "Hello" },
      );

      const output = await drainStream(stream);
      const result = await completion;

      expect(result.title).toBe("A Title");
      expect(output).toContain('"title":"A Title"');
      expect(mockAI.run).toHaveBeenCalledTimes(2);
    });

    it("passes full message history to ai.run", async () => {
      const mockAI = createMockAiBinding(
        makeStream([deltaLine("reply"), DONE_LINE]),
        { tokens_in: 30, tokens_out: 10, cost: 0.001 },
      );

      const history: ChatMessage[] = [
        { role: "user", content: "Hello" },
        { role: "assistant", content: "Hi there!" },
        { role: "user", content: "How are you?" },
      ];

      await streamAIChat(mockAI, "gw", "dynamic/fast", history, TEST_CTX);

      const callArgs = vi.mocked(mockAI.run).mock.calls[0];
      expect(callArgs[1]).toEqual({ messages: history, stream: true });
    });
  });
});
