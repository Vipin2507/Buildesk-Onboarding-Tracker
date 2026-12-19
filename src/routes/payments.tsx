import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Clock3, Download, FileSpreadsheet, FileText, RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ErpPaymentsBulkUpdateModal } from "@/components/erp/erp-payments-bulk-update-modal";
import { DataTable } from "@/components/data-table";
import {
  DesignTicketFilterField,
  DesignTicketSelect,
} from "@/components/design-ticket/design-ticket-fields";
import { DesignTicketFilterBar } from "@/components/design-ticket/design-ticket-shared";
import { EmptyState } from "@/components/empty-state";
import { ERP_PAYMENTS_COL, ErpPaymentsCompanyExpand } from "@/components/erp/erp-payments-company-expand";
import { PageWrap } from "@/components/page-header";
import { ProgressBar } from "@/components/progress-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { erpPaymentsKeys, useErpCompanyPaymentsList } from "@/hooks/use-erp-payments";
import { downloadErpPaymentsCsv } from "@/lib/erp-payments-export";
import {
  erpPaymentsSearchSchema,
  parseErpPaymentStatusTab,
  type ErpPaymentStatusTabId,
} from "@/lib/erp-payments-search";
import { cn, formatDate, formatInr } from "@/lib/utils";
import type { CompanyPaymentStatus } from "@/types";
import type { ErpCompanyPaymentListItem, ErpCompanyPaymentsSummary } from "@/types/company-payment";

export const Route = createFileRoute("/payments")({
  validateSearch: (search) => erpPaymentsSearchSchema.parse(search),
  component: ErpPaymentsPage,
});

const STATUS_TABS: { id: ErpPaymentStatusTabId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "overdue", label: "Overdue" },
  { id: "due_this_week", label: "This week" },
  { id: "due_this_month", label: "This month" },
  { id: "upcoming", label: "Later" },
  { id: "fully_paid", label: "Fully paid" },
  { id: "pending", label: "Pending" },
  { id: "partially_paid", label: "Partially paid" },
  { id: "na", label: "NA" },
];

function paymentStatusBadge(status: CompanyPaymentStatus) {
  const map: Record<CompanyPaymentStatus, string> = {
    "Fully paid": "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
    "Partially paid": "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
    "Part payment subscription": "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
    Pending: "border-destructive/30 bg-destructive/10 text-destructive",
    NA: "border-border bg-muted/50 text-muted-foreground",
  };
  return map[status] ?? map.NA;
}

function rowMatchesTab(row: ErpCompanyPaymentListItem, tab: ErpPaymentStatusTabId) {
  if (tab === "all") return true;
  if (tab === "overdue") return row.dueBucket === "overdue" || row.projects.some((project) => project.dueBucket === "overdue");
  if (tab === "due_this_week") return row.dueBucket === "due_this_week";
  if (tab === "due_this_month") return row.dueBucket === "due_this_month";
  if (tab === "upcoming") return row.dueBucket === "upcoming";
  if (tab === "fully_paid") return row.paymentStatus === "Fully paid";
  if (tab === "pending") return row.paymentStatus === "Pending";
  if (tab === "partially_paid") {
    return row.paymentStatus === "Partially paid" || row.paymentStatus === "Part payment subscription";
  }
  if (tab === "na") return row.paymentStatus === "NA";
  return true;
}

function PaymentsKpis({ summary }: { summary: ErpCompanyPaymentsSummary }) {
  const cards = [
    {
      label: "Contract value",
      value: formatInr(summary.totalDealSize),
      sub: `${summary.companyCount} companies`,
      icon: FileText,
      wrap: "bg-primary/10 text-primary",
      tone: "text-foreground",
    },
    {
      label: "Collected",
      value: formatInr(summary.totalReceived),
      sub: `${summary.collectionRatePercent}% rate`,
      icon: CheckCircle2,
      wrap: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      tone: "text-emerald-700 dark:text-emerald-400",
    },
    {
      label: "Outstanding",
      value: formatInr(summary.totalPending),
      sub: "Yet to collect",
      icon: Clock3,
      wrap: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      tone: "text-amber-700 dark:text-amber-400",
    },
    {
      label: "Overdue",
      value: formatInr(summary.totalOverdueAmount),
      sub: `${summary.overdueCompanyCount} companies`,
      icon: AlertTriangle,
      wrap: "bg-destructive/10 text-destructive",
      tone: "text-destructive",
    },
  ];

  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.label} className="flex items-center gap-2.5 rounded-lg border border-border/80 bg-card px-3 py-2 shadow-sm">
            <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", card.wrap)}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{card.label}</div>
              <div className={cn("truncate text-sm font-semibold tabular-nums", card.tone)}>{card.value}</div>
              <div className="truncate text-[10px] text-muted-foreground">{card.sub}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ErpPaymentsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const statusTab = parseErpPaymentStatusTab(search.status);
  const { data, isLoading, isError, refetch, isFetching } = useErpCompanyPaymentsList();
  const [searchDraft, setSearchDraft] = useState(search.search ?? "");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setSearchDraft(search.search ?? "");
  }, [search.search]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const trimmed = searchDraft.trim();
      if ((search.search ?? "") === trimmed) return;
      void navigate({
        search: (prev: typeof search) => ({ ...prev, search: trimmed || undefined }),
        replace: true,
      });
    }, 300);
    return () => window.clearTimeout(handle);
  }, [searchDraft, search.search, navigate]);

  function patchSearch(patch: Partial<typeof search>) {
    void navigate({
      search: (prev: typeof search) => ({ ...prev, ...patch }),
      replace: true,
    });
  }

  const filteredRows = useMemo(() => {
    const rows = data?.rows ?? [];
    const q = (search.search ?? "").trim().toLowerCase();
    let next = rows.filter((row) => {
      if (!rowMatchesTab(row, statusTab)) return false;
      if (!q) return true;
      return (
        row.companyName.toLowerCase().includes(q) ||
        row.city.toLowerCase().includes(q) ||
        (row.commercialStatus?.toLowerCase().includes(q) ?? false) ||
        row.projects.some((project) => project.projectName.toLowerCase().includes(q))
      );
    });

    const sortBy = search.sortBy ?? "pendingAmount";
    const sortDir = search.sortDir ?? (sortBy === "nextDueDate" ? "asc" : "desc");
    const dir = sortDir === "asc" ? 1 : -1;
    next = [...next].sort((a, b) => {
      let cmp = 0;
      if (sortBy === "companyName") cmp = a.companyName.localeCompare(b.companyName);
      else if (sortBy === "nextDueDate") cmp = (a.nextDueDate ?? "9999-12-31").localeCompare(b.nextDueDate ?? "9999-12-31");
      else if (sortBy === "overdueAmount") cmp = a.overdueAmount - b.overdueAmount;
      else if (sortBy === "collectionPercent") cmp = a.collectionPercent - b.collectionPercent;
      else cmp = a.pendingAmount - b.pendingAmount;
      return cmp * dir;
    });
    return next;
  }, [data?.rows, search.search, search.sortBy, search.sortDir, statusTab]);

  const summary = data?.summary;
  const statusCounts = summary?.statusCounts;

  function toggleExpand(id: string) {
    setExpandedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleExport() {
    if (filteredRows.length === 0) {
      toast.error("Nothing to export");
      return;
    }
    downloadErpPaymentsCsv(filteredRows);
    toast.success(`Exported ${filteredRows.length} companies`);
  }

  return (
    <PageWrap compact flushTop>
      <div className="space-y-3 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Payments</h1>
            <p className="text-[11px] text-muted-foreground">
              Company collections, with each project ledger kept separate
              {summary ? ` · ${filteredRows.length} shown` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" className="h-8 gap-1 px-3 text-xs" onClick={() => setBulkOpen(true)}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Bulk update
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 px-3 text-xs"
              onClick={handleExport}
              disabled={filteredRows.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
              Refresh
            </Button>
          </div>
        </div>

        {summary ? <PaymentsKpis summary={summary} /> : null}

        <div className="flex flex-wrap gap-1">
          {STATUS_TABS.map((tab) => {
            const active = statusTab === tab.id;
            const count = statusCounts?.[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => patchSearch({ status: tab.id === "all" ? undefined : tab.id })}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[10px] font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                <span className={cn("tabular-nums", active ? "text-primary-foreground/90" : "text-muted-foreground")}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Search company, city, or project…"
            aria-label="Search payments"
            className="h-9 pl-8 text-xs"
          />
        </div>

        <DesignTicketFilterBar
          variant="inline"
          onClear={() => patchSearch({ sortBy: undefined, sortDir: undefined })}
        >
          <DesignTicketFilterField label="Sort" className="min-w-[10rem]">
            <DesignTicketSelect
              compact
              value={`${search.sortBy ?? "pendingAmount"}:${search.sortDir ?? "desc"}`}
              onChange={(value) => {
                const [sortBy, sortDir] = value.split(":") as [NonNullable<typeof search.sortBy>, "asc" | "desc"];
                patchSearch({
                  sortBy: sortBy === "pendingAmount" ? undefined : sortBy,
                  sortDir: sortDir === "desc" ? undefined : sortDir,
                });
              }}
              options={[
                { value: "pendingAmount:desc", label: "Pending ↓" },
                { value: "pendingAmount:asc", label: "Pending ↑" },
                { value: "overdueAmount:desc", label: "Overdue ↓" },
                { value: "nextDueDate:asc", label: "Next due ↑" },
                { value: "nextDueDate:desc", label: "Next due ↓" },
                { value: "collectionPercent:desc", label: "Collected ↓" },
                { value: "companyName:asc", label: "Company A–Z" },
              ]}
            />
          </DesignTicketFilterField>
        </DesignTicketFilterBar>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading ERP payments…</p>
        ) : isError ? (
          <EmptyState
            title="Could not load payments"
            description="Try refreshing. This hub uses ERP company and project ledgers only."
            actionLabel="Retry"
            onAction={() => void refetch()}
          />
        ) : filteredRows.length === 0 ? (
          <EmptyState
            title="No companies match"
            description="Adjust filters or add a project and its payments."
          />
        ) : (
          <DataTable
            data={filteredRows}
            getRowId={(row) => row.companyId}
            hideSearch
            pageSize={20}
            flush
            layout="fixed"
            expandedRowIds={expandedRowIds}
            onRowClick={(row) => toggleExpand(row.companyId)}
            renderExpandedRow={(row) => <ErpPaymentsCompanyExpand row={row} />}
            columns={[
              {
                key: "expand",
                header: "",
                className: ERP_PAYMENTS_COL.expand,
                render: (row) => {
                  const open = expandedRowIds.has(row.companyId);
                  return (
                    <span className="inline-flex w-6 justify-center text-muted-foreground">
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </span>
                  );
                },
              },
              {
                key: "company",
                header: "Company",
                className: ERP_PAYMENTS_COL.company,
                render: (row) => (
                  <div className="min-w-0">
                    <Link
                      to="/companies/$companyId"
                      params={{ companyId: row.companyId }}
                      search={{ tab: "Payments" }}
                      className="font-medium text-primary hover:underline"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {row.companyName}
                    </Link>
                    <div className="text-[11px] text-muted-foreground">
                      {[row.city.trim(), `${row.projectCount} ${row.projectCount === 1 ? "project" : "projects"}`].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                ),
              },
              {
                key: "deal",
                header: "Deal",
                className: cn(ERP_PAYMENTS_COL.deal, "whitespace-nowrap"),
                render: (row) => <span className="tabular-nums">{formatInr(row.dealSize)}</span>,
              },
              {
                key: "received",
                header: "Received",
                className: cn(ERP_PAYMENTS_COL.received, "whitespace-nowrap"),
                render: (row) => <span className="tabular-nums">{formatInr(row.paymentReceived)}</span>,
              },
              {
                key: "pending",
                header: "Pending",
                className: cn(ERP_PAYMENTS_COL.pending, "whitespace-nowrap"),
                render: (row) => <span className="font-medium tabular-nums">{formatInr(row.pendingAmount)}</span>,
              },
              {
                key: "progress",
                header: "Collected",
                className: ERP_PAYMENTS_COL.collected,
                render: (row) => (
                  <div className="min-w-[7rem]">
                    <ProgressBar value={row.collectionPercent} />
                    <div className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">{row.collectionPercent}%</div>
                  </div>
                ),
              },
              {
                key: "status",
                header: "Status",
                className: ERP_PAYMENTS_COL.status,
                render: (row) => (
                  <Badge variant="outline" className={cn("rounded-md px-1.5 py-0 text-[10px] font-medium", paymentStatusBadge(row.paymentStatus))}>
                    {row.paymentStatus}
                  </Badge>
                ),
              },
              {
                key: "due",
                header: "Next due",
                className: ERP_PAYMENTS_COL.due,
                render: (row) => {
                  if (row.overdueAmount > 0) {
                    return (
                      <div>
                        <Badge variant="outline" className="rounded-md border-destructive/30 bg-destructive/10 px-1.5 py-0 text-[10px] text-destructive">
                          Overdue {formatInr(row.overdueAmount)}
                        </Badge>
                        {row.nextDueDate ? (
                          <div className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">
                            Next {formatDate(row.nextDueDate)}
                          </div>
                        ) : null}
                      </div>
                    );
                  }
                  if (!row.nextDueDate) return <span className="text-xs text-muted-foreground">—</span>;
                  return (
                    <div className="text-xs">
                      <div className="tabular-nums">{formatDate(row.nextDueDate)}</div>
                      {row.nextDueAmount != null ? (
                        <div className="text-[10px] tabular-nums text-muted-foreground">{formatInr(row.nextDueAmount)}</div>
                      ) : null}
                    </div>
                  );
                },
              },
            ]}
          />
        )}
      </div>

      <ErpPaymentsBulkUpdateModal
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: erpPaymentsKeys.list() });
        }}
      />
    </PageWrap>
  );
}
