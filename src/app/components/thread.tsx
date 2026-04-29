import { useRef, useState, type FC } from "react";
import {
  ActionBarPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
} from "@assistant-ui/react";
import { Pencil1Icon, ReloadIcon } from "@radix-ui/react-icons";
import {
  CopyIcon,
  SendHorizonal,
  Square,
  ThumbsDown,
  ThumbsUp,
  ChevronDown,
  Info,
} from "lucide-react";
import { MarkdownText } from "./markdown-text";
import { CloudflareIcon } from "./icons/cloudflare";
import { useModel } from "../providers/model";
import { useUsage, type ChatAggregateStats } from "../providers/usage";
import { updateChatModel, type ModelId } from "../lib/thread-adapter";

/** Format a cost value as a human-readable USD string. */
export function formatCost(cost: number): string {
  if (cost === 0) return "$0.00";
  if (cost < 0.01) return `$${cost.toFixed(4)}`;
  return `$${cost.toFixed(2)}`;
}

/** Format a token count with thousands separator. */
export function formatTokens(n: number): string {
  return n.toLocaleString();
}

export const ChatThread: FC = () => {
  return (
    <ThreadPrimitive.Root className="flex h-full flex-col items-stretch bg-[var(--color-surface)]">
      <ThreadPrimitive.Empty>
        <div className="flex h-full flex-col justify-center px-4">
          <div className="mx-auto w-full max-w-3xl">
            <div className="mb-1 flex items-center gap-3">
              <CloudflareIcon className="h-5 w-8 text-[#f6821f]" />
              <p className="text-xl text-[var(--color-text)]">Hello there</p>
            </div>
            <p className="mb-6 text-4xl text-[var(--color-text)]">Where would you like to start?</p>
          </div>
          <Composer />
        </div>
      </ThreadPrimitive.Empty>

      <AuiIf condition={(s) => s.thread.isEmpty === false}>
        <ChatTitleBar />
        <ChatStatsBar />
        <ThreadPrimitive.Viewport className="flex grow flex-col overflow-y-scroll pt-4">
          <ThreadPrimitive.Messages components={{ Message: ChatMessage }} />
          <AuiIf condition={(s) => s.thread.isRunning}>
            <TypingIndicator />
          </AuiIf>
        </ThreadPrimitive.Viewport>
        <div className="space-y-2">
          <Composer />
          <p className="my-3 text-center text-xs text-[var(--color-text-subtle)]">
            Responses are AI-generated. Always verify important information.
          </p>
        </div>
      </AuiIf>
    </ThreadPrimitive.Root>
  );
};

export const ChatTitleBar: FC = () => {
  const title = useAuiState((s) => s.threadListItem.title);
  const displayTitle = title && title !== "New Chat" ? title : null;

  if (!displayTitle) return null;

  return (
    <div
      data-testid="chat-title-bar"
      className="flex items-center justify-center border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-sm font-medium text-[var(--color-text)]"
    >
      {displayTitle}
    </div>
  );
};

export const ChatStatsBar: FC = () => {
  const { chatStats } = useUsage();
  const hasData = chatStats.messageCount > 0 && (chatStats.tokensIn > 0 || chatStats.tokensOut > 0);

  if (!hasData) return null;

  return (
    <div
      data-testid="chat-stats-bar"
      className="flex items-center justify-center gap-4 border-b border-[var(--color-border)] bg-[var(--color-stats-bar-bg)] px-4 py-1.5 text-xs text-[var(--color-text-subtle)]"
    >
      <span>
        Tokens: {formatTokens(chatStats.tokensIn)} in / {formatTokens(chatStats.tokensOut)} out
      </span>
      <span aria-hidden="true">·</span>
      <span>Cost: {formatCost(chatStats.totalCost)}</span>
    </div>
  );
};

export const ChatStatsBarContent: FC<{ chatStats: ChatAggregateStats }> = ({ chatStats }) => {
  return (
    <>
      <span>
        Tokens: {formatTokens(chatStats.tokensIn)} in / {formatTokens(chatStats.tokensOut)} out
      </span>
      <span aria-hidden="true">·</span>
      <span>Cost: {formatCost(chatStats.totalCost)}</span>
    </>
  );
};

const Composer: FC = () => {
  const isEmpty = useAuiState((s) => s.composer.isEmpty);
  const isRunning = useAuiState((s) => s.thread.isRunning);
  return (
    <ComposerPrimitive.Root
      data-empty={isEmpty}
      data-running={isRunning}
      className="group/composer mx-auto flex w-full max-w-3xl flex-col rounded-[2rem] bg-[var(--color-surface-composer)] p-3 shadow-[0_2px_8px_-2px_var(--color-composer-shadow)]"
    >
      <div className="flex flex-col gap-3">
        <div className="relative">
          <div className="max-h-96 w-full overflow-y-auto break-words">
            <ComposerPrimitive.Input
              placeholder="Ask Cloudflare"
              className="block min-h-6 w-full resize-none bg-transparent px-3 py-2 text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-subtle)]"
            />
          </div>
        </div>

        <div className="flex w-full items-center text-[var(--color-text-muted)]">
          <div className="min-w-0 flex-1" />

          <div className="flex items-center gap-2">
            <ModelSelector />
            <div className="relative size-10 shrink-0">
              <ComposerPrimitive.Send className="absolute inset-0 flex items-center justify-center rounded-full bg-[var(--color-send-btn)] text-[var(--color-send-btn-text)] transition-all duration-300 ease-out hover:bg-[var(--color-send-btn-hover)] group-data-[empty=true]/composer:scale-0 group-data-[running=true]/composer:scale-0 group-data-[empty=true]/composer:opacity-0 group-data-[running=true]/composer:opacity-0">
                <SendHorizonal width={20} height={20} />
              </ComposerPrimitive.Send>
              <ComposerPrimitive.Cancel className="absolute inset-0 flex items-center justify-center rounded-full bg-[var(--color-send-btn)] text-[var(--color-send-btn-text)] transition-all duration-300 ease-out hover:bg-[var(--color-send-btn-hover)] group-data-[running=false]/composer:scale-0 group-data-[running=false]/composer:opacity-0">
                <Square width={14} height={14} fill="currentColor" />
              </ComposerPrimitive.Cancel>
            </div>
          </div>
        </div>
      </div>
    </ComposerPrimitive.Root>
  );
};

const MODEL_OPTIONS: { id: ModelId; label: string }[] = [
  { id: "dynamic/fast", label: "Fast" },
  { id: "dynamic/normal", label: "Normal" },
  { id: "dynamic/max", label: "Max" },
];

const MODEL_LABELS: Record<string, string> = Object.fromEntries(
  MODEL_OPTIONS.map((o) => [o.id, o.label]),
);

export const ModelSelector: FC = () => {
  const { model, setModel } = useModel();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const aui = useAui();

  const handleSelect = (id: ModelId) => {
    setModel(id);
    setOpen(false);
    // If the chat already exists on the backend, persist the change.
    const { remoteId } = aui.threadListItem().getState();
    if (remoteId) {
      updateChatModel(remoteId, id).catch((err: unknown) => {
        console.error("Failed to update model", err);
      });
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        aria-label="Select model"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 text-sm transition hover:bg-[var(--color-hover-overlay)]"
      >
        <span>{MODEL_LABELS[model]}</span>
        <ChevronDown width={16} height={16} className="opacity-60" />
      </button>

      {open && (
        <>
          {/* Invisible backdrop to close on outside click */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />

          <div
            role="listbox"
            aria-label="Model options"
            className="absolute bottom-full right-0 z-50 mb-1 min-w-36 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-composer)] py-1 shadow-lg"
          >
            {MODEL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={model === opt.id}
                onClick={() => handleSelect(opt.id)}
                className={`flex w-full items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-[var(--color-hover-overlay)] ${model === opt.id ? "font-medium text-[var(--color-text)]" : "text-[var(--color-text-muted)]"}`}
              >
                {opt.label}
                {model === opt.id && <span className="ml-auto text-xs">&#10003;</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

const actionBtnClass =
  "flex size-8 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-hover-overlay)]";

export const MessageInfoBadge: FC<{ tokensIn: number; tokensOut: number; cost: number }> = ({
  tokensIn,
  tokensOut,
  cost,
}) => {
  return (
    <span className="group/info relative inline-flex">
      <button type="button" aria-label="Message usage info" className={actionBtnClass}>
        <Info width={14} height={14} />
      </button>
      <div
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[var(--color-tooltip-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--color-tooltip-text)] opacity-0 shadow-lg transition-opacity group-hover/info:opacity-100"
      >
        <div>Tokens in: {formatTokens(tokensIn)}</div>
        <div>Tokens out: {formatTokens(tokensOut)}</div>
        <div>Cost: {formatCost(cost)}</div>
      </div>
    </span>
  );
};

/**
 * Resolve usage data for the current assistant message.
 * Checks the usage map by message ID first (for loaded history), then
 * falls back to latestUsage for the most recent streamed message.
 */
function useMessageUsage() {
  const messageId = useAuiState((s) => s.message.id);
  const isLast = useAuiState((s) => s.message.isLast);
  const { getUsageByMessageId, latestUsage } = useUsage();

  // History messages are keyed by their API message ID
  const stored = getUsageByMessageId(messageId);
  if (stored) return stored;

  // For the last message (just streamed), use the latest streaming data
  if (isLast && latestUsage) return latestUsage;

  return null;
}

const ChatMessage: FC = () => {
  return (
    <MessagePrimitive.Root className="group/message relative mx-auto mb-4 flex w-full max-w-3xl flex-col pb-0.5">
      <AuiIf condition={(s) => s.message.role === "user"}>
        <div className="flex items-center justify-end gap-1">
          <ActionBarPrimitive.Root className="flex items-center gap-0.5 pt-1 opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100">
            <ActionBarPrimitive.Copy className={actionBtnClass}>
              <CopyIcon width={16} height={16} />
            </ActionBarPrimitive.Copy>
            <ActionBarPrimitive.Edit className={actionBtnClass}>
              <Pencil1Icon width={16} height={16} />
            </ActionBarPrimitive.Edit>
          </ActionBarPrimitive.Root>
          <div className="max-w-[85%] rounded-3xl rounded-tr bg-[var(--color-user-bubble)] px-4 py-3 text-[var(--color-text)]">
            <div className="prose prose-sm dark:prose-invert break-words">
              <MessagePrimitive.Parts components={{ Text: MessageText }} />
            </div>
          </div>
        </div>
      </AuiIf>

      <AuiIf condition={(s) => s.message.role === "assistant"}>
        <AssistantMessageContent />
      </AuiIf>
    </MessagePrimitive.Root>
  );
};

const AssistantMessageContent: FC = () => {
  const usage = useMessageUsage();

  return (
    <div className="flex items-start gap-3">
      <CloudflareIcon className="mt-1 h-5 w-8 shrink-0 text-[#f6821f]" />
      <div className="min-w-0 flex-1">
        <div className="prose prose-sm dark:prose-invert break-words text-[var(--color-text)] prose-li:my-1 prose-ol:my-1 prose-p:my-2 prose-ul:my-1">
          <MessagePrimitive.Parts components={{ Text: MessageText }} />
        </div>
        <ActionBarPrimitive.Root className="-ml-2 mt-2 flex items-center gap-0.5 opacity-0 transition-opacity duration-300 group-focus-within/message:opacity-100 group-hover/message:opacity-100">
          <ActionBarPrimitive.FeedbackPositive className={actionBtnClass}>
            <ThumbsUp width={14} height={14} />
          </ActionBarPrimitive.FeedbackPositive>
          <ActionBarPrimitive.FeedbackNegative className={actionBtnClass}>
            <ThumbsDown width={14} height={14} />
          </ActionBarPrimitive.FeedbackNegative>
          <ActionBarPrimitive.Reload className={actionBtnClass}>
            <ReloadIcon width={14} height={14} />
          </ActionBarPrimitive.Reload>
          <ActionBarPrimitive.Copy className={actionBtnClass}>
            <CopyIcon width={14} height={14} />
          </ActionBarPrimitive.Copy>
          {usage && (
            <MessageInfoBadge
              tokensIn={usage.tokensIn}
              tokensOut={usage.tokensOut}
              cost={usage.cost}
            />
          )}
        </ActionBarPrimitive.Root>
      </div>
    </div>
  );
};

const TypingIndicator: FC = () => {
  return (
    <div
      role="status"
      aria-label="Assistant is thinking"
      className="mx-auto mb-4 flex w-full max-w-3xl items-start gap-3"
    >
      <CloudflareIcon className="mt-1 h-5 w-8 shrink-0 text-[#f6821f]" />
      <div className="flex items-center gap-1.5 py-3">
        <div className="h-2 w-2 rounded-full bg-[var(--color-text-subtle)] animate-bounce [animation-delay:-0.3s]" />
        <div className="h-2 w-2 rounded-full bg-[var(--color-text-subtle)] animate-bounce [animation-delay:-0.15s]" />
        <div className="h-2 w-2 rounded-full bg-[var(--color-text-subtle)] animate-bounce" />
      </div>
    </div>
  );
};

const MessageText: FC<{ text: string }> = ({ text }) => {
  return <MarkdownText text={text} />;
};
