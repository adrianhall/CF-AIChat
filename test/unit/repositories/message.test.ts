import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:test";
import { createDb } from "../../../src/db";
import { ChatRepository } from "../../../src/repositories/chat";
import { MessageRepository } from "../../../src/repositories/message";
import { UserRepository } from "../../../src/repositories/user";
import { generateUlid } from "../../../src/lib/ulid";
import { chats, messages, users } from "../../../src/db/schema";

describe("MessageRepository", () => {
  let chatId: string;

  function getDb() {
    return createDb(env.DB);
  }

  function getMessageRepo() {
    return new MessageRepository(getDb());
  }

  function getChatRepo() {
    return new ChatRepository(getDb());
  }

  beforeEach(async () => {
    const db = getDb();
    await db.delete(messages);
    await db.delete(chats);
    await db.delete(users);

    // Seed a test user and chat
    const testUserId = generateUlid();
    const userRepo = new UserRepository(db);
    await userRepo.create({ id: testUserId, email: "test@example.com" });

    chatId = generateUlid();
    await getChatRepo().create({
      id: chatId,
      userId: testUserId,
    });
  });

  describe("create", () => {
    it("creates a user message", async () => {
      const repo = getMessageRepo();
      const msg = await repo.create({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "Hello",
      });

      expect(msg.role).toBe("user");
      expect(msg.content).toBe("Hello");
      expect(msg.chatId).toBe(chatId);
      expect(msg.tokensIn).toBeNull();
      expect(msg.tokensOut).toBeNull();
      expect(msg.cost).toBeNull();
    });

    it("creates an assistant message with metadata", async () => {
      const repo = getMessageRepo();
      const msg = await repo.create({
        id: generateUlid(),
        chatId,
        role: "assistant",
        content: "Lorem ipsum",
        tokensIn: 10,
        tokensOut: 20,
        cost: 0.00011,
      });

      expect(msg.role).toBe("assistant");
      expect(msg.tokensIn).toBe(10);
      expect(msg.tokensOut).toBe(20);
      expect(msg.cost).toBeCloseTo(0.00011, 5);
    });
  });

  describe("findById", () => {
    it("returns a message by chatId and messageId", async () => {
      const repo = getMessageRepo();
      const created = await repo.create({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "Find me",
      });

      const found = await repo.findById(chatId, created.id);
      expect(found).toBeDefined();
      expect(found!.content).toBe("Find me");
    });

    it("returns undefined for wrong chatId", async () => {
      const repo = getMessageRepo();
      const created = await repo.create({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "Wrong chat",
      });

      const found = await repo.findById("wrongchat", created.id);
      expect(found).toBeUndefined();
    });

    it("returns undefined for non-existent messageId", async () => {
      const repo = getMessageRepo();
      const found = await repo.findById(chatId, "nonexistent");
      expect(found).toBeUndefined();
    });
  });

  describe("list", () => {
    it("returns paginated messages ordered by created_at asc", async () => {
      const repo = getMessageRepo();
      for (let i = 0; i < 3; i++) {
        await repo.create({
          id: generateUlid(),
          chatId,
          role: i % 2 === 0 ? "user" : "assistant",
          content: `Message ${i}`,
        });
      }

      const result = await repo.list({ chatId, page: 1 });
      expect(result.data).toHaveLength(3);
      expect(result.total).toBe(3);
    });

    it("returns empty list for chat with no messages", async () => {
      const repo = getMessageRepo();
      const result = await repo.list({ chatId, page: 1 });
      expect(result.data).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe("countByChatId", () => {
    it("returns 0 for no messages", async () => {
      const repo = getMessageRepo();
      const count = await repo.countByChatId(chatId);
      expect(count).toBe(0);
    });

    it("returns correct count", async () => {
      const repo = getMessageRepo();
      await repo.create({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "msg 1",
      });
      await repo.create({
        id: generateUlid(),
        chatId,
        role: "assistant",
        content: "msg 2",
      });

      const count = await repo.countByChatId(chatId);
      expect(count).toBe(2);
    });
  });

  describe("getStatsByChatId", () => {
    it("returns zeros for a chat with no messages", async () => {
      const repo = getMessageRepo();
      const stats = await repo.getStatsByChatId(chatId);
      expect(stats).toEqual({
        tokensIn: 0,
        tokensOut: 0,
        totalCost: 0,
        messageCount: 0,
      });
    });

    it("aggregates tokens and cost across messages", async () => {
      const repo = getMessageRepo();
      await repo.create({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "Hello",
      });
      await repo.create({
        id: generateUlid(),
        chatId,
        role: "assistant",
        content: "Hi there!",
        tokensIn: 10,
        tokensOut: 20,
        cost: 0.001,
      });
      await repo.create({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "Follow up",
      });
      await repo.create({
        id: generateUlid(),
        chatId,
        role: "assistant",
        content: "Sure!",
        tokensIn: 30,
        tokensOut: 40,
        cost: 0.002,
      });

      const stats = await repo.getStatsByChatId(chatId);
      expect(stats.tokensIn).toBe(40);
      expect(stats.tokensOut).toBe(60);
      expect(stats.totalCost).toBeCloseTo(0.003, 6);
      expect(stats.messageCount).toBe(4);
    });

    it("treats null usage values as zero", async () => {
      const repo = getMessageRepo();
      await repo.create({
        id: generateUlid(),
        chatId,
        role: "user",
        content: "Hello",
      });

      const stats = await repo.getStatsByChatId(chatId);
      expect(stats.tokensIn).toBe(0);
      expect(stats.tokensOut).toBe(0);
      expect(stats.totalCost).toBe(0);
      expect(stats.messageCount).toBe(1);
    });
  });
});
