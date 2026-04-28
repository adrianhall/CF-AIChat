import { describe, it, expect, beforeEach, vi } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../src/db";
import { chats, messages } from "../../src/db/schema";
import { generateUlid } from "../../src/lib/ulid";
import { HARDCODED_MODEL } from "../../src/lib/ai-adapter";
import app from "../../src/worker";

// ---------------------------------------------------------------------------
// Mock AI helpers
// ---------------------------------------------------------------------------

const MOCK_RESPONSE = "This is a mock AI response for testing";
const MOCK_USAGE = { prompt_tokens: 42, completion_tokens: 128, total_tokens: 170 };

/** Build an SSE-formatted ReadableStream that mimics Workers AI output with usage data. */
function createMockAIStream(text: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const words = text.split(/\s+/);
  let sse = "";
  let tokensSoFar = 0;

  for (let i = 0; i < words.length; i++) {
    const content = i === 0 ? words[i] : " " + words[i];
    tokensSoFar++;
    // Workers AI includes usage on every chunk (accumulating)
    const chunkUsage = {
      prompt_tokens: MOCK_USAGE.prompt_tokens,
      completion_tokens: tokensSoFar,
      total_tokens: MOCK_USAGE.prompt_tokens + tokensSoFar,
    };
    sse += `data: ${JSON.stringify({
      id: "mock-ai-id",
      object: "chat.completion.chunk",
      created: 1700000000,
      model: HARDCODED_MODEL,
      choices: [{ index: 0, delta: { content }, finish_reason: null }],
      usage: chunkUsage,
    })}\n\n`;
  }

  // Final chunk with stop reason and final usage
  sse += `data: ${JSON.stringify({
    id: "mock-ai-id",
    object: "chat.completion.chunk",
    created: 1700000000,
    model: HARDCODED_MODEL,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    usage: MOCK_USAGE,
  })}\n\n`;

  sse += "data: [DONE]\n\n";

  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(sse));
      controller.close();
    },
  });
}

const mockAI = {
  run: vi.fn(() => Promise.resolve(createMockAIStream(MOCK_RESPONSE))),
};

/** Env proxy that delegates to the real test env but overrides AI bindings. */
const envWithAI = new Proxy(env, {
  get(target, prop) {
    if (prop === "AI") return mockAI;
    if (prop === "AI_GATEWAY_NAME") return "test-aigw";
    return Reflect.get(target, prop);
  },
});

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

/** Standard request — no AI binding needed (GET / DELETE / validation errors). */
function request(path: string, init?: RequestInit) {
  return app.fetch(new Request(`http://localhost${path}`, init), env);
}

/**
 * Request with mock AI binding and execution context.
 * Returns the response promise and a list of waitUntil promises to await
 * before asserting on persistence side-effects.
 */
function requestWithAI(path: string, init?: RequestInit) {
  const promises: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => {
      promises.push(p);
    },
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;

  const response = app.fetch(
    new Request(`http://localhost${path}`, init),
    envWithAI as unknown as Env,
    ctx,
  );

  return { response, waitUntilPromises: promises };
}

async function createChat(title = "Test Chat"): Promise<string> {
  const res = await request("/api/chats", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  const body = await res.json();
  return body.id;
}

/**
 * Post a message to a chat using the mock AI binding, consume the SSE stream,
 * and wait for persistence to complete. Returns the raw SSE text.
 */
async function postMessage(chatId: string, content: string): Promise<string> {
  const { response, waitUntilPromises } = requestWithAI(
    `/api/chats/${chatId}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    },
  );
  const res = await response;
  const text = await res.text();
  await Promise.all(waitUntilPromises);
  return text;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Messages API", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(messages);
    await db.delete(chats);
    mockAI.run.mockClear();
  });

  describe("POST /api/chats/:chatId/messages", () => {
    it("creates a user message and streams AI response via SSE", async () => {
      const chatId = await createChat();

      const { response, waitUntilPromises } = requestWithAI(
        `/api/chats/${chatId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "Hello, how are you?" }),
        },
      );

      const res = await response;
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/event-stream");

      // Read full SSE stream
      const text = await res.text();
      await Promise.all(waitUntilPromises);

      const rawEvents = text
        .split("\n\n")
        .filter((s) => s.trim().length > 0);

      // Separate normal SSE data events from custom events
      const dataEvents = rawEvents
        .filter((s) => s.startsWith("data: "))
        .map((s) => s.replace(/^data: /, ""));

      // Should have token events + final stop chunk + [DONE]
      expect(dataEvents.length).toBeGreaterThanOrEqual(3);

      // Last data event is [DONE]
      expect(dataEvents[dataEvents.length - 1]).toBe("[DONE]");

      // Second to last is the final chunk with stop
      const finalChunk = JSON.parse(dataEvents[dataEvents.length - 2]);
      expect(finalChunk.choices[0].finish_reason).toBe("stop");

      // First event is a token chunk
      const firstChunk = JSON.parse(dataEvents[0]);
      expect(firstChunk.object).toBe("chat.completion.chunk");
      expect(firstChunk.choices[0].delta.content).toBeDefined();
      expect(firstChunk.choices[0].finish_reason).toBeNull();

      // Custom usage event should be present at the end of the stream
      const usageEvent = rawEvents.find((s) => s.startsWith("event: usage"));
      expect(usageEvent).toBeDefined();
      const usageDataLine = usageEvent!.split("\n").find((l) => l.startsWith("data: "));
      const usageData = JSON.parse(usageDataLine!.replace(/^data: /, ""));
      expect(usageData.tokensIn).toBe(MOCK_USAGE.prompt_tokens);
      expect(usageData.tokensOut).toBe(MOCK_USAGE.completion_tokens);
      expect(usageData.cost).toBeGreaterThan(0);
    });

    it("calls AI with the correct model and gateway", async () => {
      const chatId = await createChat();
      await postMessage(chatId, "Hello");

      expect(mockAI.run).toHaveBeenCalledTimes(1);
      const [model, input, options] = mockAI.run.mock.calls[0];
      expect(model).toBe(HARDCODED_MODEL);
      expect(input.stream).toBe(true);
      expect(input.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: "user", content: "Hello" }),
        ]),
      );
      expect(options).toEqual({ gateway: { id: "test-aigw" } });
    });

    it("returns 404 for non-existent chat", async () => {
      const res = await request(`/api/chats/${generateUlid()}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Hello" }),
      });

      expect(res.status).toBe(404);
    });

    it("returns 400 for empty content", async () => {
      const chatId = await createChat();

      const res = await request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "" }),
      });

      expect(res.status).toBe(400);
    });

    it("returns 400 for missing content", async () => {
      const chatId = await createChat();

      const res = await request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(res.status).toBe(400);
    });

    it("persists both user and assistant messages", async () => {
      const chatId = await createChat();

      await postMessage(chatId, "Test message");

      // Verify messages are persisted
      const listRes = await request(`/api/chats/${chatId}/messages`);
      const body = await listRes.json();
      expect(body.data).toHaveLength(2);
      expect(body.data[0].role).toBe("user");
      expect(body.data[0].content).toBe("Test message");
      expect(body.data[1].role).toBe("assistant");
      expect(body.data[1].content).toBe(MOCK_RESPONSE);
      // Real usage data extracted from SSE stream via TransformStream
      expect(body.data[1].tokensIn).toBe(MOCK_USAGE.prompt_tokens);
      expect(body.data[1].tokensOut).toBe(MOCK_USAGE.completion_tokens);
      expect(body.data[1].cost).toBeGreaterThan(0);
    });

    it("includes conversation history in AI call", async () => {
      const chatId = await createChat();

      // First message
      await postMessage(chatId, "Hello");
      mockAI.run.mockClear();

      // Second message — should include the full conversation history
      await postMessage(chatId, "Follow up");

      const [, input] = mockAI.run.mock.calls[0];
      // Should have: user "Hello", assistant MOCK_RESPONSE, user "Follow up"
      expect(input.messages).toHaveLength(3);
      expect(input.messages[0]).toEqual({ role: "user", content: "Hello" });
      expect(input.messages[1]).toEqual({
        role: "assistant",
        content: MOCK_RESPONSE,
      });
      expect(input.messages[2]).toEqual({
        role: "user",
        content: "Follow up",
      });
    });
  });

  describe("GET /api/chats/:chatId/messages", () => {
    it("returns paginated messages", async () => {
      const chatId = await createChat();

      await postMessage(chatId, "Hello");

      const res = await request(`/api/chats/${chatId}/messages`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.data.length).toBeGreaterThanOrEqual(2);
      expect(body._page).toBeDefined();
      expect(body._links).toBeDefined();
    });

    it("returns 404 for non-existent chat", async () => {
      const res = await request(`/api/chats/${generateUlid()}/messages`);
      expect(res.status).toBe(404);
    });

    it("returns empty list for chat with no messages", async () => {
      const chatId = await createChat();
      const res = await request(`/api/chats/${chatId}/messages`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.data).toEqual([]);
      expect(body._page.total_items).toBe(0);
    });

    it("supports ?page=last", async () => {
      const chatId = await createChat();
      const res = await request(`/api/chats/${chatId}/messages?page=last`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body._page.page).toBe(1);
    });

    it("rejects invalid page", async () => {
      const chatId = await createChat();
      const res = await request(`/api/chats/${chatId}/messages?page=abc`);
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/chats/:chatId/messages/:messageId", () => {
    it("returns a specific message", async () => {
      const chatId = await createChat();

      await postMessage(chatId, "Find this message");

      // List messages to get IDs
      const listRes = await request(`/api/chats/${chatId}/messages`);
      const listBody = await listRes.json();
      const messageId = listBody.data[0].id;

      // Get specific message
      const res = await request(
        `/api/chats/${chatId}/messages/${messageId}`,
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.id).toBe(messageId);
      expect(body.content).toBe("Find this message");
    });

    it("returns 404 for non-existent chat", async () => {
      const res = await request(
        `/api/chats/${generateUlid()}/messages/${generateUlid()}`,
      );
      expect(res.status).toBe(404);
    });

    it("returns 404 for non-existent message", async () => {
      const chatId = await createChat();
      const res = await request(
        `/api/chats/${chatId}/messages/${generateUlid()}`,
      );
      expect(res.status).toBe(404);
    });
  });

  describe("DELETE /api/chats/:id cascades to messages", () => {
    it("deletes messages when chat is deleted", async () => {
      const chatId = await createChat();

      await postMessage(chatId, "Will be deleted");

      // Delete chat
      const delRes = await request(`/api/chats/${chatId}`, {
        method: "DELETE",
      });
      expect(delRes.status).toBe(204);

      // Messages should be gone (chat doesn't exist anymore)
      const msgRes = await request(`/api/chats/${chatId}/messages`);
      expect(msgRes.status).toBe(404);
    });
  });
});
