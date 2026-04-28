import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  ExportedMessageRepository,
  useLocalRuntime,
  useRemoteThreadListRuntime,
  RuntimeAdapterProvider,
  useAui,
  type ThreadHistoryAdapter,
} from "@assistant-ui/react";
import { chatModelAdapter, setResolveChatId } from "../lib/chat-adapter";
import {
  threadListAdapter,
  fetchAllMessages,
  convertApiMessage,
  setModelGetter,
  type ApiChat,
  type ApiMessage,
  type ModelId,
} from "../lib/thread-adapter";
import { useModel } from "./model";
import { useUsage } from "./usage";
import { apiFetch } from "../lib/api";

/**
 * Fetch a chat's model from the backend and apply it.
 * Non-critical — errors are swallowed.
 */
export async function loadChatModel(
  remoteId: string,
  setModel: (m: ModelId) => void,
): Promise<void> {
  const res = await apiFetch(`/api/chats/${remoteId}`);
  if (!res.ok) return;
  const chat = (await res.json()) as ApiChat;
  if (chat?.model) setModel(chat.model as ModelId);
}

/**
 * Load the full message history for a thread from the backend.
 * Returns both the ExportedMessageRepository and the raw API messages
 * (so usage data can be extracted).
 */
export async function loadThreadHistory(
  remoteId: string | undefined,
): Promise<{ repo: ExportedMessageRepository; apiMessages: ApiMessage[] }> {
  if (!remoteId) {
    return { repo: ExportedMessageRepository.fromArray([]), apiMessages: [] };
  }
  const apiMessages = await fetchAllMessages(remoteId);
  const repo = ExportedMessageRepository.fromArray(apiMessages.map(convertApiMessage));
  return { repo, apiMessages };
}

/**
 * Thread-scoped provider rendered by the RemoteThreadListAdapter.
 *
 * Responsibilities:
 *  1. Wire the history adapter so messages load from the backend on thread switch.
 *  2. Bridge `useAui` into the ChatModelAdapter so it can resolve the
 *     remote chat ID (including awaiting first-message initialization).
 *  3. Load the chat's model from the backend when switching threads.
 *  4. Populate usage data from message history.
 */
function ThreadScopedProvider({ children }: { children: ReactNode }) {
  const aui = useAui();
  const { setModel } = useModel();
  const { loadFromMessages, reset } = useUsage();

  // Store usage callbacks in refs so the history useMemo stays referentially
  // stable (only depends on `aui`). This avoids recreating the adapter object
  // which can confuse the assistant-ui thread list during initialization.
  const loadFromMessagesRef = useRef(loadFromMessages);
  loadFromMessagesRef.current = loadFromMessages;
  const resetRef = useRef(reset);
  resetRef.current = reset;

  // Bridge: give the ChatModelAdapter a way to resolve the remote ID.
  useEffect(() => {
    setResolveChatId(async () => {
      const { remoteId } = await aui.threadListItem().initialize();
      return remoteId;
    });
  }, [aui]);

  // Load the chat's model when switching to an existing thread.
  useEffect(() => {
    const { remoteId } = aui.threadListItem().getState();
    if (!remoteId) return;
    loadChatModel(remoteId, setModel).catch(() => {});
  }, [aui, setModel]);

  const history = useMemo<ThreadHistoryAdapter>(
    () => ({
      async load() {
        const { remoteId } = aui.threadListItem().getState();

        // Reset usage data at the start of each load (thread switch / new thread)
        resetRef.current();

        const { repo, apiMessages } = await loadThreadHistory(remoteId);
        // Populate usage context from persisted message data
        if (remoteId && apiMessages.length > 0) {
          loadFromMessagesRef.current(remoteId, apiMessages);
        }
        return repo;
      },
      async append() {},
    }),
    [aui],
  );

  return <RuntimeAdapterProvider adapters={{ history }}>{children}</RuntimeAdapterProvider>;
}

/** Full adapter with thread-scoped provider attached. */
const adapterWithProvider = {
  ...threadListAdapter,
  unstable_Provider: ThreadScopedProvider,
};

/**
 * Top-level runtime provider. Wraps the entire app with assistant-ui
 * runtime context, wiring the chat model adapter and thread list adapter.
 */
export function ChatRuntimeProvider({ children }: { children: ReactNode }) {
  const { model } = useModel();

  // Bridge the React model state into the plain-JS adapter so
  // initialize() can read the selected model when creating a chat.
  useEffect(() => {
    setModelGetter(() => model);
  }, [model]);

  const runtime = useRemoteThreadListRuntime({
    runtimeHook: useRuntimeForThread,
    adapter: adapterWithProvider,
  });

  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}

function useRuntimeForThread() {
  return useLocalRuntime(chatModelAdapter);
}
