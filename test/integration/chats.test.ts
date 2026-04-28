import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../src/db";
import { chats, messages } from "../../src/db/schema";
import { generateUlid, ANONYMOUS_USER_ID } from "../../src/lib/ulid";
import app from "../../src/worker";

function request(path: string, init?: RequestInit) {
  return app.fetch(new Request(`http://localhost${path}`, init), env);
}

describe("Chat API", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(messages);
    await db.delete(chats);
  });

  describe("POST /api/chats", () => {
    it("creates a chat with defaults", async () => {
      const res = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.id).toBeDefined();
      expect(body.title).toBe("New Chat");
      expect(body.model).toBe("dynamic/normal");
      expect(body.hidden).toBe(false);
      expect(res.headers.get("Location")).toBe(`/api/chats/${body.id}`);
      expect(res.headers.get("Link")).toContain('rel="self"');
    });

    it("creates a chat with custom values", async () => {
      const res = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "My Chat",
          model: "dynamic/fast",
          hidden: true,
        }),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.title).toBe("My Chat");
      expect(body.model).toBe("dynamic/fast");
      expect(body.hidden).toBe(true);
    });

    it("rejects invalid model", async () => {
      const res = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "invalid" }),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.title).toBe("Bad Request");
      expect(body.status).toBe(400);
    });

    it("rejects empty title", async () => {
      const res = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "" }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe("PUT /api/chats/:id", () => {
    it("creates a new chat when id doesn't exist", async () => {
      const id = generateUlid();
      const res = await request(`/api/chats/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "PUT Created" }),
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.id).toBe(id);
      expect(body.title).toBe("PUT Created");
    });

    it("updates an existing chat", async () => {
      // Create first
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Original" }),
      });
      const created = await createRes.json();

      // Update
      const res = await request(`/api/chats/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Updated" }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.title).toBe("Updated");
    });

    it("rejects empty title", async () => {
      const id = generateUlid();
      const res = await request(`/api/chats/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "" }),
      });

      expect(res.status).toBe(400);
    });

    it("rejects invalid model", async () => {
      const id = generateUlid();
      const res = await request(`/api/chats/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4" }),
      });

      expect(res.status).toBe(400);
    });

    it("rejects invalid ULID", async () => {
      const res = await request("/api/chats/not-a-ulid", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Test" }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/chats", () => {
    it("returns empty list when no chats", async () => {
      const res = await request("/api/chats");
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.data).toEqual([]);
      expect(body._page.total_items).toBe(0);
      expect(body._page.page).toBe(1);
    });

    it("returns paginated chats", async () => {
      // Create 3 chats
      for (let i = 0; i < 3; i++) {
        await request("/api/chats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: `Chat ${i}` }),
        });
      }

      const res = await request("/api/chats");
      const body = await res.json();
      expect(body.data).toHaveLength(3);
      expect(body._page.total_items).toBe(3);
    });

    it("excludes hidden chats by default", async () => {
      await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Visible" }),
      });
      await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Hidden", hidden: true }),
      });

      const res = await request("/api/chats");
      const body = await res.json();
      expect(body.data).toHaveLength(1);
    });

    it("includes hidden chats with include_hidden=true", async () => {
      await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Visible" }),
      });
      await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Hidden", hidden: true }),
      });

      const res = await request("/api/chats?include_hidden=true");
      const body = await res.json();
      expect(body.data).toHaveLength(2);
      expect(body._links.self.href).toContain("include_hidden=true");
    });

    it("supports ?page=last", async () => {
      await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      const res = await request("/api/chats?page=last");
      const body = await res.json();
      expect(body._page.page).toBe(1);
    });

    it("rejects invalid page", async () => {
      const res = await request("/api/chats?page=abc");
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/chats/:id", () => {
    it("returns a chat", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Get Me" }),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.title).toBe("Get Me");
    });

    it("returns 404 for non-existent chat", async () => {
      const res = await request(`/api/chats/${generateUlid()}`);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.type).toBe("about:blank");
      expect(body.status).toBe(404);
    });
  });

  describe("PATCH /api/chats/:id", () => {
    it("updates only the title", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Original", model: "dynamic/fast" }),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Renamed" }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.title).toBe("Renamed");
      expect(body.model).toBe("dynamic/fast");
      expect(body.hidden).toBe(false);
    });

    it("updates only hidden (archive)", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Archivable" }),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden: true }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.hidden).toBe(true);
      expect(body.title).toBe("Archivable");
    });

    it("unarchives a chat", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden: true }),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden: false }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.hidden).toBe(false);
    });

    it("updates multiple fields at once", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "New Title", model: "dynamic/max", hidden: true }),
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.title).toBe("New Title");
      expect(body.model).toBe("dynamic/max");
      expect(body.hidden).toBe(true);
    });

    it("rejects empty body", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.detail).toContain("at least one of");
    });

    it("returns 404 for non-existent chat", async () => {
      const res = await request(`/api/chats/${generateUlid()}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Nope" }),
      });

      expect(res.status).toBe(404);
    });

    it("rejects invalid title", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "" }),
      });

      expect(res.status).toBe(400);
    });

    it("rejects invalid model", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "invalid" }),
      });

      expect(res.status).toBe(400);
    });

    it("updates updatedAt timestamp", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const created = await createRes.json();

      // Small delay to ensure timestamp difference
      await new Promise((r) => setTimeout(r, 10));

      const res = await request(`/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Updated Title" }),
      });

      const body = await res.json();
      expect(body.updatedAt).not.toBe(created.updatedAt);
    });
  });

  describe("DELETE /api/chats/:id", () => {
    it("deletes a chat", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const created = await createRes.json();

      const res = await request(`/api/chats/${created.id}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(204);

      // Verify it's gone
      const getRes = await request(`/api/chats/${created.id}`);
      expect(getRes.status).toBe(404);
    });

    it("returns 404 for non-existent chat", async () => {
      const res = await request(`/api/chats/${generateUlid()}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/chats/:id/stats", () => {
    async function createChatWithId(): Promise<string> {
      const res = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = await res.json();
      return body.id;
    }

    it("returns zero stats for a chat with no messages", async () => {
      const chatId = await createChatWithId();
      const res = await request(`/api/chats/${chatId}/stats`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        tokensIn: 0,
        tokensOut: 0,
        totalCost: 0,
        messageCount: 0,
      });
    });

    it("returns aggregated stats for a chat with messages", async () => {
      const chatId = await createChatWithId();
      const db = createDb(env.DB);
      // Directly insert messages with usage data
      await db.insert(messages).values([
        {
          id: generateUlid(),
          chatId,
          role: "user",
          content: "Hello",
          createdAt: new Date().toISOString(),
        },
        {
          id: generateUlid(),
          chatId,
          role: "assistant",
          content: "Hi!",
          tokensIn: 10,
          tokensOut: 20,
          cost: 0.001,
          createdAt: new Date().toISOString(),
        },
        {
          id: generateUlid(),
          chatId,
          role: "user",
          content: "More?",
          createdAt: new Date().toISOString(),
        },
        {
          id: generateUlid(),
          chatId,
          role: "assistant",
          content: "Sure!",
          tokensIn: 15,
          tokensOut: 25,
          cost: 0.002,
          createdAt: new Date().toISOString(),
        },
      ]);

      const res = await request(`/api/chats/${chatId}/stats`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.tokensIn).toBe(25);
      expect(body.tokensOut).toBe(45);
      expect(body.totalCost).toBeCloseTo(0.003, 6);
      expect(body.messageCount).toBe(4);
    });

    it("returns 404 for non-existent chat", async () => {
      const res = await request(`/api/chats/${generateUlid()}/stats`);
      expect(res.status).toBe(404);
    });
  });
});
