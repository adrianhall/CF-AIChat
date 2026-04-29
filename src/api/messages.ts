import { Hono } from "hono";
import type { AppEnv } from "./index";
import { ChatRepository } from "../repositories/chat";
import { MessageRepository } from "../repositories/message";
import { generateUlid } from "../lib/ulid";
import { BadRequestError, ForbiddenError, NotFoundError } from "./errors";
import { buildPaginatedResponse, resolvePage, PAGE_SIZE } from "./pagination";
import { streamAIChat, type ChatMessage } from "../lib/ai-adapter";

const messagesRouter = new Hono<AppEnv>();

/** Helper: ensure the parent chat exists and belongs to the given user */
async function requireChat(chatRepo: ChatRepository, chatId: string, userId: string) {
  const chat = await chatRepo.findById(chatId);
  if (!chat) {
    throw new NotFoundError(`Chat with id '${chatId}' does not exist`);
  }
  if (chat.userId !== userId) {
    throw new ForbiddenError("You do not have access to this chat");
  }
  return chat;
}

/** POST /api/chats/:chatId/messages — create message + stream AI response */
messagesRouter.post("/", async (c) => {
  const chatId = c.req.param("chatId") as string;
  const chatRepo = new ChatRepository(c.get("db"));
  const messageRepo = new MessageRepository(c.get("db"));

  const chat = await requireChat(chatRepo, chatId, c.get("user").id);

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

  // 2. Build conversation history for the AI call
  const allMessages = await messageRepo.listAllByChatId(chatId);
  const chatMessages: ChatMessage[] = allMessages.map((m) => ({
    role: m.role as ChatMessage["role"],
    content: m.content,
  }));

  // Generate a title on the very first message of the chat
  const isFirstMessage = allMessages.length === 1;
  const titleConfig = isFirstMessage ? { userMessage: body.content } : undefined;

  // 3. Call AI adapter — returns SSE stream + completion promise
  const assistantMessageId = generateUlid();
  const { stream, completion } = await streamAIChat(
    c.env.AI,
    c.env.AI_GATEWAY_NAME,
    chat.model,
    chatMessages,
    { chatId, messageId: assistantMessageId },
    titleConfig,
  );

  // 4. Persist assistant message (and title when generated) after stream completes
  const persistAssistant = completion.then(async (result) => {
    await messageRepo.create({
      id: assistantMessageId,
      chatId,
      role: "assistant",
      content: result.content,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      cost: result.cost,
    });

    if (result.title) {
      await chatRepo.update(chatId, { title: result.title });
    }
  });

  // Keep worker alive for persistence even after response is sent
  c.executionCtx.waitUntil(persistAssistant);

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

  await requireChat(chatRepo, chatId, c.get("user").id);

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

  await requireChat(chatRepo, chatId, c.get("user").id);

  const message = await messageRepo.findById(chatId, messageId);
  if (!message) {
    throw new NotFoundError(`Message with id '${messageId}' does not exist in chat '${chatId}'`);
  }
  return c.json(message);
});

export { messagesRouter };
