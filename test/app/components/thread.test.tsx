import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { ChatThread } from "../../../src/app/components/thread";
import { TestRuntimeProvider } from "../helpers/test-runtime";
import { ModelProvider } from "../../../src/app/providers/model";
import type { ReactNode } from "react";

function Providers({ children }: { children: ReactNode }) {
  return (
    <ModelProvider>
      <TestRuntimeProvider>{children}</TestRuntimeProvider>
    </ModelProvider>
  );
}

describe("ChatThread", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
    });
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the welcome state with Cloudflare branding", async () => {
    render(
      <Providers>
        <ChatThread />
      </Providers>,
    );

    await waitFor(() => {
      expect(screen.getByText("Hello there")).toBeInTheDocument();
    });
    expect(screen.getByText("Where would you like to start?")).toBeInTheDocument();
  });

  it("renders the Ask Cloudflare placeholder", async () => {
    render(
      <Providers>
        <ChatThread />
      </Providers>,
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText("Ask Cloudflare")).toBeInTheDocument();
    });
  });

  it("renders the model selector", async () => {
    render(
      <Providers>
        <ChatThread />
      </Providers>,
    );

    await waitFor(() => {
      expect(screen.getByText("Normal")).toBeInTheDocument();
    });
  });

  it("does not render microphone, tools, or attachment buttons", async () => {
    render(
      <Providers>
        <ChatThread />
      </Providers>,
    );

    await waitFor(() => {
      expect(screen.getByPlaceholderText("Ask Cloudflare")).toBeInTheDocument();
    });

    expect(screen.queryByLabelText("Voice mode")).not.toBeInTheDocument();
    expect(screen.queryByText("Tools")).not.toBeInTheDocument();
  });

  it("renders the disclaimer text when thread has messages", async () => {
    render(
      <Providers>
        <ChatThread />
      </Providers>,
    );

    await waitFor(() => {
      expect(screen.getByText("Hello there")).toBeInTheDocument();
    });

    expect(screen.queryByText(/AI-generated/)).not.toBeInTheDocument();
  });

  it("renders messages when thread is not empty", async () => {
    const initialMessages = [
      {
        role: "user" as const,
        content: [{ type: "text" as const, text: "Hi there" }],
      },
      {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: "Hello! How can I help?" }],
      },
    ];

    render(
      <ModelProvider>
        <TestRuntimeProvider initialMessages={initialMessages}>
          <ChatThread />
        </TestRuntimeProvider>
      </ModelProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Hi there")).toBeInTheDocument();
    });
    expect(screen.getByText(/Hello! How can I help/)).toBeInTheDocument();
    expect(screen.getByText(/AI-generated/)).toBeInTheDocument();
  });
});
