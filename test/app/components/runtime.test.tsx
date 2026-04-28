import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { ChatRuntimeProvider } from "../../../src/app/providers/runtime";
import { ModelProvider } from "../../../src/app/providers/model";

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
      <ChatRuntimeProvider>{children}</ChatRuntimeProvider>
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
