import { describe, it, expect, vi } from "vitest";
import {
  collectSSEContent,
  streamAIChat,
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

      // Verify we can read the stream and it contains SSE data
      const reader = stream.getReader();
      const decoder = new TextDecoder();
      let text = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value);
      }
      expect(text).toContain("response");
      expect(text).toContain("[DONE]");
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

      // Must consume the client stream for tee() to drain
      const reader = stream.getReader();
      while (!(await reader.read()).done) {
        /* drain */
      }

      const result = await completion;
      expect(result.content).toBe("Hello world");
    });

    it("completion returns zero tokens and cost", async () => {
      const fakeStream = makeStream([deltaLine("text"), DONE_LINE]);
      const mockAI = createMockAI(fakeStream);

      const { stream, completion } = await streamAIChat(
        mockAI,
        "gw",
        "dynamic/fast",
        sampleMessages,
      );

      const reader = stream.getReader();
      while (!(await reader.read()).done) {
        /* drain */
      }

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
