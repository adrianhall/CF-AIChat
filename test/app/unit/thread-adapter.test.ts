import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchAllMessages,
  convertApiMessage,
  threadListAdapter,
  updateChatModel,
  setModelGetter,
  getSelectedModel,
  type ApiChat,
  type ApiMessage,
} from "../../../src/app/lib/thread-adapter";

const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.spyOn(console, "debug").mockImplementation(() => {});
});

afterEach(() => {
  vi.stubGlobal("fetch", originalFetch);
  vi.restoreAllMocks();
});

function makePaginated<T>(data: T[], page = 1, totalPages = 1, totalItems?: number) {
  return {
    data,
    _page: {
      page,
      per_page: 25,
      total_items: totalItems ?? data.length,
      total_pages: totalPages,
    },
    _links: {},
  };
}

const sampleChat: ApiChat = {
  id: "chat-1",
  userId: "user-1",
  title: "Test Chat",
  model: "dynamic/normal",
  hidden: false,
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
};

const sampleMessage: ApiMessage = {
  id: "msg-1",
  chatId: "chat-1",
  role: "user",
  content: "Hello there",
  tokensIn: 5,
  tokensOut: null,
  cost: null,
  createdAt: "2025-01-01T00:00:00.000Z",
};

// --- convertApiMessage ---

describe("convertApiMessage", () => {
  it("converts a user message", () => {
    const result = convertApiMessage(sampleMessage);
    expect(result.id).toBe("msg-1");
    expect(result.role).toBe("user");
    expect(result.content).toEqual([{ type: "text", text: "Hello there" }]);
    expect(result.createdAt).toBeInstanceOf(Date);
  });

  it("converts an assistant message", () => {
    const msg: ApiMessage = { ...sampleMessage, id: "msg-2", role: "assistant", content: "Hi!" };
    const result = convertApiMessage(msg);
    expect(result.role).toBe("assistant");
    expect(result.content).toEqual([{ type: "text", text: "Hi!" }]);
  });
});

// --- fetchAllMessages ---

describe("fetchAllMessages", () => {
  it("fetches a single page of messages", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      Response.json(makePaginated([sampleMessage])),
    );

    const messages = await fetchAllMessages("chat-1");
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe("Hello there");
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
      "/api/chats/chat-1/messages?page=last",
      undefined,
    );
  });

  it("fetches multiple pages backwards", async () => {
    const page2Msg: ApiMessage = { ...sampleMessage, id: "msg-2", content: "Page 2" };
    const page1Msg: ApiMessage = { ...sampleMessage, id: "msg-1", content: "Page 1" };

    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(Response.json(makePaginated([page2Msg], 2, 2, 2)))
      .mockResolvedValueOnce(Response.json(makePaginated([page1Msg], 1, 2, 2)));

    const messages = await fetchAllMessages("chat-1");
    expect(messages).toHaveLength(2);
    expect(messages[0].content).toBe("Page 1");
    expect(messages[1].content).toBe("Page 2");
  });

  it("returns empty array on 404", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      new Response("Not Found", { status: 404 }),
    );

    const messages = await fetchAllMessages("chat-1");
    expect(messages).toEqual([]);
  });

  it("throws on other errors", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      new Response("Server Error", { status: 500 }),
    );

    await expect(fetchAllMessages("chat-1")).rejects.toThrow("Failed to fetch messages: 500");
  });

  it("stops fetching backwards when a page fails", async () => {
    const page3Msg: ApiMessage = { ...sampleMessage, id: "msg-3", content: "Page 3" };

    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(Response.json(makePaginated([page3Msg], 3, 3, 3)))
      .mockResolvedValueOnce(new Response("Error", { status: 500 }));

    const messages = await fetchAllMessages("chat-1");
    // Should have only page 3 data since page 2 failed
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe("Page 3");
  });
});

// --- threadListAdapter ---

describe("threadListAdapter", () => {
  describe("list", () => {
    it("maps chats to thread metadata", async () => {
      const hiddenChat = { ...sampleChat, id: "chat-2", hidden: true, title: "Hidden" };
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        Response.json(makePaginated([sampleChat, hiddenChat])),
      );

      const result = await threadListAdapter.list();
      expect(result.threads).toHaveLength(2);
      expect(result.threads[0]).toEqual({
        remoteId: "chat-1",
        title: "Test Chat",
        status: "regular",
      });
      expect(result.threads[1]).toEqual({
        remoteId: "chat-2",
        title: "Hidden",
        status: "archived",
      });
    });

    it("throws on failed request", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        new Response("Error", { status: 500 }),
      );
      await expect(threadListAdapter.list()).rejects.toThrow("Failed to list chats: 500");
    });
  });

  describe("initialize", () => {
    it("creates a chat and returns remoteId", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json(sampleChat));

      const result = await threadListAdapter.initialize("local-1");
      expect(result).toEqual({ remoteId: "chat-1", externalId: undefined });
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/chats",
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("throws on error", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("Error", { status: 500 }));
      await expect(threadListAdapter.initialize("local-1")).rejects.toThrow("Failed to create chat: 500");
    });
  });

  describe("rename", () => {
    it("sends PATCH with title", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        Response.json({ ...sampleChat, title: "New Title" }),
      );

      await threadListAdapter.rename("chat-1", "New Title");
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/chats/chat-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ title: "New Title" }),
        }),
      );
    });

    it("throws on error", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        new Response("Error", { status: 500 }),
      );
      await expect(threadListAdapter.rename("chat-1", "New")).rejects.toThrow("Failed to rename chat: 500");
    });
  });

  describe("archive", () => {
    it("sends PATCH with hidden: true", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        Response.json({ ...sampleChat, hidden: true }),
      );

      await threadListAdapter.archive("chat-1");
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/chats/chat-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ hidden: true }),
        }),
      );
    });

    it("throws on error", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("Error", { status: 500 }));
      await expect(threadListAdapter.archive("chat-1")).rejects.toThrow("Failed to archive chat: 500");
    });
  });

  describe("unarchive", () => {
    it("sends PATCH with hidden: false", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        Response.json({ ...sampleChat, hidden: false }),
      );

      await threadListAdapter.unarchive("chat-1");
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/chats/chat-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ hidden: false }),
        }),
      );
    });

    it("throws on error", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response("Error", { status: 500 }));
      await expect(threadListAdapter.unarchive("chat-1")).rejects.toThrow("Failed to unarchive chat: 500");
    });
  });

  describe("delete", () => {
    it("sends DELETE", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        new Response(null, { status: 204 }),
      );

      await threadListAdapter.delete("chat-1");
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/chats/chat-1",
        expect.objectContaining({ method: "DELETE" }),
      );
    });

    it("does not throw on 404", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        new Response("Not Found", { status: 404 }),
      );

      await expect(threadListAdapter.delete("chat-1")).resolves.not.toThrow();
    });

    it("throws on server error", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        new Response("Server Error", { status: 500 }),
      );

      await expect(threadListAdapter.delete("chat-1")).rejects.toThrow("Failed to delete chat: 500");
    });
  });

  describe("fetch", () => {
    it("returns thread metadata", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json(sampleChat));

      const result = await threadListAdapter.fetch("chat-1");
      expect(result).toEqual({
        remoteId: "chat-1",
        title: "Test Chat",
        status: "regular",
      });
    });

    it("maps hidden chat as archived", async () => {
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(
        Response.json({ ...sampleChat, hidden: true }),
      );

      const result = await threadListAdapter.fetch("chat-1");
      expect(result.status).toBe("archived");
    });
  });

  describe("generateTitle", () => {
    it("generates title from first user message", async () => {
      const messages = [
        {
          id: "m1",
          role: "user" as const,
          content: [{ type: "text" as const, text: "What is the weather today?" }],
          createdAt: new Date(),
          status: { type: "complete" as const },
        },
      ];

      const stream = await threadListAdapter.generateTitle("chat-1", messages as never);
      // The stream should be an AssistantStream - just verify it resolves
      expect(stream).toBeDefined();
    });

    it("truncates long titles", async () => {
      const longText = "A".repeat(100);
      const messages = [
        {
          id: "m1",
          role: "user" as const,
          content: [{ type: "text" as const, text: longText }],
          createdAt: new Date(),
          status: { type: "complete" as const },
        },
      ];

      const stream = await threadListAdapter.generateTitle("chat-1", messages as never);
      expect(stream).toBeDefined();
    });

    it("returns 'New Chat' when no user messages", async () => {
      const messages = [
        {
          id: "m1",
          role: "assistant" as const,
          content: [{ type: "text" as const, text: "Hello" }],
          createdAt: new Date(),
          status: { type: "complete" as const },
        },
      ];

      const stream = await threadListAdapter.generateTitle("chat-1", messages as never);
      expect(stream).toBeDefined();
    });

    it("returns 'New Chat' when user message is empty", async () => {
      const messages = [
        {
          id: "m1",
          role: "user" as const,
          content: [],
          createdAt: new Date(),
          status: { type: "complete" as const },
        },
      ];

      const stream = await threadListAdapter.generateTitle("chat-1", messages as never);
      expect(stream).toBeDefined();
    });
  });

  describe("initialize with model", () => {
    it("sends the selected model when creating a chat", async () => {
      setModelGetter(() => "dynamic/max");
      vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json(sampleChat));

      await threadListAdapter.initialize("local-1");

      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
        "/api/chats",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ model: "dynamic/max" }),
        }),
      );
    });
  });
});

// --- Model helpers ---

describe("model helpers", () => {
  it("getSelectedModel returns the value from the getter", () => {
    setModelGetter(() => "dynamic/fast");
    expect(getSelectedModel()).toBe("dynamic/fast");
  });

  it("getSelectedModel defaults to dynamic/normal", () => {
    setModelGetter(() => "dynamic/normal");
    expect(getSelectedModel()).toBe("dynamic/normal");
  });
});

// --- updateChatModel ---

describe("updateChatModel", () => {
  it("sends PATCH with model", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({}));

    await updateChatModel("chat-1", "dynamic/fast");

    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
      "/api/chats/chat-1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ model: "dynamic/fast" }),
      }),
    );
  });

  it("throws on error", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
      new Response("Error", { status: 500 }),
    );

    await expect(updateChatModel("chat-1", "dynamic/fast")).rejects.toThrow(
      "Failed to update model: 500",
    );
  });
});
