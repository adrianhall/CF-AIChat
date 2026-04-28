import { useMemo, type ReactNode } from "react";
import {
  AssistantRuntimeProvider,
  useLocalRuntime,
  useRemoteThreadListRuntime,
  type ChatModelAdapter,
  type RemoteThreadListAdapter,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { createAssistantStream } from "assistant-stream";
import { UsageProvider } from "../../../src/app/providers/usage";

/**
 * A no-op chat model adapter for testing. Returns a static response.
 */
const testAdapter: ChatModelAdapter = {
  async *run() {
    yield { content: [{ type: "text", text: "Test response" }] };
  },
};

/**
 * Provides a minimal assistant-ui runtime context for component tests.
 * Uses a single in-memory thread with no thread list.
 */
export function TestRuntimeProvider({
  children,
  initialMessages,
}: {
  children: ReactNode;
  initialMessages?: ThreadMessageLike[];
}) {
  const runtime = useLocalRuntime(testAdapter, {
    initialMessages,
  });
  return (
    <UsageProvider>
      <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>
    </UsageProvider>
  );
}

/** Metadata for a seeded thread in the test runtime. */
export interface SeededThread {
  remoteId: string;
  title: string;
  status: "regular" | "archived";
}

/**
 * Provides an assistant-ui runtime with a pre-populated thread list.
 * This lets components like `ThreadListPrimitive.Items` actually render
 * their `ThreadListItem` callbacks during tests.
 */
export function TestThreadListRuntimeProvider({
  children,
  threads,
}: {
  children: ReactNode;
  threads: SeededThread[];
}) {
  const adapter = useMemo<RemoteThreadListAdapter>(
    () => ({
      async list() {
        return {
          threads: threads.map((t) => ({
            remoteId: t.remoteId,
            title: t.title,
            status: t.status,
          })),
        };
      },
      async initialize() {
        return { remoteId: `new-${Date.now()}`, externalId: undefined };
      },
      async rename() {},
      async archive() {},
      async unarchive() {},
      async delete() {},
      async fetch(remoteId) {
        const t = threads.find((th) => th.remoteId === remoteId);
        return {
          remoteId,
          title: t?.title ?? "Unknown",
          status: t?.status ?? "regular",
        };
      },
      async generateTitle() {
        return createAssistantStream(async (controller) => {
          controller.appendText("Test Title");
        });
      },
    }),
    [threads],
  );

  const runtime = useRemoteThreadListRuntime({
    runtimeHook: () => useLocalRuntime(testAdapter),
    adapter,
  });

  return (
    <UsageProvider>
      <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>
    </UsageProvider>
  );
}
