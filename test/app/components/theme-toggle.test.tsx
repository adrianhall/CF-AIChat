import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "../../../src/app/providers/theme";
import { ThemeToggle } from "../../../src/app/components/theme-toggle";

describe("ThemeToggle", () => {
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

  function renderToggle() {
    return render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
  }

  it("renders with system theme label initially", () => {
    renderToggle();
    const button = screen.getByRole("button");
    expect(button).toHaveAttribute("aria-label", "System theme");
  });

  it("cycles through modes on click", async () => {
    const user = userEvent.setup();
    renderToggle();
    const button = screen.getByRole("button");

    // Default is system
    expect(button).toHaveAttribute("aria-label", "System theme");

    // Click: system -> light
    await user.click(button);
    expect(button).toHaveAttribute("aria-label", "Light mode");

    // Click: light -> dark
    await user.click(button);
    expect(button).toHaveAttribute("aria-label", "Dark mode");

    // Click: dark -> system
    await user.click(button);
    expect(button).toHaveAttribute("aria-label", "System theme");
  });

  it("has accessible title", () => {
    renderToggle();
    const button = screen.getByRole("button");
    expect(button).toHaveAttribute("title", "System theme");
  });
});
