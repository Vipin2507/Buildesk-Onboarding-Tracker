import { Highlighter, Search } from "lucide-react";

import { cn } from "@/lib/utils";

export const TICKET_SEARCH_INPUT_CLASS =
  "h-8 w-full rounded-md border border-slate-400 bg-card pl-8 pr-3 text-xs text-foreground shadow-sm outline-none placeholder:text-slate-500 focus:border-primary focus:ring-2 focus:ring-ring/40 dark:border-slate-500 dark:placeholder:text-slate-400";

export function TicketListSearch({
  value,
  onChange,
  placeholder,
  highlightOn,
  onToggleHighlight,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  highlightOn: boolean;
  onToggleHighlight: () => void;
}) {
  return (
    <div className="flex min-w-[180px] flex-1 items-center gap-1.5 sm:max-w-md">
      <div className="relative min-w-[160px] flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/70" />
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label="Search tickets"
          className={TICKET_SEARCH_INPUT_CLASS}
        />
      </div>
      <button
        type="button"
        aria-pressed={highlightOn}
        title={highlightOn ? "Hide Support Desk highlight" : "Show Support Desk highlight"}
        onClick={onToggleHighlight}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium shadow-sm transition-colors",
          highlightOn
            ? "border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-400 dark:bg-amber-500/15 dark:text-amber-200"
            : "border-slate-400 bg-card text-foreground hover:bg-muted dark:border-slate-500",
        )}
      >
        <Highlighter className="h-3.5 w-3.5" />
        Highlight
      </button>
    </div>
  );
}
