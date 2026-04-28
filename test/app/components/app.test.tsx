import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../../src/app/App";

describe("App", () => {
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
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ data: [], _page: { page: 1, per_page: 25, total_items: 0, total_pages: 1 }, _links: {} }),
    ));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.classList.remove("dark");
  });

  it("renders the main layout", async () => {
    render(<App />);
    expect(screen.getByText("AI Chat")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Hello there")).toBeInTheDocument();
    });
  });

  it("renders the sidebar toggle", async () => {
    const user = userEvent.setup();
    render(<App />);

    // Sidebar starts open, click close
    const closeBtn = screen.getByLabelText("Close sidebar");
    await user.click(closeBtn);

    // Now should show open button
    expect(screen.getByLabelText("Open sidebar")).toBeInTheDocument();
  });

  it("renders the composer", async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Ask Cloudflare")).toBeInTheDocument();
    });
  });
});
