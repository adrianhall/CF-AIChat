import { describe, it, expect } from "vitest";
import {
  buildPaginatedResponse,
  resolvePage,
  PAGE_SIZE,
} from "../../../src/api/pagination";

describe("pagination", () => {
  describe("PAGE_SIZE", () => {
    it("is 25", () => {
      expect(PAGE_SIZE).toBe(25);
    });
  });

  describe("resolvePage", () => {
    it("returns 1 for undefined", () => {
      expect(resolvePage(undefined, 5)).toBe(1);
    });

    it("returns 1 for empty string", () => {
      expect(resolvePage("", 5)).toBe(1);
    });

    it("returns the numeric page", () => {
      expect(resolvePage("3", 5)).toBe(3);
    });

    it("returns total pages for 'last'", () => {
      expect(resolvePage("last", 5)).toBe(5);
    });

    it("returns 1 for 'last' with 0 total pages", () => {
      expect(resolvePage("last", 0)).toBe(1);
    });

    it("returns 0 for invalid input", () => {
      expect(resolvePage("abc", 5)).toBe(0);
    });

    it("returns 0 for negative page", () => {
      expect(resolvePage("-1", 5)).toBe(0);
    });

    it("returns 0 for zero page", () => {
      expect(resolvePage("0", 5)).toBe(0);
    });
  });

  describe("buildPaginatedResponse", () => {
    it("builds correct response for first page", () => {
      const result = buildPaginatedResponse(
        ["a", "b"],
        1,
        50,
        "/api/items",
      );

      expect(result.data).toEqual(["a", "b"]);
      expect(result._page).toEqual({
        page: 1,
        per_page: 25,
        total_items: 50,
        total_pages: 2,
      });
      expect(result._links.self.href).toBe("/api/items?page=1");
      expect(result._links.first.href).toBe("/api/items?page=1");
      expect(result._links.last.href).toBe("/api/items?page=2");
      expect(result._links.next?.href).toBe("/api/items?page=2");
      expect(result._links.prev).toBeUndefined();
    });

    it("builds correct response for last page", () => {
      const result = buildPaginatedResponse(
        ["c"],
        2,
        50,
        "/api/items",
      );

      expect(result._links.prev?.href).toBe("/api/items?page=1");
      expect(result._links.next).toBeUndefined();
    });

    it("builds correct response for middle page", () => {
      const result = buildPaginatedResponse(
        ["b"],
        2,
        75,
        "/api/items",
      );

      expect(result._page.total_pages).toBe(3);
      expect(result._links.prev?.href).toBe("/api/items?page=1");
      expect(result._links.next?.href).toBe("/api/items?page=3");
    });

    it("includes extra params in links", () => {
      const result = buildPaginatedResponse(
        [],
        1,
        10,
        "/api/chats",
        { include_hidden: "true" },
      );

      expect(result._links.self.href).toContain("include_hidden=true");
    });

    it("handles zero total items", () => {
      const result = buildPaginatedResponse([], 1, 0, "/api/items");

      expect(result._page.total_pages).toBe(1);
      expect(result._page.total_items).toBe(0);
      expect(result.data).toEqual([]);
    });
  });
});
