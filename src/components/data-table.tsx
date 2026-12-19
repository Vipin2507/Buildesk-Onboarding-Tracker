import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";

import { useIsMobile } from "@/hooks/use-mobile";
import { ArrowDown, ArrowUp, ChevronRight, Search } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

const ease = [0.22, 1, 0.36, 1] as const;

function sortValue(row: unknown, key: string): string | number {
  const value = (row as Record<string, unknown>)[key];
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value == null) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed !== "" && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      const asNum = Number(trimmed);
      if (Number.isFinite(asNum)) return asNum;
    }
    return value;
  }
  return String(value);
}

export type DataTableSelection = {
  selectedIds: Set<string>;
  onToggle: (id: string, checked: boolean) => void;
  onToggleAll: (ids: string[], checked: boolean) => void;
};

const TABLE_PAGE_SIZE_STORAGE_KEY = "buildesk.table.pageSize";
export const DATA_TABLE_PAGE_SIZE_OPTIONS = [15, 50, 100] as const;

function readStoredTablePageSize(fallback: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(TABLE_PAGE_SIZE_STORAGE_KEY);
    const n = raw ? Number(raw) : NaN;
    if (DATA_TABLE_PAGE_SIZE_OPTIONS.includes(n as (typeof DATA_TABLE_PAGE_SIZE_OPTIONS)[number])) {
      return n;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export function DataTable<T>({
  data,
  columns,
  searchKeys,
  hideSearch = false,
  searchQuery,
  onSearchQueryChange,
  pageSize: pageSizeProp = 15,
  pageSizeOptions = DATA_TABLE_PAGE_SIZE_OPTIONS,
  onRowClick,
  emptyState,
  actions,
  getRowId,
  selection,
  density = "compact",
  initialSortKey = null,
  initialSortDir = "asc",
  sortKey: controlledSortKey,
  sortDir: controlledSortDir,
  onSortChange,
  expandedRowId = null,
  expandedRowIds,
  renderExpandedRow,
  flush = false,
  getRowClassName,
  layout = "auto",
  expandDuration,
}: {
  data: T[];
  columns: {
    key: string;
    header: ReactNode;
    render: (row: T) => ReactNode;
    sortable?: boolean;
    /** Row field used when the column key is only a display id. */
    sortKey?: string;
    /** Width and alignment for both the header and the cell. */
    className?: string;
  }[];
  searchKeys?: (keyof T)[];
  /** When parent toolbar owns search. */
  hideSearch?: boolean;
  /** Controlled search (optional — falls back to internal state). */
  searchQuery?: string;
  onSearchQueryChange?: (value: string) => void;
  /** Initial rows per page (overridden by saved preference when present). */
  pageSize?: number;
  /** Rows-per-page choices shown in the footer. Pass `[]` to hide the selector. */
  pageSizeOptions?: readonly number[];
  onRowClick?: (row: T) => void;
  emptyState?: ReactNode;
  actions?: (row: T) => ReactNode;
  getRowId?: (row: T) => string;
  selection?: DataTableSelection;
  density?: "default" | "compact";
  initialSortKey?: string | null;
  initialSortDir?: "asc" | "desc";
  /** When set with onSortChange, the parent owns sort order (server-paged tables). */
  sortKey?: string | null;
  sortDir?: "asc" | "desc";
  onSortChange?: (key: string, dir: "asc" | "desc") => void;
  /** When set, renders expanded panels beneath matching rows (multi-expand). */
  expandedRowIds?: Set<string>;
  /** Single expanded row (legacy — use expandedRowIds for multi). */
  expandedRowId?: string | null;
  renderExpandedRow?: (row: T) => ReactNode;
  /** Edge-to-edge table — no side border/radius (for dense list pages). */
  flush?: boolean;
  getRowClassName?: (row: T) => string | undefined;
  /** `fixed` keeps percentage column widths from stretching short values. */
  layout?: "auto" | "fixed";
  /** Accordion duration in seconds for expanded rows. */
  expandDuration?: number;
}) {
  const isMobile = useIsMobile();
  const [internalSearch, setInternalSearch] = useState("");
  const search = searchQuery ?? internalSearch;
  const setSearch = onSearchQueryChange ?? setInternalSearch;
  const [sortKey, setSortKey] = useState<string | null>(initialSortKey);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initialSortDir);
  const [page, setPage] = useState(0);
  const allowPageSizeSelect = pageSizeOptions.length > 0;
  const resolvedOptions = allowPageSizeSelect ? [...pageSizeOptions] : [pageSizeProp];
  const [pageSize, setPageSize] = useState(() => {
    if (!allowPageSizeSelect) return pageSizeProp;
    const stored = readStoredTablePageSize(pageSizeProp);
    return resolvedOptions.includes(stored) ? stored : pageSizeProp;
  });

  useEffect(() => {
    if (!allowPageSizeSelect) setPageSize(pageSizeProp);
  }, [allowPageSizeSelect, pageSizeProp]);

  useEffect(() => {
    setPage(0);
  }, [search, pageSize]);

  const filtered = useMemo(() => {
    let rows = data;
    if (search && searchKeys) {
      const q = search.toLowerCase();
      rows = rows.filter((row) =>
        searchKeys.some((k) =>
          String(row[k] ?? "")
            .toLowerCase()
            .includes(q),
        ),
      );
    }
    const activeSortKey = onSortChange ? null : sortKey;
    if (activeSortKey) {
      const col = columns.find((c) => (c.sortKey ?? c.key) === activeSortKey || c.key === activeSortKey);
      if (col) {
        const valueKey = col.sortKey ?? col.key;
        rows = [...rows].sort((a, b) => {
          const av = sortValue(a, valueKey);
          const bv = sortValue(b, valueKey);
          if (typeof av === "number" && typeof bv === "number") {
            return sortDir === "asc" ? av - bv : bv - av;
          }
          const cmp = String(av).localeCompare(String(bv), undefined, {
            sensitivity: "base",
            numeric: true,
          });
          return sortDir === "asc" ? cmp : -cmp;
        });
      }
    }
    return rows;
  }, [data, search, searchKeys, sortKey, sortDir, columns, onSortChange]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const paged = filtered.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const showPager =
    filtered.length > 0 && (allowPageSizeSelect || filtered.length > pageSize || totalPages > 1);

  function handlePageSizeChange(next: number) {
    setPageSize(next);
    setPage(0);
    try {
      window.localStorage.setItem(TABLE_PAGE_SIZE_STORAGE_KEY, String(next));
    } catch {
      /* ignore */
    }
  }

  const filteredIds = useMemo(
    () => filtered.map((row, i) => getRowId?.(row) ?? String(i)),
    [filtered, getRowId],
  );
  const selectedFilteredCount = selection
    ? filteredIds.filter((id) => selection.selectedIds.has(id)).length
    : 0;
  const allFilteredSelected =
    selection != null && filteredIds.length > 0 && selectedFilteredCount === filteredIds.length;
  const someFilteredSelected =
    selection != null && selectedFilteredCount > 0 && !allFilteredSelected;

  if (data.length === 0 && emptyState) return <>{emptyState}</>;

  const compact = density === "compact";
  const cellPad = compact ? "px-2.5 py-1.5" : "px-4 py-3";
  const headPad = compact ? "px-2.5 py-1.5" : "px-4 py-2.5";
  const tableText = compact ? "text-xs" : "text-sm";
  const headText = compact ? "text-[11px]" : "text-xs";

  const primary = columns[0];
  const secondary = columns[1];
  const tertiary = columns.find(
    (c) =>
      /status|progress/i.test(c.key) ||
      (typeof c.header === "string" && /status|progress/i.test(c.header)),
  );
  const mobileExtras = columns
    .slice(2, 5)
    .filter((c) => c !== primary && c !== secondary && c !== tertiary);

  return (
    <div>
      {!hideSearch && searchKeys && (
        <div className="relative mb-3 w-full max-w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search…"
            className={cn(
              "w-full rounded-md border bg-background pr-3 text-sm outline-none focus:ring-2 focus:ring-ring/40",
              compact ? "h-8 pl-8 text-xs" : "h-10 pl-9 md:h-9",
            )}
          />
        </div>
      )}

      <div className="space-y-3 md:hidden">
        {selection && filtered.length > 0 && (
          <label className="flex items-center gap-2 rounded-lg border bg-muted/30 px-2.5 py-1.5 text-xs">
            <Checkbox
              checked={allFilteredSelected ? true : someFilteredSelected ? "indeterminate" : false}
              onCheckedChange={(checked) => selection.onToggleAll(filteredIds, checked === true)}
              aria-label="Select all filtered rows"
            />
            Select all ({filtered.length})
          </label>
        )}
        <AnimatePresence mode="popLayout">
          {paged.map((row, i) => {
            const id = getRowId?.(row) ?? String(i);
            const selected = selection?.selectedIds.has(id) ?? false;
            const expanded = expandedRowIds?.has(id) ?? expandedRowId === id;
            return (
              <motion.div
                key={id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, delay: Math.min(i * 0.02, 0.16), ease }}
                className={cn(
                  "overflow-hidden rounded-xl border border-border bg-card",
                  onRowClick && "active:bg-muted/50",
                  selected && "border-primary/40 bg-primary/5",
                  expanded && "border-primary/30 ring-1 ring-primary/15",
                  getRowClassName?.(row),
                )}
              >
                <div
                  className={cn("min-h-14 p-3.5", onRowClick && "cursor-pointer")}
                  onClick={() => onRowClick?.(row)}
                  role={onRowClick ? "button" : undefined}
                >
                  <div className="flex items-start gap-2">
                    {selection && (
                      <div onClick={(e) => e.stopPropagation()} className="pt-0.5">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={(checked) => selection.onToggle(id, checked === true)}
                          aria-label="Select row"
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div
                        className={cn(
                          "font-medium text-foreground",
                          compact ? "text-sm" : "text-base",
                        )}
                      >
                        {primary?.render(row)}
                      </div>
                      {secondary && (
                        <div className="mt-1 text-sm text-muted-foreground">
                          {secondary.render(row)}
                        </div>
                      )}
                      {tertiary && tertiary !== primary && tertiary !== secondary && (
                        <div className="mt-2">{tertiary.render(row)}</div>
                      )}
                      {mobileExtras.map((col) => (
                        <div
                          key={col.key}
                          className="mt-2 flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="shrink-0 text-muted-foreground">{col.header}</span>
                          <span className="min-w-0 text-right">{col.render(row)}</span>
                        </div>
                      ))}
                    </div>
                    {onRowClick && (
                      <ChevronRight
                        className={cn(
                          "mt-1 h-4 w-4 shrink-0 text-muted-foreground/70 transition-transform",
                          expanded && "rotate-90 text-primary",
                        )}
                      />
                    )}
                  </div>
                  {actions && (
                    <div
                      className="mt-3 flex flex-wrap justify-end gap-2 border-t border-border/60 pt-2 [&_button]:min-h-11"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {actions(row)}
                    </div>
                  )}
                </div>
                <AnimatePresence initial={false}>
                  {expanded && renderExpandedRow && isMobile ? (
                    <motion.div
                      key={`${id}-expanded`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: expandDuration ?? 0.24, ease }}
                      className="overflow-hidden"
                    >
                      {renderExpandedRow(row)}
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </AnimatePresence>
        {paged.length === 0 && (
          <div className="rounded-lg border border-dashed px-3 py-8 text-center text-xs text-muted-foreground">
            No results
          </div>
        )}
      </div>

      <div
        className={cn(
          "hidden overflow-hidden md:block",
          flush ? "rounded-none border-x-0 border-t border-b-0" : "rounded-lg border",
        )}
      >
        <div className="overflow-x-auto">
          <table className={cn("w-full", layout === "fixed" && "table-fixed", tableText)}>
            <thead className={cn("bg-muted/60 text-muted-foreground", headText)}>
              <tr>
                {selection && (
                  <th className={cn("w-9 align-middle", headPad)}>
                    <Checkbox
                      checked={
                        allFilteredSelected ? true : someFilteredSelected ? "indeterminate" : false
                      }
                      onCheckedChange={(checked) =>
                        selection.onToggleAll(filteredIds, checked === true)
                      }
                      aria-label="Select all filtered rows"
                    />
                  </th>
                )}
                {columns.map((col) => {
                  const columnSortKey = col.sortKey ?? col.key;
                  const activeKey = onSortChange ? (controlledSortKey ?? null) : sortKey;
                  const activeDir = onSortChange ? (controlledSortDir ?? "asc") : sortDir;
                  return (
                  <th
                    key={col.key}
                    className={cn(
                      headPad,
                      "align-middle whitespace-nowrap text-left font-medium",
                      col.sortable && "cursor-pointer select-none",
                      col.className,
                    )}
                    onClick={() => {
                      if (!col.sortable) return;
                      const nextDir =
                        activeKey === columnSortKey && activeDir === "asc" ? "desc" : "asc";
                      if (onSortChange) {
                        onSortChange(columnSortKey, nextDir);
                        setPage(0);
                        return;
                      }
                      if (sortKey === columnSortKey) setSortDir(nextDir);
                      else {
                        setSortKey(columnSortKey);
                        setSortDir("asc");
                      }
                      setPage(0);
                    }}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col.header}
                      {col.sortable && activeKey === columnSortKey ? (
                        activeDir === "asc" ? (
                          <ArrowUp className="h-3 w-3 text-primary" />
                        ) : (
                          <ArrowDown className="h-3 w-3 text-primary" />
                        )
                      ) : null}
                    </span>
                  </th>
                  );
                })}
                {actions && (
                  <th
                    className={cn(headPad, "align-middle whitespace-nowrap text-right font-medium")}
                  >
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {paged.map((row, i) => {
                const id = getRowId?.(row) ?? String(i);
                const selected = selection?.selectedIds.has(id) ?? false;
                const expanded = expandedRowIds?.has(id) ?? expandedRowId === id;
                const colSpan = columns.length + (selection ? 1 : 0) + (actions ? 1 : 0);
                return (
                  <Fragment key={id}>
                    <tr
                      className={cn(
                        "border-t transition-colors",
                        onRowClick && "cursor-pointer hover:bg-muted/40",
                        selected && "bg-primary/5",
                        expanded && "bg-primary/[0.04]",
                        getRowClassName?.(row),
                      )}
                      onClick={() => onRowClick?.(row)}
                    >
                      {selection && (
                        <td
                          className={cn(cellPad, "w-9 align-middle")}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Checkbox
                            checked={selected}
                            onCheckedChange={(checked) => selection.onToggle(id, checked === true)}
                            aria-label="Select row"
                          />
                        </td>
                      )}
                      {columns.map((col) => (
                        <td key={col.key} className={cn(cellPad, "align-middle", col.className)}>
                          {col.render(row)}
                        </td>
                      ))}
                      {actions && (
                        <td
                          className={cn(cellPad, "align-middle text-right")}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {actions(row)}
                        </td>
                      )}
                    </tr>
                    <AnimatePresence initial={false}>
                      {expanded && renderExpandedRow && !isMobile ? (
                        <tr key={`${id}-expanded`} className="border-t-0">
                          <td
                            colSpan={colSpan}
                            className="border-b border-border bg-white p-0 dark:bg-card"
                          >
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: expandDuration ?? 0.28, ease }}
                              className="overflow-hidden"
                            >
                              {renderExpandedRow(row)}
                            </motion.div>
                          </td>
                        </tr>
                      ) : null}
                    </AnimatePresence>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {paged.length === 0 && (
          <div className="border-t px-4 py-10 text-center text-sm text-muted-foreground">
            No results match your filters
          </div>
        )}
      </div>

      {showPager ? (
        <div
          className={cn(
            "mt-2 flex flex-wrap items-center justify-between gap-2 text-muted-foreground",
            compact ? "text-[11px]" : "text-xs",
          )}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 tabular-nums">
              {filtered.length === 0
                ? "No rows"
                : `Showing ${safePage * pageSize + 1}–${Math.min((safePage + 1) * pageSize, filtered.length)} of ${filtered.length}`}
            </span>
            {allowPageSizeSelect ? (
              <label className="inline-flex items-center gap-1.5">
                <span className="whitespace-nowrap">Rows</span>
                <select
                  value={pageSize}
                  onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                  className={cn(
                    "rounded-md border border-input bg-background text-foreground outline-none focus:ring-2 focus:ring-ring/40",
                    compact ? "h-7 px-1.5 text-[11px]" : "h-8 px-2 text-xs",
                  )}
                  aria-label="Rows per page"
                >
                  {resolvedOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-1">
            <Button
              size="sm"
              variant="outline"
              className={compact ? "h-7 px-2 text-xs" : undefined}
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Prev
            </Button>
            <span className="flex items-center px-2 tabular-nums">
              {safePage + 1} / {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              className={compact ? "h-7 px-2 text-xs" : undefined}
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
