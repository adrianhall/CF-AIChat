import { Hono } from "hono";
import type { AppEnv } from "./index";
import { ChatRepository } from "../repositories/chat";
import { MessageRepository } from "../repositories/message";
import type { NewChat } from "../db/schema";
import { generateUlid, isValidUlid } from "../lib/ulid";
import { BadRequestError, ForbiddenError, NotFoundError } from "./errors";
import { buildPaginatedResponse, resolvePage, PAGE_SIZE } from "./pagination";

export const VALID_MODELS = ["dynamic/fast", "dynamic/normal", "dynamic/max"];

/** Returns true when the value is a present, non-empty string. */
export function isValidTitle(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

/** Returns true when the value is one of the allowed model identifiers. */
export function isValidModel(value: unknown): boolean {
  return typeof value === "string" && VALID_MODELS.includes(value);
}

function validateChatBody(body: Record<string, unknown>) {
  if (body.title !== undefined && !isValidTitle(body.title)) {
    throw new BadRequestError("title must be a non-empty string");
  }
  if (body.model !== undefined && !isValidModel(body.model)) {
    throw new BadRequestError(`model must be one of: ${VALID_MODELS.join(", ")}`);
  }
}

const chatsRouter = new Hono<AppEnv>();

/** POST /api/chats — create a new chat */
chatsRouter.post("/", async (c) => {
  const repo = new ChatRepository(c.get("db"));
  const body = await c.req.json().catch(() => ({}));

  validateChatBody(body);

  const id = generateUlid();
  const chat = await repo.create({
    id,
    userId: c.get("user").id,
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

  validateChatBody(body);

  const userId = c.get("user").id;

  // If the chat already exists, verify ownership before updating
  const existing = await repo.findById(id);
  if (existing && existing.userId !== userId) {
    throw new ForbiddenError("You do not have access to this chat");
  }

  const { chat, created } = await repo.upsert(id, {
    id,
    userId,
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
  const userId = c.get("user").id;

  // Need total count first to resolve "last" page
  const totalItems = await repo.count({
    includeHidden,
    userId,
  });
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const page = resolvePage(c.req.query("page"), totalPages);

  if (page === 0) {
    throw new BadRequestError("page must be a positive integer or 'last'");
  }

  const { data } = await repo.list({
    page,
    includeHidden,
    userId,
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
  if (chat.userId !== c.get("user").id) {
    throw new ForbiddenError("You do not have access to this chat");
  }
  return c.json(chat);
});

/** PATCH /api/chats/:id — partial update */
chatsRouter.patch("/:id", async (c) => {
  const id = c.req.param("id");
  const repo = new ChatRepository(c.get("db"));

  const existing = await repo.findById(id);
  if (!existing) {
    throw new NotFoundError(`Chat with id '${id}' does not exist`);
  }
  if (existing.userId !== c.get("user").id) {
    throw new ForbiddenError("You do not have access to this chat");
  }

  const body = await c.req.json().catch(() => ({}));

  validateChatBody(body);

  const patch: Record<string, unknown> = {};
  if (body.title !== undefined) patch.title = body.title;
  if (body.model !== undefined) patch.model = body.model;
  if (typeof body.hidden === "boolean") patch.hidden = body.hidden;

  if (Object.keys(patch).length === 0) {
    throw new BadRequestError("request body must contain at least one of: title, model, hidden");
  }

  const chat = await repo.update(id, patch as Partial<Pick<NewChat, "title" | "model" | "hidden">>);
  return c.json(chat);
});

/** GET /api/chats/:id/stats — aggregate billing statistics */
chatsRouter.get("/:id/stats", async (c) => {
  const id = c.req.param("id");
  const chatRepo = new ChatRepository(c.get("db"));
  const messageRepo = new MessageRepository(c.get("db"));

  const chat = await chatRepo.findById(id);
  if (!chat) {
    throw new NotFoundError(`Chat with id '${id}' does not exist`);
  }
  if (chat.userId !== c.get("user").id) {
    throw new ForbiddenError("You do not have access to this chat");
  }

  const stats = await messageRepo.getStatsByChatId(id);
  return c.json(stats);
});

/** DELETE /api/chats/:id */
chatsRouter.delete("/:id", async (c) => {
  const id = c.req.param("id");
  const repo = new ChatRepository(c.get("db"));

  const existing = await repo.findById(id);
  if (!existing) {
    throw new NotFoundError(`Chat with id '${id}' does not exist`);
  }
  if (existing.userId !== c.get("user").id) {
    throw new ForbiddenError("You do not have access to this chat");
  }

  await repo.delete(id);
  return c.body(null, 204);
});

export { chatsRouter };
