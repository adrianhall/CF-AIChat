import { describe, it, expect, beforeEach, vi } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../src/db";
import { chats, messages, users } from "../../src/db/schema";
import { generateUlid } from "../../src/lib/ulid";
import { HARDCODED_MODEL, TITLE_MODEL } from "../../src/lib/ai-adapter";
import app from "../../src/worker";

const TEST_EMAIL = "testuser@example.com";
const AUTH_HEADER = "Cf-Access-Authenticated-User-Email";

// ---------------------------------------------------------------------------
// Mock AI helpers
// ---------------------------------------------------------------------------

const MOCK_RESPONSE = "This is a mock AI response for testing";
const MOCK_TITLE = "Mock Chat Title";
/** Authoritative billing data returned by the mock AI Gateway log. */
const MOCK_BILLING = { tokens_in: 42, tokens_out: 128, cost: 0.00030252 };

/** Build an SSE-formatted ReadableStream that mimics Workers AI output. */
function createMockAIStream(text: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const words = text.split(/\s+/);
  let sse = "";

  for (let i = 0; i < words.length; i++) {
    const content = i === 0 ? words[i] : " " + words[i];
    sse += `data: ${JSON.stringify({
      id: "mock-ai-id",
      object: "chat.completion.chunk",
      created: 1700000000,
      model: HARDCODED_MODEL,
      choices: [{ index: 0, delta: { content }, finish_reason: null }],
    })}\n\n`;
  }

  // Final chunk with stop reason
  sse += `data: ${JSON.stringify({
    id: "mock-ai-id",
    object: "chat.completion.chunk",
    created: 1700000000,
    model: HARDCODED_MODEL,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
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
  run: vi.fn((_model: string, input: Record<string, unknown>) => {
    if (input.stream) {
      return Promise.resolve(createMockAIStream(MOCK_RESPONSE));
    }
    // Non-streaming call (title generation)
    return Promise.resolve({ response: MOCK_TITLE });
  }),
  aiGatewayLogId: "mock-log-id",
  gateway: vi.fn().mockReturnValue({
    getLog: vi.fn().mockResolvedValue({
      id: "mock-log-id",
      provider: "workers-ai",
      model: HARDCODED_MODEL,
      path: "/",
      duration: 100,
      status_code: 200,
      success: true,
      cached: false,
      tokens_in: MOCK_BILLING.tokens_in,
      tokens_out: MOCK_BILLING.tokens_out,
      cost: MOCK_BILLING.cost,
      request_size: 100,
      request_head_complete: true,
      response_size: 200,
      response_head_complete: true,
      created_at: new Date(),
    }),
  }),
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
  const headers = new Headers(init?.headers);
  if (!headers.has(AUTH_HEADER)) {
    headers.set(AUTH_HEADER, TEST_EMAIL);
  }
  return app.fetch(
    new Request(`http://localhost${path}`, { ...init, headers }),
    env,
  );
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

  const headers = new Headers(init?.headers);
  if (!headers.has(AUTH_HEADER)) {
    headers.set(AUTH_HEADER, TEST_EMAIL);
  }

  const response = app.fetch(
    new Request(`http://localhost${path}`, { ...init, headers }),
    envWithAI as unknown as Env,
    ctx,
  );

  return { response, waitUntilPromises: promises };
}

/** Make a request as a different user. */
function requestAs(email: string, path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set(AUTH_HEADER, email);
  return app.fetch(
    new Request(`http://localhost${path}`, { ...init, headers }),
    env,
  );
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
    await db.delete(users);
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
      // On the first message, title generation billing is aggregated
      const usageEvent = rawEvents.find((s) => s.startsWith("event: usage"));
      expect(usageEvent).toBeDefined();
      const usageDataLine = usageEvent!.split("\n").find((l) => l.startsWith("data: "));
      const usageData = JSON.parse(usageDataLine!.replace(/^data: /, ""));
      expect(usageData.tokensIn).toBe(MOCK_BILLING.tokens_in * 2);
      expect(usageData.tokensOut).toBe(MOCK_BILLING.tokens_out * 2);
      expect(usageData.cost).toBe(MOCK_BILLING.cost * 2);
      expect(usageData.title).toBe(MOCK_TITLE);
    });

    it("calls AI with the correct model and gateway", async () => {
      const chatId = await createChat();
      await postMessage(chatId, "Hello");

      // First message triggers both the main chat call and title generation
      expect(mockAI.run).toHaveBeenCalledTimes(2);

      // First call: main streaming chat completion
      const [model, input, options] = mockAI.run.mock.calls[0];
      expect(model).toBe(HARDCODED_MODEL);
      expect(input.stream).toBe(true);
      expect(input.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: "user", content: "Hello" }),
        ]),
      );
      expect(options).toEqual({ gateway: { id: "test-aigw" } });

      // Second call: non-streaming title generation
      const [titleModel, titleInput, titleOptions] = mockAI.run.mock.calls[1];
      expect(titleModel).toBe(TITLE_MODEL);
      expect(titleInput.stream).toBe(false);
      expect(titleInput.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: "system" }),
          expect.objectContaining({ role: "user" }),
        ]),
      );
      expect(titleOptions).toEqual({ gateway: { id: "test-aigw" } });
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
      // First message billing includes title generation cost
      expect(body.data[1].tokensIn).toBe(MOCK_BILLING.tokens_in * 2);
      expect(body.data[1].tokensOut).toBe(MOCK_BILLING.tokens_out * 2);
      expect(body.data[1].cost).toBe(MOCK_BILLING.cost * 2);

      // Verify title is persisted on the chat
      const chatRes = await request(`/api/chats/${chatId}`);
      const chat = await chatRes.json();
      expect(chat.title).toBe(MOCK_TITLE);
    });

    it("does not generate title on subsequent messages", async () => {
      const chatId = await createChat();

      // First message — triggers title generation (2 ai.run calls)
      await postMessage(chatId, "Hello");
      mockAI.run.mockClear();

      // Second message — should NOT trigger title generation (1 ai.run call)
      const text = await postMessage(chatId, "Follow up");

      expect(mockAI.run).toHaveBeenCalledTimes(1);
      const [model] = mockAI.run.mock.calls[0];
      expect(model).toBe(HARDCODED_MODEL);

      // Usage data should reflect only the main response billing
      const usageEvent = text.split("\n\n").find((s: string) => s.startsWith("event: usage"));
      expect(usageEvent).toBeDefined();
      const usageDataLine = usageEvent!.split("\n").find((l: string) => l.startsWith("data: "));
      const usageData = JSON.parse(usageDataLine!.replace(/^data: /, ""));
      expect(usageData.tokensIn).toBe(MOCK_BILLING.tokens_in);
      expect(usageData.tokensOut).toBe(MOCK_BILLING.tokens_out);
      expect(usageData.title).toBeUndefined();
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

    it("returns 403 when another user posts to someone else's chat", async () => {
      const chatId = await createChat();

      const res = await requestAs("other@example.com", `/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Intruder" }),
      });

      expect(res.status).toBe(403);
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

    it("returns 403 when another user lists messages of someone else's chat", async () => {
      const chatId = await createChat();
      const res = await requestAs("other@example.com", `/api/chats/${chatId}/messages`);
      expect(res.status).toBe(403);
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

    it("returns 403 when another user accesses a message in someone else's chat", async () => {
      const chatId = await createChat();
      await postMessage(chatId, "Private message");

      const listRes = await request(`/api/chats/${chatId}/messages`);
      const listBody = await listRes.json();
      const messageId = listBody.data[0].id;

      const res = await requestAs(
        "other@example.com",
        `/api/chats/${chatId}/messages/${messageId}`,
      );
      expect(res.status).toBe(403);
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
