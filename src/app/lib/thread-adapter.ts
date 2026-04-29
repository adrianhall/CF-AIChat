import type { RemoteThreadListAdapter, ThreadMessageLike } from "@assistant-ui/react";
import { createAssistantStream } from "assistant-stream";
import { apiFetch } from "./api";

/** Shape of a chat object returned by the backend. */
export interface ApiChat {
  id: string;
  userId: string;
  title: string;
  model: string;
  hidden: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Shape of a message object returned by the backend. */
export interface ApiMessage {
  id: string;
  chatId: string;
  role: "user" | "assistant" | "system";
  content: string;
  tokensIn: number | null;
  tokensOut: number | null;
  cost: number | null;
  createdAt: string;
}

/** Shape of a paginated response from the backend. */
interface PaginatedResponse<T> {
  data: T[];
  _page: {
    page: number;
    per_page: number;
    total_items: number;
    total_pages: number;
  };
  _links: {
    prev?: { href: string };
    next?: { href: string };
    [key: string]: { href: string } | undefined;
  };
}

// ---------------------------------------------------------------------------
// Model state bridge
// ---------------------------------------------------------------------------
// The selected model is shared between React components (ModelSelector) and
// plain-JS adapter functions (initialize). This module-level getter bridges
// the two worlds, similar to the setResolveChatId pattern.

export type ModelId = "dynamic/fast" | "dynamic/normal" | "dynamic/max";

let _getSelectedModel: () => ModelId = () => "dynamic/normal";

/** Inject a getter for the currently-selected model. Called by the runtime provider. */
export function setModelGetter(fn: () => ModelId) {
  _getSelectedModel = fn;
}

/** Read the currently-selected model from within adapter functions. */
export function getSelectedModel(): ModelId {
  return _getSelectedModel();
}

/** Update the model for an existing chat on the backend. */
export async function updateChatModel(remoteId: string, model: ModelId): Promise<void> {
  const res = await apiFetch(`/api/chats/${remoteId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
  });
  if (!res.ok) throw new Error(`Failed to update model: ${res.status}`);
}

// ---------------------------------------------------------------------------
// Message helpers
// ---------------------------------------------------------------------------

/**
 * Fetch all messages for a chat by starting from the last page and
 * working backwards. Returns messages in chronological order.
 */
export async function fetchAllMessages(chatId: string): Promise<ApiMessage[]> {
  const firstRes = await apiFetch(`/api/chats/${chatId}/messages?page=last`);
  if (!firstRes.ok) {
    if (firstRes.status === 404) return [];
    throw new Error(`Failed to fetch messages: ${firstRes.status}`);
  }

  const firstPage: PaginatedResponse<ApiMessage> = await firstRes.json();
  const allMessages: ApiMessage[] = [...firstPage.data];
  let currentPage = firstPage._page.page;

  while (currentPage > 1) {
    currentPage--;
    const res = await apiFetch(`/api/chats/${chatId}/messages?page=${currentPage}`);
    if (!res.ok) break;
    const page: PaginatedResponse<ApiMessage> = await res.json();
    allMessages.unshift(...page.data);
  }

  return allMessages;
}

/** Convert a backend message to assistant-ui's ThreadMessageLike. */
export function convertApiMessage(msg: ApiMessage): ThreadMessageLike {
  return {
    id: msg.id,
    role: msg.role,
    content: [{ type: "text", text: msg.content }],
    createdAt: new Date(msg.createdAt),
  };
}

// ---------------------------------------------------------------------------
// Thread list adapter
// ---------------------------------------------------------------------------

/**
 * RemoteThreadListAdapter that maps assistant-ui thread operations
 * to the backend's /api/chats REST endpoints.
 */
export const threadListAdapter: RemoteThreadListAdapter = {
  async list() {
    const res = await apiFetch("/api/chats?include_hidden=true");
    if (!res.ok) throw new Error(`Failed to list chats: ${res.status}`);
    const body: PaginatedResponse<ApiChat> = await res.json();

    return {
      threads: body.data.map((chat) => ({
        remoteId: chat.id,
        title: chat.title,
        status: chat.hidden ? ("archived" as const) : ("regular" as const),
      })),
    };
  },

  async initialize() {
    const model = getSelectedModel();
    const res = await apiFetch("/api/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model }),
    });
    if (!res.ok) throw new Error(`Failed to create chat: ${res.status}`);
    const chat: ApiChat = await res.json();
    return { remoteId: chat.id, externalId: undefined };
  },

  async rename(remoteId, title) {
    const res = await apiFetch(`/api/chats/${remoteId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) throw new Error(`Failed to rename chat: ${res.status}`);
  },

  async archive(remoteId) {
    const res = await apiFetch(`/api/chats/${remoteId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hidden: true }),
    });
    if (!res.ok) throw new Error(`Failed to archive chat: ${res.status}`);
  },

  async unarchive(remoteId) {
    const res = await apiFetch(`/api/chats/${remoteId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hidden: false }),
    });
    if (!res.ok) throw new Error(`Failed to unarchive chat: ${res.status}`);
  },

  async delete(remoteId) {
    const res = await apiFetch(`/api/chats/${remoteId}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Failed to delete chat: ${res.status}`);
    }
  },

  async fetch(remoteId) {
    const res = await apiFetch(`/api/chats/${remoteId}`);
    if (!res.ok) throw new Error(`Failed to fetch chat: ${res.status}`);
    const chat: ApiChat = await res.json();
    return {
      remoteId: chat.id,
      title: chat.title,
      status: chat.hidden ? ("archived" as const) : ("regular" as const),
    };
  },

  async generateTitle(remoteId) {
    let title = "New Chat";

    try {
      const res = await apiFetch(`/api/chats/${remoteId}`);
      if (res.ok) {
        const chat: ApiChat = await res.json();
        if (chat.title && chat.title !== "New Chat") {
          title = chat.title;
        }
      }
    } catch {
      // Fall back to "New Chat" on any error
    }

    return createAssistantStream(async (controller) => {
      controller.appendText(title);
    });
  },
};
