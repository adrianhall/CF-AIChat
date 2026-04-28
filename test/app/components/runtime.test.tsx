import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import {
  ChatRuntimeProvider,
  loadChatModel,
  loadThreadHistory,
} from "../../../src/app/providers/runtime";
import { ModelProvider } from "../../../src/app/providers/model";
import { UsageProvider } from "../../../src/app/providers/usage";
import type { ApiChat, ApiMessage } from "../../../src/app/lib/thread-adapter";

function makePaginated<T>(data: T[], page = 1, totalPages = 1, totalItems?: number) {
  return {
    data,
    _page: { page, per_page: 25, total_items: totalItems ?? data.length, total_pages: totalPages },
    _links: {},
  };
}

function Wrapper({ children }: { children: React.ReactNode }) {
  return (
    <ModelProvider>
      <UsageProvider>
        <ChatRuntimeProvider>{children}</ChatRuntimeProvider>
      </UsageProvider>
    </ModelProvider>
  );
}

describe("ChatRuntimeProvider", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json(makePaginated([])),
    ));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders children", () => {
    render(
      <Wrapper>
        <div data-testid="child">Hello</div>
      </Wrapper>,
    );
    expect(screen.getByTestId("child")).toBeInTheDocument();
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  it("calls the list API on mount", () => {
    render(
      <Wrapper>
        <div>Content</div>
      </Wrapper>,
    );

    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith("/api/chats?include_hidden=true", undefined);
  });

  it("loads threads from the API with existing chats", async () => {
    const chats = [
      { id: "chat-1", userId: "u1", title: "First Chat", model: "dynamic/normal", hidden: false, createdAt: "2025-01-01T00:00:00Z", updatedAt: "2025-01-01T00:00:00Z" },
    ];
    vi.mocked(globalThis.fetch).mockResolvedValue(
      Response.json(makePaginated(chats)),
    );

    render(
      <Wrapper>
        <div data-testid="child">Content</div>
      </Wrapper>,
    );

    await waitFor(() => {
      expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith("/api/chats?include_hidden=true", undefined);
    });
  });
});

// ---------------------------------------------------------------------------
// Extracted helper functions
// ---------------------------------------------------------------------------

describe("loadChatModel", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.stubGlobal("fetch", originalFetch);
    vi.restoreAllMocks();
  });

  it("calls setModel when the API returns a valid model", async () => {
    const chat: ApiChat = {
      id: "chat-1",
      userId: "u1",
      title: "Test",
      model: "dynamic/fast",
      hidden: false,
      createdAt: "2025-01-01T00:00:00Z",
      updatedAt: "2025-01-01T00:00:00Z",
    };
    vi.mocked(globalThis.fetch).mockResolvedValue(Response.json(chat));

    const setModel = vi.fn();
    await loadChatModel("chat-1", setModel);

    expect(setModel).toHaveBeenCalledWith("dynamic/fast");
  });

  it("does not call setModel when API returns non-ok response", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(null, { status: 404 }),
    );

    const setModel = vi.fn();
    await loadChatModel("missing-id", setModel);

    expect(setModel).not.toHaveBeenCalled();
  });

  it("does not call setModel when chat has no model field", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      Response.json({ id: "chat-1" }),
    );

    const setModel = vi.fn();
    await loadChatModel("chat-1", setModel);

    expect(setModel).not.toHaveBeenCalled();
  });
});

describe("loadThreadHistory", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.stubGlobal("fetch", originalFetch);
    vi.restoreAllMocks();
  });

  it("returns without fetching when remoteId is undefined", async () => {
    const { repo, apiMessages } = await loadThreadHistory(undefined);
    expect(repo).toBeDefined();
    expect(apiMessages).toEqual([]);
    expect(vi.mocked(globalThis.fetch)).not.toHaveBeenCalled();
  });

  it("fetches messages for a valid remoteId", async () => {
    const messages: ApiMessage[] = [
      {
        id: "msg-1",
        chatId: "chat-1",
        role: "user",
        content: "Hello",
        tokensIn: null,
        tokensOut: null,
        cost: null,
        createdAt: "2025-01-01T00:00:00Z",
      },
      {
        id: "msg-2",
        chatId: "chat-1",
        role: "assistant",
        content: "Hi there!",
        tokensIn: 5,
        tokensOut: 10,
        cost: 0.001,
        createdAt: "2025-01-01T00:00:01Z",
      },
    ];

    vi.mocked(globalThis.fetch).mockResolvedValue(
      Response.json(makePaginated(messages, 1, 1, 2)),
    );

    const { repo, apiMessages } = await loadThreadHistory("chat-1");
    expect(repo).toBeDefined();
    expect(apiMessages).toHaveLength(2);
    expect(apiMessages[1].tokensIn).toBe(5);
    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
      "/api/chats/chat-1/messages?page=last",
      undefined,
    );
  });

  it("returns empty repository when API returns 404", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(null, { status: 404 }),
    );

    const { repo, apiMessages } = await loadThreadHistory("missing-chat");
    expect(repo).toBeDefined();
    expect(apiMessages).toEqual([]);
  });
});
