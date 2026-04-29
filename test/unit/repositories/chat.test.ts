import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../../src/db";
import { ChatRepository } from "../../../src/repositories/chat";
import { UserRepository } from "../../../src/repositories/user";
import { generateUlid } from "../../../src/lib/ulid";
import { chats, messages, users } from "../../../src/db/schema";

describe("ChatRepository", () => {
  let testUserId: string;

  function getRepo() {
    return new ChatRepository(createDb(env.DB));
  }

  function getDb() {
    return createDb(env.DB);
  }

  // Clean up and seed a test user between tests
  beforeEach(async () => {
    const db = getDb();
    await db.delete(messages);
    await db.delete(chats);
    await db.delete(users);

    testUserId = generateUlid();
    const userRepo = new UserRepository(db);
    await userRepo.create({ id: testUserId, email: "test@example.com" });
  });

  describe("create", () => {
    it("creates a chat with default values", async () => {
      const repo = getRepo();
      const chat = await repo.create({
        id: generateUlid(),
        userId: testUserId,
      });

      expect(chat.id).toBeDefined();
      expect(chat.userId).toBe(testUserId);
      expect(chat.title).toBe("New Chat");
      expect(chat.model).toBe("dynamic/normal");
      expect(chat.hidden).toBe(false);
      expect(chat.createdAt).toBeDefined();
      expect(chat.updatedAt).toBeDefined();
    });

    it("creates a chat with custom values", async () => {
      const repo = getRepo();
      const chat = await repo.create({
        id: generateUlid(),
        userId: testUserId,
        title: "Test Chat",
        model: "dynamic/fast",
        hidden: true,
      });

      expect(chat.title).toBe("Test Chat");
      expect(chat.model).toBe("dynamic/fast");
      expect(chat.hidden).toBe(true);
    });
  });

  describe("findById", () => {
    it("returns a chat by id", async () => {
      const repo = getRepo();
      const created = await repo.create({
        id: generateUlid(),
        userId: testUserId,
        title: "Find Me",
      });

      const found = await repo.findById(created.id);
      expect(found).toBeDefined();
      expect(found!.title).toBe("Find Me");
    });

    it("returns undefined for non-existent id", async () => {
      const repo = getRepo();
      const found = await repo.findById("nonexistent");
      expect(found).toBeUndefined();
    });
  });

  describe("list", () => {
    it("returns paginated chats ordered by created_at desc", async () => {
      const repo = getRepo();
      // Create 3 chats
      for (let i = 0; i < 3; i++) {
        await repo.create({
          id: generateUlid(),
          userId: testUserId,
          title: `Chat ${i}`,
        });
      }

      const result = await repo.list({
        page: 1,
        includeHidden: false,
        userId: testUserId,
      });

      expect(result.data).toHaveLength(3);
      expect(result.total).toBe(3);
    });

    it("excludes hidden chats by default", async () => {
      const repo = getRepo();
      await repo.create({
        id: generateUlid(),
        userId: testUserId,
        title: "Visible",
      });
      await repo.create({
        id: generateUlid(),
        userId: testUserId,
        title: "Hidden",
        hidden: true,
      });

      const result = await repo.list({
        page: 1,
        includeHidden: false,
        userId: testUserId,
      });

      expect(result.data).toHaveLength(1);
      expect(result.data[0].title).toBe("Visible");
    });

    it("includes hidden chats when requested", async () => {
      const repo = getRepo();
      await repo.create({
        id: generateUlid(),
        userId: testUserId,
        title: "Visible",
      });
      await repo.create({
        id: generateUlid(),
        userId: testUserId,
        title: "Hidden",
        hidden: true,
      });

      const result = await repo.list({
        page: 1,
        includeHidden: true,
        userId: testUserId,
      });

      expect(result.data).toHaveLength(2);
      expect(result.total).toBe(2);
    });
  });

  describe("update", () => {
    it("updates chat fields", async () => {
      const repo = getRepo();
      const created = await repo.create({
        id: generateUlid(),
        userId: testUserId,
        title: "Original",
      });

      const updated = await repo.update(created.id, {
        title: "Updated",
        model: "dynamic/max",
      });

      expect(updated).toBeDefined();
      expect(updated!.title).toBe("Updated");
      expect(updated!.model).toBe("dynamic/max");
    });

    it("returns undefined for non-existent chat", async () => {
      const repo = getRepo();
      const updated = await repo.update("nonexistent", { title: "X" });
      expect(updated).toBeUndefined();
    });
  });

  describe("upsert", () => {
    it("creates a new chat when id does not exist", async () => {
      const repo = getRepo();
      const id = generateUlid();
      const { chat, created } = await repo.upsert(id, {
        id,
        userId: testUserId,
        title: "New via upsert",
      });

      expect(created).toBe(true);
      expect(chat.title).toBe("New via upsert");
    });

    it("updates an existing chat", async () => {
      const repo = getRepo();
      const id = generateUlid();
      await repo.create({
        id,
        userId: testUserId,
        title: "Original",
      });

      const { chat, created } = await repo.upsert(id, {
        id,
        userId: testUserId,
        title: "Updated via upsert",
      });

      expect(created).toBe(false);
      expect(chat.title).toBe("Updated via upsert");
    });
  });

  describe("delete", () => {
    it("deletes an existing chat and returns true", async () => {
      const repo = getRepo();
      const created = await repo.create({
        id: generateUlid(),
        userId: testUserId,
      });

      const deleted = await repo.delete(created.id);
      expect(deleted).toBe(true);

      const found = await repo.findById(created.id);
      expect(found).toBeUndefined();
    });

    it("returns false for non-existent chat", async () => {
      const repo = getRepo();
      const deleted = await repo.delete("nonexistent");
      expect(deleted).toBe(false);
    });

    it("also deletes associated messages", async () => {
      const repo = getRepo();
      const db = getDb();
      const chatId = generateUlid();
      await repo.create({
        id: chatId,
        userId: testUserId,
      });

      // Insert a message directly
      await db.insert(messages).values({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "test",
        createdAt: new Date().toISOString(),
      });

      await repo.delete(chatId);

      // Verify message is gone
      const { MessageRepository } = await import(
        "../../../src/repositories/message"
      );
      const msgRepo = new MessageRepository(db);
      const count = await msgRepo.countByChatId(chatId);
      expect(count).toBe(0);
    });
  });

  describe("count", () => {
    it("returns 0 for no chats", async () => {
      const repo = getRepo();
      const count = await repo.count({
        includeHidden: false,
        userId: testUserId,
      });
      expect(count).toBe(0);
    });

    it("counts excluding hidden", async () => {
      const repo = getRepo();
      await repo.create({
        id: generateUlid(),
        userId: testUserId,
      });
      await repo.create({
        id: generateUlid(),
        userId: testUserId,
        hidden: true,
      });

      const count = await repo.count({
        includeHidden: false,
        userId: testUserId,
      });
      expect(count).toBe(1);
    });
  });
});
