import { Hono } from "hono";
import { createDb, type Database } from "../db";
import { chatsRouter } from "./chats";
import { messagesRouter } from "./messages";
import { errorHandler } from "./errors";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    db: Database;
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
