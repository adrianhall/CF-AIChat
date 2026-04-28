import { describe, it, expect } from "vitest";
import {
  isValidTitle,
  isValidModel,
  VALID_MODELS,
} from "../../../src/api/chats";

describe("isValidTitle", () => {
  it("accepts a normal string", () => {
    expect(isValidTitle("My Chat")).toBe(true);
  });

  it("rejects an empty string", () => {
    expect(isValidTitle("")).toBe(false);
  });

  it("rejects a whitespace-only string", () => {
    expect(isValidTitle("   ")).toBe(false);
  });

  it("rejects a non-string value", () => {
    expect(isValidTitle(42)).toBe(false);
    expect(isValidTitle(null)).toBe(false);
    expect(isValidTitle(undefined)).toBe(false);
    expect(isValidTitle(true)).toBe(false);
  });
});

describe("isValidModel", () => {
  for (const model of VALID_MODELS) {
    it(`accepts '${model}'`, () => {
      expect(isValidModel(model)).toBe(true);
    });
  }

  it("rejects an unknown model string", () => {
    expect(isValidModel("gpt-4")).toBe(false);
  });

  it("rejects a non-string value", () => {
    expect(isValidModel(123)).toBe(false);
    expect(isValidModel(null)).toBe(false);
  });
});
