import type { ChatModelAdapter, ChatModelRunResult } from "@assistant-ui/react";
import { apiFetch } from "./api";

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
 * ChatModelAdapter that sends the user's latest message to the backend
 * and streams the response as OpenAI-compatible SSE events.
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

    for await (const line of readSSELines(response.body, abortSignal)) {
      const parsed = parseSSEChunk(line);
      if (!parsed) continue;
      if (parsed.done) break;
      if (parsed.content) {
        fullText += parsed.content;
        yield { content: [{ type: "text", text: fullText }] };
      }
    }
  },
};
