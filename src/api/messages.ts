import { Hono } from "hono";
import type { AppEnv } from "./index";
import { ChatRepository } from "../repositories/chat";
import { MessageRepository } from "../repositories/message";
import { generateUlid } from "../lib/ulid";
import { BadRequestError, NotFoundError } from "./errors";
import { buildPaginatedResponse, resolvePage, PAGE_SIZE } from "./pagination";
import { generateFakeResponse, estimateTokens, estimateCost } from "../lib/fake-data";
import { createSSEStream } from "../lib/sse";

const messagesRouter = new Hono<AppEnv>();

/** Helper: ensure the parent chat exists */
async function requireChat(chatRepo: ChatRepository, chatId: string) {
  const chat = await chatRepo.findById(chatId);
  if (!chat) {
    throw new NotFoundError(`Chat with id '${chatId}' does not exist`);
  }
  return chat;
}

/** POST /api/chats/:chatId/messages — create message + stream fake response */
messagesRouter.post("/", async (c) => {
  const chatId = c.req.param("chatId") as string;
  const chatRepo = new ChatRepository(c.get("db"));
  const messageRepo = new MessageRepository(c.get("db"));

  const chat = await requireChat(chatRepo, chatId);

  const body = await c.req.json().catch(() => ({}));
  if (!body.content || typeof body.content !== "string" || body.content.trim() === "") {
    throw new BadRequestError("content must be a non-empty string");
  }

  // 1. Persist user message
  await messageRepo.create({
    id: generateUlid(),
    chatId,
    role: "user",
    content: body.content,
  });

  // 2. Generate fake assistant response
  const fakeContent = generateFakeResponse();
  const promptTokens = estimateTokens(body.content);
  const completionTokens = estimateTokens(fakeContent);
  const cost = estimateCost(promptTokens, completionTokens);

  // 3. Persist assistant message
  const assistantMessageId = generateUlid();
  await messageRepo.create({
    id: assistantMessageId,
    chatId,
    role: "assistant",
    content: fakeContent,
    tokensIn: promptTokens,
    tokensOut: completionTokens,
    cost,
  });

  // 4. Stream SSE response
  const stream = createSSEStream({
    messageId: assistantMessageId,
    model: chat.model,
    content: fakeContent,
    promptTokens,
    completionTokens,
    cost,
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});

/** GET /api/chats/:chatId/messages — paginated list */
messagesRouter.get("/", async (c) => {
  const chatId = c.req.param("chatId") as string;
  const chatRepo = new ChatRepository(c.get("db"));
  const messageRepo = new MessageRepository(c.get("db"));

  await requireChat(chatRepo, chatId);

  const totalItems = await messageRepo.countByChatId(chatId);
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const page = resolvePage(c.req.query("page"), totalPages);

  if (page === 0) {
    throw new BadRequestError("page must be a positive integer or 'last'");
  }

  const { data } = await messageRepo.list({ chatId, page });

  return c.json(buildPaginatedResponse(data, page, totalItems, `/api/chats/${chatId}/messages`));
});

/** GET /api/chats/:chatId/messages/:messageId — single message */
messagesRouter.get("/:messageId", async (c) => {
  const chatId = c.req.param("chatId") as string;
  const messageId = c.req.param("messageId") as string;
  const chatRepo = new ChatRepository(c.get("db"));
  const messageRepo = new MessageRepository(c.get("db"));

  await requireChat(chatRepo, chatId);

  const message = await messageRepo.findById(chatId, messageId);
  if (!message) {
    throw new NotFoundError(`Message with id '${messageId}' does not exist in chat '${chatId}'`);
  }
  return c.json(message);
});

export { messagesRouter };
