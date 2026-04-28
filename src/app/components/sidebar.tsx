import { type FC } from "react";
import { ThreadListPrimitive, ThreadListItemPrimitive } from "@assistant-ui/react";
import { PlusIcon } from "@radix-ui/react-icons";
import { Trash2, Archive, ArchiveRestore, PanelLeftClose, PanelLeft } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";
import { CloudflareIcon } from "./icons/cloudflare";

interface SidebarProps {
  open: boolean;
  onToggle: () => void;
}

export const Sidebar: FC<SidebarProps> = ({ open, onToggle }) => {
  return (
    <>
      {/* Overlay for mobile */}
      {open && (
        <div
          className="fixed inset-0 z-20 bg-black/30 lg:hidden"
          onClick={onToggle}
          aria-hidden="true"
        />
      )}

      {/* Sidebar panel */}
      <aside
        data-open={open}
        className="fixed inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)] transition-transform duration-200 data-[open=false]:-translate-x-full lg:relative lg:z-auto lg:data-[open=false]:-translate-x-full"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-3">
          <div className="flex items-center gap-2">
            <CloudflareIcon className="h-5 w-8 text-[#f6821f]" />
            <span className="text-sm font-medium text-[var(--color-text)]">AI Chat</span>
          </div>
          <button
            type="button"
            onClick={onToggle}
            aria-label="Close sidebar"
            className="flex size-9 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-hover-overlay)]"
          >
            <PanelLeftClose width={18} height={18} />
          </button>
        </div>

        {/* New Chat button */}
        <div className="px-3 pb-2">
          <ThreadListPrimitive.New className="flex w-full items-center gap-2 rounded-full border border-[var(--color-border)] px-4 py-2.5 text-sm text-[var(--color-text)] transition-colors hover:bg-[var(--color-hover-overlay)]">
            <PlusIcon width={16} height={16} />
            <span>New chat</span>
          </ThreadListPrimitive.New>
        </div>

        {/* Thread list */}
        <ThreadListPrimitive.Root className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2">
          <ThreadListPrimitive.Items components={{ ThreadListItem: SidebarThreadItem }} />
        </ThreadListPrimitive.Root>

        {/* Archived threads */}
        <ThreadListPrimitive.Root className="flex min-h-0 flex-col overflow-y-auto border-t border-[var(--color-border)] px-2">
          <ThreadListPrimitive.Items archived components={{ ThreadListItem: ArchivedThreadItem }} />
        </ThreadListPrimitive.Root>

        {/* Footer: theme toggle */}
        <div className="flex items-center justify-between border-t border-[var(--color-border)] p-3">
          <span className="text-xs text-[var(--color-text-subtle)]">Theme</span>
          <ThemeToggle />
        </div>
      </aside>

      {/* Toggle button (visible when sidebar is closed) */}
      {!open && (
        <button
          type="button"
          onClick={onToggle}
          aria-label="Open sidebar"
          className="fixed left-3 top-3 z-10 flex size-9 items-center justify-center rounded-full bg-[var(--color-surface)] text-[var(--color-text-muted)] shadow-sm transition-colors hover:bg-[var(--color-hover-overlay)]"
        >
          <PanelLeft width={18} height={18} />
        </button>
      )}
    </>
  );
};

const SidebarThreadItem: FC = () => {
  return (
    <ThreadListItemPrimitive.Root className="group/item flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-[var(--color-hover-overlay)] data-[active]:bg-[var(--color-hover-overlay)]">
      <ThreadListItemPrimitive.Trigger className="min-w-0 flex-1 truncate text-left text-[var(--color-text)]">
        <ThreadListItemPrimitive.Title fallback="New Chat" />
      </ThreadListItemPrimitive.Trigger>
      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/item:opacity-100 group-focus-within/item:opacity-100">
        <ThreadListItemPrimitive.Archive
          className="flex size-7 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-hover-overlay)]"
          aria-label="Archive chat"
        >
          <Archive width={14} height={14} />
        </ThreadListItemPrimitive.Archive>
        <ThreadListItemPrimitive.Delete
          className="flex size-7 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:text-red-500 hover:bg-[var(--color-hover-overlay)]"
          aria-label="Delete chat"
        >
          <Trash2 width={14} height={14} />
        </ThreadListItemPrimitive.Delete>
      </div>
    </ThreadListItemPrimitive.Root>
  );
};

const ArchivedThreadItem: FC = () => {
  return (
    <ThreadListItemPrimitive.Root className="group/item flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-[var(--color-hover-overlay)] data-[active]:bg-[var(--color-hover-overlay)]">
      <ThreadListItemPrimitive.Trigger className="min-w-0 flex-1 truncate text-left text-[var(--color-text-subtle)]">
        <ThreadListItemPrimitive.Title fallback="New Chat" />
      </ThreadListItemPrimitive.Trigger>
      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/item:opacity-100 group-focus-within/item:opacity-100">
        <ThreadListItemPrimitive.Unarchive
          className="flex size-7 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-hover-overlay)]"
          aria-label="Unarchive chat"
        >
          <ArchiveRestore width={14} height={14} />
        </ThreadListItemPrimitive.Unarchive>
        <ThreadListItemPrimitive.Delete
          className="flex size-7 items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:text-red-500 hover:bg-[var(--color-hover-overlay)]"
          aria-label="Delete chat"
        >
          <Trash2 width={14} height={14} />
        </ThreadListItemPrimitive.Delete>
      </div>
    </ThreadListItemPrimitive.Root>
  );
};
