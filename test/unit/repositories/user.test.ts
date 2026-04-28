import { describe, it, expect } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../../src/db";
import { UserRepository } from "../../../src/repositories/user";
import { ANONYMOUS_USER_ID } from "../../../src/lib/ulid";

describe("UserRepository", () => {
  function getRepo() {
    return new UserRepository(createDb(env.DB));
  }

  describe("findById", () => {
    it("returns the seeded anonymous user", async () => {
      const repo = getRepo();
      const user = await repo.findById(ANONYMOUS_USER_ID);
      expect(user).toBeDefined();
      expect(user!.id).toBe(ANONYMOUS_USER_ID);
      expect(user!.email).toBe("anonymous@localhost");
    });

    it("returns undefined for non-existent id", async () => {
      const repo = getRepo();
      const user = await repo.findById("nonexistent");
      expect(user).toBeUndefined();
    });
  });

  describe("findByEmail", () => {
    it("returns the seeded anonymous user by email", async () => {
      const repo = getRepo();
      const user = await repo.findByEmail("anonymous@localhost");
      expect(user).toBeDefined();
      expect(user!.id).toBe(ANONYMOUS_USER_ID);
    });

    it("returns undefined for non-existent email", async () => {
      const repo = getRepo();
      const user = await repo.findByEmail("nobody@example.com");
      expect(user).toBeUndefined();
    });
  });
});
