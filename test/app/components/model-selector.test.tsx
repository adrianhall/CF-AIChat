import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModelSelector } from "../../../src/app/components/thread";
import { ModelProvider } from "../../../src/app/providers/model";
import { TestRuntimeProvider } from "../helpers/test-runtime";

function renderSelector() {
  return render(
    <ModelProvider>
      <TestRuntimeProvider>
        <ModelSelector />
      </TestRuntimeProvider>
    </ModelProvider>,
  );
}

describe("ModelSelector", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
    vi.spyOn(console, "debug").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders with default model label", () => {
    renderSelector();
    expect(screen.getByText("Normal")).toBeInTheDocument();
  });

  it("opens dropdown on click", async () => {
    const user = userEvent.setup();
    renderSelector();

    await user.click(screen.getByLabelText("Select model"));

    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Fast/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Normal/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Max/ })).toBeInTheDocument();
  });

  it("changes model when an option is selected", async () => {
    const user = userEvent.setup();
    renderSelector();

    await user.click(screen.getByLabelText("Select model"));
    await user.click(screen.getByRole("option", { name: /Fast/ }));

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByText("Fast")).toBeInTheDocument();
  });

  it("does not call PATCH when no remoteId exists", async () => {
    const user = userEvent.setup();
    renderSelector();

    await user.click(screen.getByLabelText("Select model"));
    await user.click(screen.getByRole("option", { name: /Fast/ }));

    // No PATCH call — only the local state changed
    expect(vi.mocked(globalThis.fetch)).not.toHaveBeenCalled();
  });

  it("closes dropdown on outside click", async () => {
    const user = userEvent.setup();
    renderSelector();

    await user.click(screen.getByLabelText("Select model"));
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    const backdrop = document.querySelector("[aria-hidden='true']");
    expect(backdrop).toBeInTheDocument();
    await user.click(backdrop!);

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("shows checkmark on selected model", async () => {
    const user = userEvent.setup();
    renderSelector();

    await user.click(screen.getByLabelText("Select model"));

    const normalOption = screen.getByRole("option", { name: /Normal/ });
    expect(normalOption).toHaveAttribute("aria-selected", "true");
  });
});
