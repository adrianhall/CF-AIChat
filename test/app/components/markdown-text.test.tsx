import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MarkdownText } from "../../../src/app/components/markdown-text";

describe("MarkdownText", () => {
  it("renders plain text", () => {
    render(<MarkdownText text="Hello world" />);
    expect(screen.getByText("Hello world")).toBeInTheDocument();
  });

  it("renders bold text", () => {
    render(<MarkdownText text="This is **bold**" />);
    const bold = screen.getByText("bold");
    expect(bold.tagName).toBe("STRONG");
  });

  it("renders italic text", () => {
    render(<MarkdownText text="This is *italic*" />);
    const italic = screen.getByText("italic");
    expect(italic.tagName).toBe("EM");
  });

  it("renders links with target=_blank", () => {
    render(<MarkdownText text="Visit [Cloudflare](https://cloudflare.com)" />);
    const link = screen.getByRole("link", { name: "Cloudflare" });
    expect(link).toHaveAttribute("href", "https://cloudflare.com");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("renders headings", () => {
    render(<MarkdownText text={"# Heading 1\n## Heading 2"} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Heading 1");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Heading 2");
  });

  it("renders unordered lists", () => {
    render(<MarkdownText text={"- Item 1\n- Item 2\n- Item 3"} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
  });

  it("renders ordered lists", () => {
    render(<MarkdownText text={"1. First\n2. Second"} />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
  });

  it("renders inline code", () => {
    const { container } = render(<MarkdownText text="Use `console.log()`" />);
    const code = container.querySelector("code");
    expect(code).toBeInTheDocument();
    expect(code!.textContent).toBe("console.log()");
  });

  it("renders code blocks", () => {
    const { container } = render(<MarkdownText text={'```js\nconst x = 1;\n```'} />);
    const pre = container.querySelector("pre");
    expect(pre).toBeInTheDocument();
  });

  it("renders GFM tables", () => {
    const table = "| A | B |\n|---|---|\n| 1 | 2 |";
    render(<MarkdownText text={table} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("renders GFM strikethrough", () => {
    render(<MarkdownText text="~~deleted~~" />);
    const del = screen.getByText("deleted");
    expect(del.tagName).toBe("DEL");
  });
});
