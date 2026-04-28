import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../src/db";
import { chats, messages } from "../../src/db/schema";
import { generateUlid } from "../../src/lib/ulid";
import app from "../../src/worker";

function request(path: string, init?: RequestInit) {
  return app.fetch(new Request(`http://localhost${path}`, init), env);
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

describe("Messages API", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(messages);
    await db.delete(chats);
  });

  describe("POST /api/chats/:chatId/messages", () => {
    it("creates a user message and streams assistant response via SSE", async () => {
      const chatId = await createChat();

      const res = await request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Hello, how are you?" }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/event-stream");

      // Read full SSE stream
      const text = await res.text();
      const events = text
        .split("\n\n")
        .filter((s) => s.trim().length > 0)
        .map((s) => s.replace(/^data: /, ""));

      // Should have token events + final + [DONE]
      expect(events.length).toBeGreaterThanOrEqual(3);

      // Last event is [DONE]
      expect(events[events.length - 1]).toBe("[DONE]");

      // Second to last is the final chunk with usage
      const finalChunk = JSON.parse(events[events.length - 2]);
      expect(finalChunk.choices[0].finish_reason).toBe("stop");
      expect(finalChunk.usage).toBeDefined();
      expect(finalChunk.usage.prompt_tokens).toBeGreaterThan(0);
      expect(finalChunk.usage.completion_tokens).toBeGreaterThan(0);
      expect(finalChunk.cost).toBeDefined();

      // First event is a token chunk
      const firstChunk = JSON.parse(events[0]);
      expect(firstChunk.object).toBe("chat.completion.chunk");
      expect(firstChunk.choices[0].delta.content).toBeDefined();
      expect(firstChunk.choices[0].finish_reason).toBeNull();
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

      // Send a message (SSE response)
      const postRes = await request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Test message" }),
      });
      // Consume the SSE stream
      await postRes.text();

      // Verify messages are persisted
      const listRes = await request(`/api/chats/${chatId}/messages`);
      const body = await listRes.json();
      expect(body.data).toHaveLength(2);
      expect(body.data[0].role).toBe("user");
      expect(body.data[0].content).toBe("Test message");
      expect(body.data[1].role).toBe("assistant");
      expect(body.data[1].tokensIn).toBeGreaterThan(0);
      expect(body.data[1].tokensOut).toBeGreaterThan(0);
      expect(body.data[1].cost).toBeGreaterThan(0);
    });
  });

  describe("GET /api/chats/:chatId/messages", () => {
    it("returns paginated messages", async () => {
      const chatId = await createChat();

      // Create messages via the API
      const postRes = await request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Hello" }),
      });
      await postRes.text();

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

      // Create messages
      const postRes = await request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Find this message" }),
      });
      await postRes.text();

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

      // Create messages
      const postRes = await request(`/api/chats/${chatId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Will be deleted" }),
      });
      await postRes.text();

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
