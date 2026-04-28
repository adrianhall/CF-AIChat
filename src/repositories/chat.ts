import { eq, and, desc, count as sqlCount } from "drizzle-orm";
import type { Database } from "../db";
import { chats, messages, type Chat, type NewChat } from "../db/schema";
import { PAGE_SIZE } from "../api/pagination";

export interface ChatListOptions {
  page: number;
  includeHidden: boolean;
  userId: string;
}

export class ChatRepository {
  constructor(private db: Database) {}

  async create(data: NewChat): Promise<Chat> {
    const result = await this.db.insert(chats).values(data).returning();
    return result[0];
  }

  async findById(id: string): Promise<Chat | undefined> {
    const result = await this.db.select().from(chats).where(eq(chats.id, id)).limit(1);
    return result[0];
  }

  async list(opts: ChatListOptions): Promise<{ data: Chat[]; total: number }> {
    const { page, includeHidden, userId } = opts;
    const offset = (page - 1) * PAGE_SIZE;

    const conditions = includeHidden
      ? eq(chats.userId, userId)
      : and(eq(chats.userId, userId), eq(chats.hidden, false));

    const [data, countResult] = await Promise.all([
      this.db
        .select()
        .from(chats)
        .where(conditions)
        .orderBy(desc(chats.createdAt))
        .limit(PAGE_SIZE)
        .offset(offset),
      this.db.select({ count: sqlCount() }).from(chats).where(conditions),
    ]);

    return { data, total: countResult[0].count };
  }

  async update(
    id: string,
    data: Partial<Pick<NewChat, "title" | "model" | "hidden">>,
  ): Promise<Chat | undefined> {
    const result = await this.db
      .update(chats)
      .set({ ...data, updatedAt: new Date().toISOString() })
      .where(eq(chats.id, id))
      .returning();
    return result[0];
  }

  async upsert(id: string, data: NewChat): Promise<{ chat: Chat; created: boolean }> {
    const existing = await this.findById(id);
    if (existing) {
      const updated = await this.update(id, {
        title: data.title,
        model: data.model,
        hidden: data.hidden,
      });
      return { chat: updated!, created: false };
    }
    const chat = await this.create({ ...data, id });
    return { chat, created: true };
  }

  async delete(id: string): Promise<boolean> {
    // Delete messages first (cascade may not work via ORM on D1)
    await this.db.delete(messages).where(eq(messages.chatId, id));
    const result = await this.db.delete(chats).where(eq(chats.id, id)).returning();
    return result.length > 0;
  }

  async count(opts: { includeHidden: boolean; userId: string }): Promise<number> {
    const conditions = opts.includeHidden
      ? eq(chats.userId, opts.userId)
      : and(eq(chats.userId, opts.userId), eq(chats.hidden, false));

    const result = await this.db.select({ count: sqlCount() }).from(chats).where(conditions);
    return result[0].count;
  }
}
