import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { CloudflareIcon } from "../../../src/app/components/icons/cloudflare";

describe("CloudflareIcon", () => {
  it("renders an SVG element", () => {
    const { container } = render(<CloudflareIcon />);
    const svg = container.querySelector("svg");
    expect(svg).toBeInTheDocument();
    expect(svg).toHaveAttribute("aria-hidden", "true");
  });

  it("passes through className", () => {
    const { container } = render(<CloudflareIcon className="h-5 w-8 text-orange-500" />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveClass("h-5", "w-8", "text-orange-500");
  });

  it("has correct viewBox", () => {
    const { container } = render(<CloudflareIcon />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("viewBox", "0 0 65 32");
  });

  it("contains path elements", () => {
    const { container } = render(<CloudflareIcon />);
    const paths = container.querySelectorAll("path");
    expect(paths.length).toBeGreaterThan(0);
  });
});
