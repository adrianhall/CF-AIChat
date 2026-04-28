import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import { ThemeProvider, useTheme, type ThemeMode } from "../../../src/app/providers/theme";

// Helper: renders a component that exposes the theme context for testing
function ThemeConsumer({ onRender }: { onRender: (ctx: ReturnType<typeof useTheme>) => void }) {
  const ctx = useTheme();
  onRender(ctx);
  return null;
}

function renderWithTheme(onRender: (ctx: ReturnType<typeof useTheme>) => void) {
  return render(
    <ThemeProvider>
      <ThemeConsumer onRender={onRender} />
    </ThemeProvider>,
  );
}

describe("ThemeProvider", () => {
  let stored: Record<string, string>;

  beforeEach(() => {
    stored = {};
    vi.stubGlobal("localStorage", {
      getItem: vi.fn((key: string) => stored[key] ?? null),
      setItem: vi.fn((key: string, value: string) => {
        stored[key] = value;
      }),
      removeItem: vi.fn((key: string) => {
        delete stored[key];
      }),
    });

    // Default to light system preference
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

  it("defaults to system mode", () => {
    let mode: ThemeMode | undefined;
    renderWithTheme((ctx) => {
      mode = ctx.mode;
    });
    expect(mode).toBe("system");
  });

  it("reads stored preference from localStorage", () => {
    stored["cf-aichat-theme"] = "dark";
    let mode: ThemeMode | undefined;
    renderWithTheme((ctx) => {
      mode = ctx.mode;
    });
    expect(mode).toBe("dark");
  });

  it("resolves system mode to light when system prefers light", () => {
    let resolved: string | undefined;
    renderWithTheme((ctx) => {
      resolved = ctx.resolved;
    });
    expect(resolved).toBe("light");
  });

  it("resolves system mode to dark when system prefers dark", () => {
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    let resolved: string | undefined;
    renderWithTheme((ctx) => {
      resolved = ctx.resolved;
    });
    expect(resolved).toBe("dark");
  });

  it("applies dark class to documentElement when resolved to dark", () => {
    stored["cf-aichat-theme"] = "dark";
    renderWithTheme(() => {});
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("removes dark class when resolved to light", () => {
    document.documentElement.classList.add("dark");
    stored["cf-aichat-theme"] = "light";
    renderWithTheme(() => {});
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("persists mode change to localStorage", () => {
    let setMode: ((m: ThemeMode) => void) | undefined;
    renderWithTheme((ctx) => {
      setMode = ctx.setMode;
    });

    act(() => {
      setMode!("dark");
    });

    expect(localStorage.setItem).toHaveBeenCalledWith("cf-aichat-theme", "dark");
  });

  it("switches between modes", () => {
    let mode: ThemeMode | undefined;
    let setMode: ((m: ThemeMode) => void) | undefined;

    renderWithTheme((ctx) => {
      mode = ctx.mode;
      setMode = ctx.setMode;
    });

    expect(mode).toBe("system");

    act(() => setMode!("light"));
    expect(mode).toBe("light");

    act(() => setMode!("dark"));
    expect(mode).toBe("dark");

    act(() => setMode!("system"));
    expect(mode).toBe("system");
  });

  it("throws when useTheme is used outside ThemeProvider", () => {
    function BadComponent() {
      useTheme();
      return null;
    }

    expect(() => render(<BadComponent />)).toThrow("useTheme must be used within a ThemeProvider");
  });

  it("responds to system theme changes in system mode", () => {
    let listener: (() => void) | undefined;
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn((_event: string, fn: () => void) => {
        listener = fn;
      }),
      removeEventListener: vi.fn(),
    }));

    let resolved: string | undefined;
    renderWithTheme((ctx) => {
      resolved = ctx.resolved;
    });

    expect(resolved).toBe("light");

    // Simulate system preference changing to dark
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    act(() => {
      listener?.();
    });

    expect(resolved).toBe("dark");
  });

  it("cleans up matchMedia listener when switching away from system mode", () => {
    const removeListener = vi.fn();
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: removeListener,
    }));

    let setMode: ((m: ThemeMode) => void) | undefined;
    renderWithTheme((ctx) => {
      setMode = ctx.setMode;
    });

    // Switch away from system mode - should remove the listener
    act(() => setMode!("light"));
    expect(removeListener).toHaveBeenCalled();
  });

  it("handles localStorage failures gracefully", () => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => {
        throw new Error("storage error");
      }),
      setItem: vi.fn(() => {
        throw new Error("storage error");
      }),
    });

    // Should not throw
    let mode: ThemeMode | undefined;
    renderWithTheme((ctx) => {
      mode = ctx.mode;
    });
    expect(mode).toBe("system");
  });
});
