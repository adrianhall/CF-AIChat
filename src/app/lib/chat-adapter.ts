import type { ChatModelAdapter, ChatModelRunResult } from "@assistant-ui/react";
import { apiFetch } from "./api";

/** Billing metadata received from the backend's custom SSE event. */
export interface UsageData {
  tokensIn: number;
  tokensOut: number;
  cost: number;
  /** AI-generated title, present only on the first message of a chat. */
  title?: string;
}

/**
 * Parse a single SSE `data: ...` line into a typed chunk object.
 * Returns `null` for the `[DONE]` sentinel or non-parseable lines.
 */
export function parseSSEChunk(line: string): { content?: string; done: boolean } | null {
  if (!line.startsWith("data: ")) return null;
  const payload = line.slice("data: ".length).trim();
  if (payload === "[DONE]") return { done: true };

  try {
    const chunk = JSON.parse(payload);
    const delta = chunk?.choices?.[0]?.delta;
    return { content: delta?.content ?? undefined, done: false };
  } catch {
    return null;
  }
}

/**
 * Parse a usage metadata `data:` line from the custom `event: usage` SSE event.
 * Returns the usage data or null if unparseable.
 */
export function parseUsageData(line: string): UsageData | null {
  if (!line.startsWith("data: ")) return null;
  const payload = line.slice("data: ".length).trim();
  try {
    const parsed = JSON.parse(payload);
    if (typeof parsed.tokensIn === "number" && typeof parsed.tokensOut === "number") {
      return {
        tokensIn: parsed.tokensIn,
        tokensOut: parsed.tokensOut,
        cost: parsed.cost ?? 0,
        ...(typeof parsed.title === "string" ? { title: parsed.title } : {}),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reads a `ReadableStream<Uint8Array>` as SSE lines, yielding each
 * non-empty line. Handles line buffering across chunk boundaries.
 */
export async function* readSSELines(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      // Keep the last partial line in the buffer
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed) yield trimmed;
      }
    }

    // Flush remaining buffer
    if (buffer.trim()) yield buffer.trim();
  } finally {
    reader.releaseLock();
  }
}

/**
 * Callback that resolves the remote chat ID for the current thread.
 * Set by the runtime provider via `setResolveChatId()`.
 */
type ResolveChatId = () => Promise<string>;

let _resolveChatId: ResolveChatId | null = null;

/**
 * Called by the runtime provider to inject the function that resolves
 * the current thread's remote chat ID. This bridges the React world
 * (useAui) into the plain-JS ChatModelAdapter.
 */
export function setResolveChatId(fn: ResolveChatId) {
  _resolveChatId = fn;
}

/**
 * Callback to publish usage data after a message stream completes.
 * Set by the UsageProvider via `setUsageCallback()`.
 */
type UsageCallback = (chatId: string, usage: UsageData) => void;

let _onUsage: UsageCallback | null = null;

/** Called by the UsageProvider to inject the usage callback. */
export function setUsageCallback(fn: UsageCallback) {
  _onUsage = fn;
}

/**
 * Callback to publish a generated title after the first message stream completes.
 * Set via `setTitleCallback()`.
 */
type TitleCallback = (chatId: string, title: string) => void;

let _onTitle: TitleCallback | null = null;

/** Register the callback that fires when a title is received from backend metadata. */
export function setTitleCallback(fn: TitleCallback) {
  _onTitle = fn;
}

/**
 * Callback to bulk-load usage data when thread history is loaded.
 * Set by the UsageProvider via `setHistoryUsageLoader()`.
 * This bridges the plain-JS history adapter into the React usage context
 * without requiring useUsage() in the thread-scoped provider.
 */
type HistoryUsageLoader = (
  chatId: string,
  messages: Array<{
    id: string;
    tokensIn: number | null;
    tokensOut: number | null;
    cost: number | null;
  }>,
) => void;

let _onHistoryLoad: HistoryUsageLoader | null = null;

/** Called by the UsageProvider to inject the history usage loader. */
export function setHistoryUsageLoader(fn: HistoryUsageLoader) {
  _onHistoryLoad = fn;
}

/** Called by the history adapter after loading thread messages. */
export function notifyHistoryUsage(
  chatId: string,
  messages: Array<{
    id: string;
    tokensIn: number | null;
    tokensOut: number | null;
    cost: number | null;
  }>,
) {
  if (_onHistoryLoad) _onHistoryLoad(chatId, messages);
}

/**
 * ChatModelAdapter that sends the user's latest message to the backend
 * and streams the response as OpenAI-compatible SSE events.
 *
 * Handles the custom `event: usage` metadata event injected by the backend
 * to capture per-message billing data.
 */
export const chatModelAdapter: ChatModelAdapter = {
  async *run({ messages, abortSignal }): AsyncGenerator<ChatModelRunResult> {
    // Extract the last user message
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage) return;

    const textParts = lastMessage.content.filter((p) => p.type === "text");
    const content = textParts.map((p) => p.text).join("\n");
    if (!content.trim()) return;

    if (!_resolveChatId) {
      throw new Error("Chat runtime not initialised — resolveChatId is not set");
    }
    const chatId = await _resolveChatId();

    const response = await apiFetch(`/api/chats/${chatId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
      signal: abortSignal,
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      throw new Error(`API error ${response.status}: ${errorBody}`);
    }

    if (!response.body) {
      throw new Error("Response body is null — expected SSE stream");
    }

    let fullText = "";
    let pendingEventType = "";
    let usageData: UsageData | null = null;
    let contentDone = false;

    for await (const line of readSSELines(response.body, abortSignal)) {
      // Track custom SSE event types (e.g., "event: usage")
      if (line.startsWith("event: ")) {
        pendingEventType = line.slice(7).trim();
        continue;
      }

      // Handle custom usage metadata event
      if (pendingEventType === "usage") {
        usageData = parseUsageData(line);
        pendingEventType = "";
        continue;
      }
      pendingEventType = "";

      // After [DONE], keep reading for custom events (usage metadata)
      if (contentDone) continue;

      // Handle normal data events
      const parsed = parseSSEChunk(line);
      if (!parsed) continue;
      if (parsed.done) {
        contentDone = true;
        continue;
      }
      if (parsed.content) {
        fullText += parsed.content;
        yield { content: [{ type: "text", text: fullText }] };
      }
    }

    // Notify the usage store if we received billing data
    if (usageData && _onUsage) {
      _onUsage(chatId, usageData);
    }

    // Notify title listener if the backend generated a title
    if (usageData?.title && _onTitle) {
      _onTitle(chatId, usageData.title);
    }
  },
};
