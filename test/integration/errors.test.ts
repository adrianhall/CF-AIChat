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

/** Make a request without any auth header. */
function requestUnauthenticated(path: string, init?: RequestInit) {
  return app.fetch(new Request(`http://localhost${path}`, init), env);
}

describe("Error handling (RFC 9457)", () => {
  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(messages);
    await db.delete(chats);
    await db.delete(users);
  });

  it("returns RFC 9457 shape for 404", async () => {
    const id = generateUlid();
    const res = await request(`/api/chats/${id}`);

    expect(res.status).toBe(404);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.type).toBe("about:blank");
    expect(body.title).toBe("Not Found");
    expect(body.status).toBe(404);
    expect(body.detail).toContain(id);
    expect(body.instance).toBe(`/api/chats/${id}`);
  });

  it("returns RFC 9457 shape for 400", async () => {
    const res = await request("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "invalid" }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.type).toBe("about:blank");
    expect(body.title).toBe("Bad Request");
    expect(body.status).toBe(400);
    expect(body.detail).toBeDefined();
    expect(body.instance).toBe("/api/chats");
  });

  it("returns RFC 9457 shape for 401 when auth header is missing", async () => {
    const res = await requestUnauthenticated("/api/chats");

    expect(res.status).toBe(401);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.type).toBe("about:blank");
    expect(body.title).toBe("Unauthorized");
    expect(body.status).toBe(401);
    expect(body.detail).toBeDefined();
    expect(body.instance).toBe("/api/chats");
  });

  it("health endpoint works without authentication", async () => {
    const res = await requestUnauthenticated("/api/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body.timestamp).toBeDefined();
  });

  it("handles invalid JSON body gracefully on POST /api/chats", async () => {
    const res = await request("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json",
    });

    // Should succeed with defaults since catch returns {}
    expect(res.status).toBe(201);
  });

  it("handles invalid JSON body gracefully on PUT /api/chats/:id", async () => {
    const id = generateUlid();
    const res = await request(`/api/chats/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: "not json",
    });

    // Should create with defaults since catch returns {}
    expect(res.status).toBe(201);
  });

  it("handles invalid JSON body gracefully on POST /api/chats/:chatId/messages", async () => {
    // First create a chat
    const createRes = await request("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const chat = (await createRes.json()) as Record<string, unknown>;

    // Send invalid JSON to messages endpoint
    const res = await request(`/api/chats/${chat.id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json",
    });

    // Should return 400 because content is missing
    expect(res.status).toBe(400);
  });
});
