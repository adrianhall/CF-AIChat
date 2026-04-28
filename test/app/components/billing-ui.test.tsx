import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  MessageInfoBadge,
  ChatStatsBar,
  formatCost,
  formatTokens,
} from "../../../src/app/components/thread";
import { UsageProvider, useUsage } from "../../../src/app/providers/usage";

// --- formatCost ---

describe("formatCost", () => {
  it("formats zero as $0.00", () => {
    expect(formatCost(0)).toBe("$0.00");
  });

  it("formats small values with 4 decimal places", () => {
    expect(formatCost(0.0019)).toBe("$0.0019");
  });

  it("formats larger values with 2 decimal places", () => {
    expect(formatCost(1.23456)).toBe("$1.23");
  });

  it("formats values just at the threshold", () => {
    expect(formatCost(0.01)).toBe("$0.01");
  });
});

// --- formatTokens ---

describe("formatTokens", () => {
  it("formats small numbers", () => {
    expect(formatTokens(42)).toBe("42");
  });

  it("formats large numbers with thousands separator", () => {
    // toLocaleString is locale-dependent in tests; just verify it returns a string
    const result = formatTokens(1234567);
    expect(result).toContain("1");
    expect(result).toContain("234");
    expect(result).toContain("567");
  });
});

// --- MessageInfoBadge ---

describe("MessageInfoBadge", () => {
  it("renders the info button", () => {
    render(<MessageInfoBadge tokensIn={42} tokensOut={128} cost={0.0019} />);
    expect(screen.getByRole("button", { name: /usage info/i })).toBeInTheDocument();
  });

  it("renders tooltip content with token and cost data", () => {
    render(<MessageInfoBadge tokensIn={42} tokensOut={128} cost={0.0019} />);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(screen.getByText(/Tokens in: 42/)).toBeInTheDocument();
    expect(screen.getByText(/Tokens out: 128/)).toBeInTheDocument();
    expect(screen.getByText(/Cost: \$0.0019/)).toBeInTheDocument();
  });

  it("formats large token values", () => {
    render(<MessageInfoBadge tokensIn={10000} tokensOut={20000} cost={0.33} />);
    expect(screen.getByText(/Cost: \$0.33/)).toBeInTheDocument();
  });
});

// --- ChatStatsBar ---

function StatsLoader({
  tokensIn,
  tokensOut,
  cost,
}: {
  tokensIn: number;
  tokensOut: number;
  cost: number;
}) {
  const { loadFromMessages } = useUsage();
  return (
    <div>
      <button
        data-testid="load-btn"
        onClick={() => loadFromMessages("test-chat", [{ id: "msg-1", tokensIn, tokensOut, cost }])}
      >
        Load
      </button>
      <ChatStatsBar />
    </div>
  );
}

describe("ChatStatsBar", () => {
  it("renders nothing when there is no usage data", () => {
    const { container } = render(
      <UsageProvider>
        <ChatStatsBar />
      </UsageProvider>,
    );
    expect(container.querySelector("[data-testid='chat-stats-bar']")).toBeNull();
  });

  it("renders stats when usage data is present", async () => {
    const user = userEvent.setup();
    render(
      <UsageProvider>
        <StatsLoader tokensIn={100} tokensOut={200} cost={0.05} />
      </UsageProvider>,
    );

    await user.click(screen.getByTestId("load-btn"));

    const bar = screen.getByTestId("chat-stats-bar");
    expect(bar).toBeInTheDocument();
    expect(bar.textContent).toContain("100");
    expect(bar.textContent).toContain("200");
    expect(bar.textContent).toContain("$0.05");
  });

  it("does not render when tokens are all zero", async () => {
    const user = userEvent.setup();
    render(
      <UsageProvider>
        <StatsLoader tokensIn={0} tokensOut={0} cost={0} />
      </UsageProvider>,
    );

    await user.click(screen.getByTestId("load-btn"));

    expect(screen.queryByTestId("chat-stats-bar")).toBeNull();
  });
});
