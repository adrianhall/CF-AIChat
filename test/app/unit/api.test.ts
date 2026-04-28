import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiFetch } from "../../../src/app/lib/api";

describe("apiFetch", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.stubGlobal("fetch", originalFetch);
    vi.restoreAllMocks();
  });

  it("logs request and JSON response", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      Response.json({ id: "chat-1" }),
    );

    const res = await apiFetch("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Test" }),
    });

    expect(res.ok).toBe(true);
    expect(console.debug).toHaveBeenCalledWith(
      "[api] → POST /api/chats",
      { title: "Test" },
    );
    expect(console.debug).toHaveBeenCalledWith(
      "[api] ← 200 /api/chats",
      { id: "chat-1" },
    );
  });

  it("logs GET requests without body", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json([]));

    await apiFetch("/api/chats");

    expect(console.debug).toHaveBeenCalledWith("[api] → GET /api/chats", "");
  });

  it("logs SSE stream responses without cloning body", async () => {
    const stream = new ReadableStream();
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    await apiFetch("/api/chats/c1/messages", {
      method: "POST",
      body: JSON.stringify({ content: "hi" }),
    });

    expect(console.debug).toHaveBeenCalledWith("[api] ← 200 /api/chats/c1/messages (SSE stream)");
  });

  it("handles non-JSON response body gracefully", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      new Response("plain text", { status: 200 }),
    );

    await apiFetch("/api/health");

    expect(console.debug).toHaveBeenCalledWith("[api] ← 200 /api/health", "plain text");
  });
});
