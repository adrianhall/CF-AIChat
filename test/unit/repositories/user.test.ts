import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../../src/db";
import { UserRepository } from "../../../src/repositories/user";
import { generateUlid } from "../../../src/lib/ulid";
import { users } from "../../../src/db/schema";

describe("UserRepository", () => {
  function getRepo() {
    return new UserRepository(createDb(env.DB));
  }

  beforeEach(async () => {
    const db = createDb(env.DB);
    await db.delete(users);
  });

  describe("create", () => {
    it("creates a user with the given id and email", async () => {
      const repo = getRepo();
      const id = generateUlid();
      const user = await repo.create({ id, email: "alice@example.com" });

      expect(user.id).toBe(id);
      expect(user.email).toBe("alice@example.com");
      expect(user.createdAt).toBeDefined();
    });

    it("rejects duplicate emails", async () => {
      const repo = getRepo();
      await repo.create({ id: generateUlid(), email: "dup@example.com" });

      await expect(
        repo.create({ id: generateUlid(), email: "dup@example.com" }),
      ).rejects.toThrow();
    });
  });

  describe("findById", () => {
    it("returns a user by id", async () => {
      const repo = getRepo();
      const id = generateUlid();
      await repo.create({ id, email: "findme@example.com" });

      const user = await repo.findById(id);
      expect(user).toBeDefined();
      expect(user!.id).toBe(id);
      expect(user!.email).toBe("findme@example.com");
    });

    it("returns undefined for non-existent id", async () => {
      const repo = getRepo();
      const user = await repo.findById("nonexistent");
      expect(user).toBeUndefined();
    });
  });

  describe("findByEmail", () => {
    it("returns a user by email", async () => {
      const repo = getRepo();
      const id = generateUlid();
      await repo.create({ id, email: "byemail@example.com" });

      const user = await repo.findByEmail("byemail@example.com");
      expect(user).toBeDefined();
      expect(user!.id).toBe(id);
    });

    it("returns undefined for non-existent email", async () => {
      const repo = getRepo();
      const user = await repo.findByEmail("nobody@example.com");
      expect(user).toBeUndefined();
    });
  });
});
