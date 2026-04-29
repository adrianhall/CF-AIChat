import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  parseSSEChunk,
  parseUsageData,
  readSSELines,
  chatModelAdapter,
  setResolveChatId,
  setUsageCallback,
  setTitleCallback,
} from "../../../src/app/lib/chat-adapter";
import type { ThreadMessage } from "@assistant-ui/react";

// --- parseSSEChunk ---

describe("parseSSEChunk", () => {
  it("returns null for non-data lines", () => {
    expect(parseSSEChunk("event: message")).toBeNull();
    expect(parseSSEChunk("")).toBeNull();
    expect(parseSSEChunk("id: 123")).toBeNull();
  });

  it("returns done for [DONE] sentinel", () => {
    expect(parseSSEChunk("data: [DONE]")).toEqual({ done: true });
  });

  it("parses a content chunk", () => {
    const json = JSON.stringify({
      choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: null }],
    });
    expect(parseSSEChunk(`data: ${json}`)).toEqual({ content: "Hello", done: false });
  });

  it("handles empty delta", () => {
    const json = JSON.stringify({
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    expect(parseSSEChunk(`data: ${json}`)).toEqual({ content: undefined, done: false });
  });

  it("returns null for malformed JSON", () => {
    expect(parseSSEChunk("data: {not-json}")).toBeNull();
  });

  it("handles missing choices", () => {
    const json = JSON.stringify({ id: "test" });
    expect(parseSSEChunk(`data: ${json}`)).toEqual({ content: undefined, done: false });
  });
});

// --- parseUsageData ---

describe("parseUsageData", () => {
  it("parses valid usage data", () => {
    const json = JSON.stringify({ tokensIn: 42, tokensOut: 128, cost: 0.00187 });
    const result = parseUsageData(`data: ${json}`);
    expect(result).toEqual({ tokensIn: 42, tokensOut: 128, cost: 0.00187 });
  });

  it("returns null for non-data lines", () => {
    expect(parseUsageData("event: usage")).toBeNull();
    expect(parseUsageData("")).toBeNull();
  });

  it("returns null for malformed JSON", () => {
    expect(parseUsageData("data: {bad-json}")).toBeNull();
  });

  it("returns null when tokensIn is missing", () => {
    const json = JSON.stringify({ tokensOut: 10, cost: 0.001 });
    expect(parseUsageData(`data: ${json}`)).toBeNull();
  });

  it("returns null when tokensOut is missing", () => {
    const json = JSON.stringify({ tokensIn: 10, cost: 0.001 });
    expect(parseUsageData(`data: ${json}`)).toBeNull();
  });

  it("defaults cost to 0 when not present", () => {
    const json = JSON.stringify({ tokensIn: 10, tokensOut: 20 });
    const result = parseUsageData(`data: ${json}`);
    expect(result).toEqual({ tokensIn: 10, tokensOut: 20, cost: 0 });
  });

  it("includes title when present in usage data", () => {
    const json = JSON.stringify({ tokensIn: 42, tokensOut: 128, cost: 0.003, title: "My Title" });
    const result = parseUsageData(`data: ${json}`);
    expect(result).toEqual({ tokensIn: 42, tokensOut: 128, cost: 0.003, title: "My Title" });
  });

  it("omits title when not present in usage data", () => {
    const json = JSON.stringify({ tokensIn: 10, tokensOut: 20, cost: 0.001 });
    const result = parseUsageData(`data: ${json}`);
    expect(result).not.toHaveProperty("title");
  });

  it("omits title when it is not a string", () => {
    const json = JSON.stringify({ tokensIn: 10, tokensOut: 20, cost: 0.001, title: 123 });
    const result = parseUsageData(`data: ${json}`);
    expect(result).not.toHaveProperty("title");
  });
});

// --- readSSELines ---

describe("readSSELines", () => {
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

  it("yields lines from a single chunk", async () => {
    const stream = makeStream(["data: hello\n\ndata: world\n\n"]);
    const lines: string[] = [];
    for await (const line of readSSELines(stream)) {
      lines.push(line);
    }
    expect(lines).toEqual(["data: hello", "data: world"]);
  });

  it("handles lines split across chunks", async () => {
    const stream = makeStream(["data: hel", "lo\n\n"]);
    const lines: string[] = [];
    for await (const line of readSSELines(stream)) {
      lines.push(line);
    }
    expect(lines).toEqual(["data: hello"]);
  });

  it("skips empty lines", async () => {
    const stream = makeStream(["data: a\n\n\n\ndata: b\n\n"]);
    const lines: string[] = [];
    for await (const line of readSSELines(stream)) {
      lines.push(line);
    }
    expect(lines).toEqual(["data: a", "data: b"]);
  });

  it("flushes remaining buffer", async () => {
    const stream = makeStream(["data: trailing"]);
    const lines: string[] = [];
    for await (const line of readSSELines(stream)) {
      lines.push(line);
    }
    expect(lines).toEqual(["data: trailing"]);
  });

  it("respects abort signal", async () => {
    const controller = new AbortController();
    controller.abort();

    const stream = makeStream(["data: hello\n\n"]);
    const lines: string[] = [];
    for await (const line of readSSELines(stream, controller.signal)) {
      lines.push(line);
    }
    expect(lines).toEqual([]);
  });

  it("works without abort signal (undefined)", async () => {
    const stream = makeStream(["data: test\n\n"]);
    const lines: string[] = [];
    for await (const line of readSSELines(stream, undefined)) {
      lines.push(line);
    }
    expect(lines).toEqual(["data: test"]);
  });

  it("handles empty stream", async () => {
    const stream = makeStream([]);
    const lines: string[] = [];
    for await (const line of readSSELines(stream)) {
      lines.push(line);
    }
    expect(lines).toEqual([]);
  });
});

// --- chatModelAdapter ---

describe("chatModelAdapter", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    vi.spyOn(console, "debug").mockImplementation(() => {});
    setResolveChatId(async () => "chat-123");
  });

  afterEach(() => {
    vi.stubGlobal("fetch", originalFetch);
    vi.restoreAllMocks();
  });

  function makeSSEResponse(events: string[]): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        for (const event of events) {
          controller.enqueue(encoder.encode(event));
        }
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  }

  function makeMessage(text: string): ThreadMessage {
    return {
      id: "msg-1",
      role: "user",
      content: [{ type: "text", text }],
      createdAt: new Date(),
      status: { type: "complete" },
    } as ThreadMessage;
  }

  it("streams cumulative text from SSE", async () => {
    const sseEvents = [
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: " world" }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
    ];

    vi.mocked(globalThis.fetch).mockResolvedValueOnce(makeSSEResponse(sseEvents));

    const results: Array<{ content: Array<{ type: string; text: string }> }> = [];
    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hi")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    for await (const result of gen as AsyncIterable<{ content: Array<{ type: string; text: string }> }>) {
      results.push(result);
    }

    expect(results).toHaveLength(2);
    expect(results[0].content[0].text).toBe("Hello");
    expect(results[1].content[0].text).toBe("Hello world");

    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
      "/api/chats/chat-123/messages",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ content: "Hi" }),
      }),
    );
  });

  it("throws on non-OK response", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      new Response("Not Found", { status: 404 }),
    );

    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hi")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    await expect(async () => {
      for await (const _ of gen as AsyncIterable<unknown>) {
        // consume
      }
    }).rejects.toThrow("API error 404");
  });

  it("throws when resolveChatId is not set", async () => {
    // Reset the resolver to simulate uninitialised state
    setResolveChatId(null as never);

    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hi")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    await expect(async () => {
      for await (const _ of gen as AsyncIterable<unknown>) {
        // consume
      }
    }).rejects.toThrow("resolveChatId is not set");
  });

  it("returns nothing when no messages", async () => {
    const gen = chatModelAdapter.run!({
      messages: [],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    const results: unknown[] = [];
    for await (const result of gen as AsyncIterable<unknown>) {
      results.push(result);
    }
    expect(results).toHaveLength(0);
  });

  it("returns nothing when message content is whitespace-only", async () => {
    const gen = chatModelAdapter.run!({
      messages: [makeMessage("   ")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    const results: unknown[] = [];
    for await (const result of gen as AsyncIterable<unknown>) {
      results.push(result);
    }
    expect(results).toHaveLength(0);
    expect(vi.mocked(globalThis.fetch)).not.toHaveBeenCalled();
  });

  it("throws when response body is null", async () => {
    const mockRes = new Response(null, { status: 200 });
    // Force body to null
    Object.defineProperty(mockRes, "body", { value: null });
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(mockRes);

    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hi")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    await expect(async () => {
      for await (const _ of gen as AsyncIterable<unknown>) {
        // consume
      }
    }).rejects.toThrow("Response body is null");
  });

  it("handles custom usage event and calls usage callback", async () => {
    const sseEvents = [
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
      `event: usage\ndata: ${JSON.stringify({ tokensIn: 42, tokensOut: 128, cost: 0.00187 })}\n\n`,
    ];

    vi.mocked(globalThis.fetch).mockResolvedValueOnce(makeSSEResponse(sseEvents));

    let receivedUsage: { chatId: string; usage: { tokensIn: number; tokensOut: number; cost: number } } | null = null;
    setUsageCallback((chatId, usage) => {
      receivedUsage = { chatId, usage };
    });

    const results: Array<{ content: Array<{ type: string; text: string }> }> = [];
    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hello")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    for await (const result of gen as AsyncIterable<{ content: Array<{ type: string; text: string }> }>) {
      results.push(result);
    }

    // Content should be streamed
    expect(results).toHaveLength(1);
    expect(results[0].content[0].text).toBe("Hi");

    // Usage callback should have been called
    expect(receivedUsage).not.toBeNull();
    expect(receivedUsage!.chatId).toBe("chat-123");
    expect(receivedUsage!.usage.tokensIn).toBe(42);
    expect(receivedUsage!.usage.tokensOut).toBe(128);
    expect(receivedUsage!.usage.cost).toBe(0.00187);
  });

  it("fires title callback when usage event contains a title", async () => {
    const sseEvents = [
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
      `event: usage\ndata: ${JSON.stringify({ tokensIn: 42, tokensOut: 128, cost: 0.003, title: "Test Title" })}\n\n`,
    ];

    vi.mocked(globalThis.fetch).mockResolvedValueOnce(makeSSEResponse(sseEvents));

    let receivedTitle: { chatId: string; title: string } | null = null;
    setTitleCallback((chatId, title) => {
      receivedTitle = { chatId, title };
    });
    setUsageCallback(() => {}); // set a no-op so it doesn't error

    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hello")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    for await (const _ of gen as AsyncIterable<unknown>) {
      // consume
    }

    expect(receivedTitle).not.toBeNull();
    expect(receivedTitle!.chatId).toBe("chat-123");
    expect(receivedTitle!.title).toBe("Test Title");
  });

  it("does not fire title callback when usage event has no title", async () => {
    const sseEvents = [
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: null }] })}\n\n`,
      "data: [DONE]\n\n",
      `event: usage\ndata: ${JSON.stringify({ tokensIn: 10, tokensOut: 20, cost: 0.001 })}\n\n`,
    ];

    vi.mocked(globalThis.fetch).mockResolvedValueOnce(makeSSEResponse(sseEvents));

    let titleCalled = false;
    setTitleCallback(() => {
      titleCalled = true;
    });
    setUsageCallback(() => {});

    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hello")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    for await (const _ of gen as AsyncIterable<unknown>) {
      // consume
    }

    expect(titleCalled).toBe(false);
  });

  it("ignores usage event when no callback is set", async () => {
    const sseEvents = [
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: null }] })}\n\n`,
      "data: [DONE]\n\n",
      `event: usage\ndata: ${JSON.stringify({ tokensIn: 10, tokensOut: 20, cost: 0.001 })}\n\n`,
    ];

    vi.mocked(globalThis.fetch).mockResolvedValueOnce(makeSSEResponse(sseEvents));
    setUsageCallback(null as never);

    const results: unknown[] = [];
    const gen = chatModelAdapter.run!({
      messages: [makeMessage("Hi")],
      abortSignal: new AbortController().signal,
      context: {} as never,
      runConfig: {},
    });

    for await (const result of gen as AsyncIterable<unknown>) {
      results.push(result);
    }

    // Should still stream content without error
    expect(results).toHaveLength(1);
  });
});
