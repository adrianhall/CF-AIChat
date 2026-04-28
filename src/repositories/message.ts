import { eq, and, asc, count as sqlCount, sum } from "drizzle-orm";
import type { Database } from "../db";
import { messages, type Message, type NewMessage } from "../db/schema";
import { PAGE_SIZE } from "../api/pagination";

/** Aggregated billing statistics for a chat. */
export interface ChatStats {
  tokensIn: number;
  tokensOut: number;
  totalCost: number;
  messageCount: number;
}

export interface MessageListOptions {
  chatId: string;
  page: number;
}

export class MessageRepository {
  constructor(private db: Database) {}

  async create(data: NewMessage): Promise<Message> {
    const result = await this.db.insert(messages).values(data).returning();
    return result[0];
  }

  async findById(chatId: string, messageId: string): Promise<Message | undefined> {
    const result = await this.db
      .select()
      .from(messages)
      .where(and(eq(messages.chatId, chatId), eq(messages.id, messageId)))
      .limit(1);
    return result[0];
  }

  async list(opts: MessageListOptions): Promise<{ data: Message[]; total: number }> {
    const { chatId, page } = opts;
    const offset = (page - 1) * PAGE_SIZE;

    const [data, countResult] = await Promise.all([
      this.db
        .select()
        .from(messages)
        .where(eq(messages.chatId, chatId))
        .orderBy(asc(messages.createdAt))
        .limit(PAGE_SIZE)
        .offset(offset),
      this.db.select({ count: sqlCount() }).from(messages).where(eq(messages.chatId, chatId)),
    ]);

    return { data, total: countResult[0].count };
  }

  async listAllByChatId(chatId: string): Promise<Message[]> {
    return this.db
      .select()
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .orderBy(asc(messages.createdAt));
  }

  async countByChatId(chatId: string): Promise<number> {
    const result = await this.db
      .select({ count: sqlCount() })
      .from(messages)
      .where(eq(messages.chatId, chatId));
    return result[0].count;
  }

  async getStatsByChatId(chatId: string): Promise<ChatStats> {
    const result = await this.db
      .select({
        tokensIn: sum(messages.tokensIn),
        tokensOut: sum(messages.tokensOut),
        totalCost: sum(messages.cost),
        messageCount: sqlCount(),
      })
      .from(messages)
      .where(eq(messages.chatId, chatId));
    const row = result[0];
    return {
      tokensIn: Number(row.tokensIn ?? 0),
      tokensOut: Number(row.tokensOut ?? 0),
      totalCost: Number(row.totalCost ?? 0),
      messageCount: row.messageCount,
    };
  }
}
