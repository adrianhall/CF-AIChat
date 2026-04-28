import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  type ChatModelAdapter,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { ChatThread } from "../../../src/app/components/thread";
import { TestRuntimeProvider } from "../helpers/test-runtime";
import { ModelProvider } from "../../../src/app/providers/model";
import { UsageProvider } from "../../../src/app/providers/usage";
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

  it("does not show typing indicator when thread is idle", async () => {
    const initialMessages = [
      {
        role: "user" as const,
        content: [{ type: "text" as const, text: "Hi" }],
      },
      {
        role: "assistant" as const,
        content: [{ type: "text" as const, text: "Hello!" }],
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
      expect(screen.getByText("Hi")).toBeInTheDocument();
    });

    expect(screen.queryByRole("status", { name: "Assistant is thinking" })).not.toBeInTheDocument();
  });

  it("shows typing indicator while assistant is running", async () => {
    const user = userEvent.setup();

    // Adapter that hangs indefinitely so the thread stays in running state
    const hangingAdapter: ChatModelAdapter = {
      async *run() {
        await new Promise<void>(() => {});
        yield { content: [{ type: "text" as const, text: "never" }] };
      },
    };

    const initialMessages: ThreadMessageLike[] = [
      {
        role: "user",
        content: [{ type: "text", text: "Earlier question" }],
      },
      {
        role: "assistant",
        content: [{ type: "text", text: "Earlier answer" }],
      },
    ];

    function HangingProvider({ children }: { children: ReactNode }) {
      const runtime = useLocalRuntime(hangingAdapter, { initialMessages });
      return (
        <UsageProvider>
          <AssistantRuntimeProvider runtime={runtime}>
            {children}
          </AssistantRuntimeProvider>
        </UsageProvider>
      );
    }

    render(
      <ModelProvider>
        <HangingProvider>
          <ChatThread />
        </HangingProvider>
      </ModelProvider>,
    );

    // Wait for thread to render with messages
    await waitFor(() => {
      expect(screen.getByText("Earlier question")).toBeInTheDocument();
    });

    // Type and send a message to trigger the running state
    const input = screen.getByPlaceholderText("Ask Cloudflare");
    await user.click(input);
    await user.type(input, "New question");
    await user.keyboard("{Enter}");

    // The typing indicator should appear while the adapter hangs
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Assistant is thinking" })).toBeInTheDocument();
    });
  });
});
