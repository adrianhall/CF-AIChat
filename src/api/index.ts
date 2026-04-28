import { Hono } from "hono";

const api = new Hono<{ Bindings: Env }>();

api.get("/health", (c) => {
  return c.json({
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

export { api };
