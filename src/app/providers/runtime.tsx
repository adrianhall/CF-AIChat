import { useEffect, useMemo, type ReactNode } from "react";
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
} from "../lib/thread-adapter";
import { useModel } from "./model";
import { apiFetch } from "../lib/api";

/**
 * Thread-scoped provider rendered by the RemoteThreadListAdapter.
 *
 * Responsibilities:
 *  1. Wire the history adapter so messages load from the backend on thread switch.
 *  2. Bridge `useAui` into the ChatModelAdapter so it can resolve the
 *     remote chat ID (including awaiting first-message initialization).
 *  3. Load the chat's model from the backend when switching threads.
 */
function ThreadScopedProvider({ children }: { children: ReactNode }) {
  const aui = useAui();
  const { setModel } = useModel();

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

    apiFetch(`/api/chats/${remoteId}`)
      .then((res) => (res.ok ? (res.json() as Promise<ApiChat>) : null))
      .then((chat) => {
        if (chat?.model) setModel(chat.model as "dynamic/fast" | "dynamic/normal" | "dynamic/max");
      })
      .catch(() => {
        // Non-critical: leave model at current value.
      });
  }, [aui, setModel]);

  const history = useMemo<ThreadHistoryAdapter>(
    () => ({
      async load() {
        const { remoteId } = aui.threadListItem().getState();
        if (!remoteId) return ExportedMessageRepository.fromArray([]);

        const apiMessages = await fetchAllMessages(remoteId);
        return ExportedMessageRepository.fromArray(apiMessages.map(convertApiMessage));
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
