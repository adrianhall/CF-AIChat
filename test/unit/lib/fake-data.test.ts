import { describe, it, expect } from "vitest";
import {
  generateFakeResponse,
  estimateTokens,
  estimateCost,
} from "../../../src/lib/fake-data";

describe("fake-data", () => {
  describe("generateFakeResponse", () => {
    it("returns a non-empty string", () => {
      const response = generateFakeResponse();
      expect(response).toBeTruthy();
      expect(typeof response).toBe("string");
      expect(response.length).toBeGreaterThan(0);
    });

    it("returns multiple sentences", () => {
      const response = generateFakeResponse();
      // Each sentence ends with a period
      const periods = (response.match(/\./g) || []).length;
      expect(periods).toBeGreaterThanOrEqual(3);
      expect(periods).toBeLessThanOrEqual(6);
    });
  });

  describe("estimateTokens", () => {
    it("estimates tokens from text", () => {
      const tokens = estimateTokens("hello world");
      // 2 words * 1.3 = 2.6, rounded = 3
      expect(tokens).toBe(3);
    });

    it("handles empty text", () => {
      const tokens = estimateTokens("");
      expect(tokens).toBe(0);
    });

    it("handles single word", () => {
      const tokens = estimateTokens("hello");
      // 1 * 1.3 = 1.3, rounded = 1
      expect(tokens).toBe(1);
    });
  });

  describe("estimateCost", () => {
    it("calculates cost from token counts", () => {
      const cost = estimateCost(100, 200);
      // 100 * 0.000003 + 200 * 0.000004 = 0.0003 + 0.0008 = 0.0011
      expect(cost).toBeCloseTo(0.0011, 6);
    });

    it("returns 0 for zero tokens", () => {
      const cost = estimateCost(0, 0);
      expect(cost).toBe(0);
    });
  });
});
