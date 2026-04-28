import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";

/**
 * A function that returns the current date and time in ISO format.
 * This is used in table references to set the default value of a date
 * column to the current date and time in ISO format.
 */
export const currentTimestamp = () => new Date().toISOString();

/**
 * The table definition for the "users" table in the database.
 */
export const users = sqliteTable("users", {
  id: text("id").primaryKey().notNull(),
  email: text("email").notNull().unique(),
  createdAt: text("created_at").notNull().$defaultFn(currentTimestamp),
});

/**
 * A function that returns the reference to the id column in the users table.
 * This is used for referencing the users table in other table definitions.
 */
export const usersReference = () => users.id;

/**
 * The table definition for the "chats" table in the database.
 */
export const chats = sqliteTable(
  "chats",
  {
    id: text("id").primaryKey().notNull(),
    userId: text("user_id").notNull().references(usersReference, { onDelete: "cascade" }),
    title: text("title").notNull().default("New Chat"),
    model: text("model").notNull().default("dynamic/normal"),
    hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().$defaultFn(currentTimestamp),
    updatedAt: text("updated_at").notNull().$defaultFn(currentTimestamp),
  },
  (table) => [index("idx_chats_user_id").on(table.userId)],
);

/**
 * A function that returns the reference to the id column in the chats table.
 * This is used for referencing the chats table in other table definitions.
 */
export const chatsReference = () => chats.id;

/**
 * The table definition for the "messages" table in the database.
 */
export const messages = sqliteTable(
  "messages",
  {
    id: text("id").primaryKey().notNull(),
    chatId: text("chat_id").notNull().references(chatsReference, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    cost: real("cost"),
    createdAt: text("created_at").notNull().$defaultFn(currentTimestamp),
  },
  (table) => [index("idx_messages_chat_id").on(table.chatId)],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Chat = typeof chats.$inferSelect;
export type NewChat = typeof chats.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
