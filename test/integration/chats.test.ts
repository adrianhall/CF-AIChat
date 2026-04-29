import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../src/db";
import { chats, messages, users } from "../../src/db/schema";
import { generateUlid } from "../../src/lib/ulid";
import app from "../../src/worker";

const TEST_EMAIL = "testuser@example.com";
const AUTH_HEADER = "Cf-Access-Authenticated-User-Email";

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

/** Make a request as a different user. */
function requestAs(email: string, path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set(AUTH_HEADER, email);
  return app.fetch(
    new Request(`http://localhost${path}`, { ...init, headers }),
    env,
  );
}

describe("Chat API", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(messages);
    await db.delete(chats);
    await db.delete(users);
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

    it("returns 403 when another user tries to update the chat", async () => {
      // Create as default user
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Owner's Chat" }),
      });
      const created = await createRes.json();

      // Try to update as different user
      const res = await requestAs("other@example.com", `/api/chats/${created.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Hijacked" }),
      });

      expect(res.status).toBe(403);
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

    it("only returns chats for the authenticated user", async () => {
      // Create chats as default user
      await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "User A Chat" }),
      });

      // Create chats as different user
      await requestAs("other@example.com", "/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "User B Chat" }),
      });

      // Default user should only see their own chat
      const res = await request("/api/chats");
      const body = await res.json();
      expect(body.data).toHaveLength(1);
      expect(body.data[0].title).toBe("User A Chat");

      // Other user should only see their own chat
      const resB = await requestAs("other@example.com", "/api/chats");
      const bodyB = await resB.json();
      expect(bodyB.data).toHaveLength(1);
      expect(bodyB.data[0].title).toBe("User B Chat");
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

    it("returns 403 when another user tries to access the chat", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Private Chat" }),
      });
      const created = await createRes.json();

      const res = await requestAs("other@example.com", `/api/chats/${created.id}`);
      expect(res.status).toBe(403);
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

    it("returns 403 when another user tries to update the chat", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Owner Only" }),
      });
      const created = await createRes.json();

      const res = await requestAs("other@example.com", `/api/chats/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Hijacked" }),
      });

      expect(res.status).toBe(403);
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

    it("returns 403 when another user tries to delete the chat", async () => {
      const createRes = await request("/api/chats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const created = await createRes.json();

      const res = await requestAs("other@example.com", `/api/chats/${created.id}`, {
        method: "DELETE",
      });

      expect(res.status).toBe(403);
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

    it("returns 403 when another user tries to access stats", async () => {
      const chatId = await createChatWithId();
      const res = await requestAs("other@example.com", `/api/chats/${chatId}/stats`);
      expect(res.status).toBe(403);
    });
  });
});
