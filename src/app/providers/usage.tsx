import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { setUsageCallback, setHistoryUsageLoader, type UsageData } from "../lib/chat-adapter";

/** Per-message usage keyed by message ID. */
export type UsageMap = Map<string, UsageData>;

/** Minimal message shape accepted by loadFromMessages. */
export interface UsageMessage {
  id: string;
  tokensIn: number | null;
  tokensOut: number | null;
  cost: number | null;
}

interface UsageContextValue {
  /** Latest streaming usage (published by the chat adapter after each message). */
  latestUsage: UsageData | null;
  /** Chat-level aggregate stats. */
  chatStats: ChatAggregateStats;
  /** Look up per-message usage by assistant-ui message ID. */
  getUsageByMessageId: (messageId: string) => UsageData | undefined;
  /** Store usage for a specific chat (appends to aggregate). */
  pushUsage: (chatId: string, usage: UsageData) => void;
  /** Bulk-load usage data from API messages (e.g., on thread history load). */
  loadFromMessages: (chatId: string, messages: UsageMessage[]) => void;
  /** Reset all data (e.g., on thread switch). */
  reset: () => void;
}

export interface ChatAggregateStats {
  tokensIn: number;
  tokensOut: number;
  totalCost: number;
  messageCount: number;
}

const EMPTY_STATS: ChatAggregateStats = {
  tokensIn: 0,
  tokensOut: 0,
  totalCost: 0,
  messageCount: 0,
};

const UsageContext = createContext<UsageContextValue | null>(null);

export function UsageProvider({ children }: { children: ReactNode }) {
  const [usageMap] = useState<UsageMap>(() => new Map());
  const [latestUsage, setLatestUsage] = useState<UsageData | null>(null);
  const [chatStats, setChatStats] = useState<ChatAggregateStats>(EMPTY_STATS);
  // Counter to force re-renders when the Map mutates
  const [, setTick] = useState(0);
  const currentChatIdRef = useRef<string | null>(null);

  const recompute = useCallback(() => {
    let tokensIn = 0;
    let tokensOut = 0;
    let totalCost = 0;
    let messageCount = 0;
    for (const usage of usageMap.values()) {
      tokensIn += usage.tokensIn;
      tokensOut += usage.tokensOut;
      totalCost += usage.cost;
      messageCount++;
    }
    setChatStats({ tokensIn, tokensOut, totalCost, messageCount });
  }, [usageMap]);

  const getUsageByMessageId = useCallback(
    (messageId: string): UsageData | undefined => {
      return usageMap.get(messageId);
    },
    [usageMap],
  );

  const pushUsage = useCallback(
    (chatId: string, usage: UsageData) => {
      currentChatIdRef.current = chatId;
      // Use a synthetic key for streaming messages (no message ID available yet)
      const key = `_stream:${chatId}:${usageMap.size}`;
      usageMap.set(key, usage);
      setLatestUsage(usage);
      recompute();
      setTick((t) => t + 1);
    },
    [usageMap, recompute],
  );

  const loadFromMessages = useCallback(
    (chatId: string, msgs: UsageMessage[]) => {
      currentChatIdRef.current = chatId;
      usageMap.clear();
      for (const m of msgs) {
        if (m.tokensIn != null || m.tokensOut != null || m.cost != null) {
          // Key by message ID so ChatMessage can look up per-message data
          usageMap.set(m.id, {
            tokensIn: m.tokensIn ?? 0,
            tokensOut: m.tokensOut ?? 0,
            cost: m.cost ?? 0,
          });
        }
      }
      recompute();
      setTick((t) => t + 1);
    },
    [usageMap, recompute],
  );

  const reset = useCallback(() => {
    usageMap.clear();
    setLatestUsage(null);
    setChatStats(EMPTY_STATS);
    currentChatIdRef.current = null;
    setTick((t) => t + 1);
  }, [usageMap]);

  // Bridge the React world into the plain-JS adapters
  useEffect(() => {
    setUsageCallback((chatId, usage) => {
      pushUsage(chatId, usage);
    });
  }, [pushUsage]);

  useEffect(() => {
    setHistoryUsageLoader((chatId, msgs) => {
      loadFromMessages(chatId, msgs);
    });
  }, [loadFromMessages]);

  const value = useMemo<UsageContextValue>(
    () => ({
      latestUsage,
      chatStats,
      getUsageByMessageId,
      pushUsage,
      loadFromMessages,
      reset,
    }),
    [latestUsage, chatStats, getUsageByMessageId, pushUsage, loadFromMessages, reset],
  );

  return <UsageContext.Provider value={value}>{children}</UsageContext.Provider>;
}

export function useUsage(): UsageContextValue {
  const ctx = useContext(UsageContext);
  if (!ctx) throw new Error("useUsage must be used within a UsageProvider");
  return ctx;
}
