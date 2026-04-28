import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sidebar } from "../../../src/app/components/sidebar";
import { TestRuntimeProvider, TestThreadListRuntimeProvider, type SeededThread } from "../helpers/test-runtime";
import { ThemeProvider } from "../../../src/app/providers/theme";

function renderSidebar(props: { open: boolean; onToggle?: () => void }) {
  return render(
    <ThemeProvider>
      <TestRuntimeProvider>
        <Sidebar open={props.open} onToggle={props.onToggle ?? vi.fn()} />
      </TestRuntimeProvider>
    </ThemeProvider>,
  );
}

function renderSidebarWithThreads(threads: SeededThread[], props?: { open?: boolean }) {
  return render(
    <ThemeProvider>
      <TestThreadListRuntimeProvider threads={threads}>
        <Sidebar open={props?.open ?? true} onToggle={vi.fn()} />
      </TestThreadListRuntimeProvider>
    </ThemeProvider>,
  );
}

describe("Sidebar", () => {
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
    document.documentElement.classList.remove("dark");
  });

  it("renders the AI Chat branding", () => {
    renderSidebar({ open: true });
    expect(screen.getByText("AI Chat")).toBeInTheDocument();
  });

  it("renders the New chat button", () => {
    renderSidebar({ open: true });
    expect(screen.getByText("New chat")).toBeInTheDocument();
  });

  it("renders the theme toggle", () => {
    renderSidebar({ open: true });
    expect(screen.getByText("Theme")).toBeInTheDocument();
    expect(screen.getByLabelText("System theme")).toBeInTheDocument();
  });

  it("renders close button when open", () => {
    renderSidebar({ open: true });
    expect(screen.getByLabelText("Close sidebar")).toBeInTheDocument();
  });

  it("renders open button when closed", () => {
    renderSidebar({ open: false });
    expect(screen.getByLabelText("Open sidebar")).toBeInTheDocument();
  });

  it("calls onToggle when close button is clicked", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    renderSidebar({ open: true, onToggle });

    await user.click(screen.getByLabelText("Close sidebar"));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("calls onToggle when open button is clicked", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    renderSidebar({ open: false, onToggle });

    await user.click(screen.getByLabelText("Open sidebar"));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("has correct data-open attribute", () => {
    const { container } = renderSidebar({ open: true });
    const aside = container.querySelector("aside");
    expect(aside).toHaveAttribute("data-open", "true");
  });

  it("has correct data-open attribute when closed", () => {
    const { container } = renderSidebar({ open: false });
    const aside = container.querySelector("aside");
    expect(aside).toHaveAttribute("data-open", "false");
  });

  it("renders overlay when open", () => {
    renderSidebar({ open: true });
    // The overlay is an aria-hidden div
    const overlay = document.querySelector("[aria-hidden='true']");
    expect(overlay).toBeInTheDocument();
  });

  it("renders regular thread items from the thread list", async () => {
    renderSidebarWithThreads([
      { remoteId: "t1", title: "My First Chat", status: "regular" },
      { remoteId: "t2", title: "Another Chat", status: "regular" },
    ]);

    await waitFor(() => {
      expect(screen.getByText("My First Chat")).toBeInTheDocument();
    });
    expect(screen.getByText("Another Chat")).toBeInTheDocument();
  });

  it("renders archive and delete buttons on regular thread items", async () => {
    renderSidebarWithThreads([
      { remoteId: "t1", title: "Chat to archive", status: "regular" },
    ]);

    await waitFor(() => {
      expect(screen.getByText("Chat to archive")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Archive chat")).toBeInTheDocument();
    expect(screen.getByLabelText("Delete chat")).toBeInTheDocument();
  });

  it("renders archived thread items", async () => {
    renderSidebarWithThreads([
      { remoteId: "t1", title: "Archived conversation", status: "archived" },
    ]);

    await waitFor(() => {
      expect(screen.getByText("Archived conversation")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Unarchive chat")).toBeInTheDocument();
  });

  it("renders both regular and archived thread items", async () => {
    renderSidebarWithThreads([
      { remoteId: "t1", title: "Active Chat", status: "regular" },
      { remoteId: "t2", title: "Old Chat", status: "archived" },
    ]);

    await waitFor(() => {
      expect(screen.getByText("Active Chat")).toBeInTheDocument();
    });
    expect(screen.getByText("Old Chat")).toBeInTheDocument();
    expect(screen.getByLabelText("Archive chat")).toBeInTheDocument();
    expect(screen.getByLabelText("Unarchive chat")).toBeInTheDocument();
  });
});
