import { Hono } from "hono";
import type { AppEnv } from "./index";
import { ChatRepository } from "../repositories/chat";
import { generateUlid, isValidUlid, ANONYMOUS_USER_ID } from "../lib/ulid";
import { BadRequestError, NotFoundError } from "./errors";
import { buildPaginatedResponse, resolvePage, PAGE_SIZE } from "./pagination";

const VALID_MODELS = ["dynamic/fast", "dynamic/normal", "dynamic/max"];

const chatsRouter = new Hono<AppEnv>();

/** POST /api/chats — create a new chat */
chatsRouter.post("/", async (c) => {
  const repo = new ChatRepository(c.get("db"));
  const body = await c.req.json().catch(() => ({}));

  if (body.title !== undefined && (typeof body.title !== "string" || body.title.trim() === "")) {
    throw new BadRequestError("title must be a non-empty string");
  }
  if (body.model !== undefined && !VALID_MODELS.includes(body.model)) {
    throw new BadRequestError(`model must be one of: ${VALID_MODELS.join(", ")}`);
  }

  const id = generateUlid();
  const chat = await repo.create({
    id,
    userId: ANONYMOUS_USER_ID,
    title: body.title ?? undefined,
    model: body.model ?? undefined,
    hidden: body.hidden ?? undefined,
  });

  const selfUrl = `/api/chats/${chat.id}`;
  c.header("Link", `<${selfUrl}>; rel="self"`);
  c.header("Location", selfUrl);
  return c.json(chat, 201);
});

/** PUT /api/chats/:id — create or update a chat */
chatsRouter.put("/:id", async (c) => {
  const id = c.req.param("id");
  if (!isValidUlid(id)) {
    throw new BadRequestError("id must be a valid ULID");
  }

  const repo = new ChatRepository(c.get("db"));
  const body = await c.req.json().catch(() => ({}));

  if (body.title !== undefined && (typeof body.title !== "string" || body.title.trim() === "")) {
    throw new BadRequestError("title must be a non-empty string");
  }
  if (body.model !== undefined && !VALID_MODELS.includes(body.model)) {
    throw new BadRequestError(`model must be one of: ${VALID_MODELS.join(", ")}`);
  }

  const { chat, created } = await repo.upsert(id, {
    id,
    userId: ANONYMOUS_USER_ID,
    title: body.title ?? undefined,
    model: body.model ?? undefined,
    hidden: body.hidden ?? undefined,
  });

  const selfUrl = `/api/chats/${chat.id}`;
  c.header("Link", `<${selfUrl}>; rel="self"`);
  c.header("Location", selfUrl);
  return c.json(chat, created ? 201 : 200);
});

/** GET /api/chats — paginated list */
chatsRouter.get("/", async (c) => {
  const repo = new ChatRepository(c.get("db"));
  const includeHidden = c.req.query("include_hidden") === "true";

  // Need total count first to resolve "last" page
  const totalItems = await repo.count({
    includeHidden,
    userId: ANONYMOUS_USER_ID,
  });
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const page = resolvePage(c.req.query("page"), totalPages);

  if (page === 0) {
    throw new BadRequestError("page must be a positive integer or 'last'");
  }

  const { data } = await repo.list({
    page,
    includeHidden,
    userId: ANONYMOUS_USER_ID,
  });

  const extraParams = includeHidden ? { include_hidden: "true" } : undefined;

  return c.json(buildPaginatedResponse(data, page, totalItems, "/api/chats", extraParams));
});

/** GET /api/chats/:id — single chat */
chatsRouter.get("/:id", async (c) => {
  const repo = new ChatRepository(c.get("db"));
  const chat = await repo.findById(c.req.param("id"));
  if (!chat) {
    throw new NotFoundError(`Chat with id '${c.req.param("id")}' does not exist`);
  }
  return c.json(chat);
});

/** DELETE /api/chats/:id */
chatsRouter.delete("/:id", async (c) => {
  const repo = new ChatRepository(c.get("db"));
  const deleted = await repo.delete(c.req.param("id"));
  if (!deleted) {
    throw new NotFoundError(`Chat with id '${c.req.param("id")}' does not exist`);
  }
  return c.body(null, 204);
});

export { chatsRouter };
