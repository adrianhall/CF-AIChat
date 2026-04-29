import { Hono } from "hono";
import { createDb, type Database } from "../db";
import type { User } from "../db/schema";
import { chatsRouter } from "./chats";
import { messagesRouter } from "./messages";
import { errorHandler } from "./errors";
import { authMiddleware } from "./auth";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    db: Database;
    user: User;
  };
};

const api = new Hono<AppEnv>();

// Attach error handler
api.onError(errorHandler);

// Middleware: initialize drizzle DB instance
api.use("*", async (c, next) => {
  const db = createDb(c.env.DB);
  c.set("db", db);
  await next();
});

// Middleware: authenticate user via Cloudflare Access header
api.use("*", authMiddleware);

// Health check
api.get("/health", (c) => {
  return c.json({
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

// Chat routes
api.route("/chats", chatsRouter);

// Message routes (nested under chats)
api.route("/chats/:chatId/messages", messagesRouter);

export { api };
