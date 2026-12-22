import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ErpPaymentsBulkUpdateModal } from "@/components/erp/erp-payments-bulk-update-modal";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { ERP_PAYMENTS_COL, ErpPaymentsCompanyExpand } from "@/components/erp/erp-payments-company-expand";
import {
  ErpPayAmount,
  ErpPayChevron,
  ErpPayCollectedBar,
  ErpPayKind,
  ErpPayNextDue,
  erpPayStatusClass,
  erpPayVisibleCity,
} from "@/components/erp/erp-payments-visual";
import { erpPaymentsKeys, useErpCompanyPaymentsList } from "@/hooks/use-erp-payments";
import { downloadErpPaymentsCsv } from "@/lib/erp-payments-export";
import {
  erpPaymentsSearchSchema,
  parseErpPaymentStatusTab,
  type ErpPaymentStatusTabId,
} from "@/lib/erp-payments-search";
import { cn, formatInr } from "@/lib/utils";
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
  const rate = Math.max(0, Math.min(100, summary.collectionRatePercent));
  const cards = [
    {
      label: "Contract value",
      value: formatInr(summary.totalDealSize),
      sub: `${summary.companyCount} companies`,
      accent: "var(--primary-500)",
    },
    {
      label: "Collected",
      value: formatInr(summary.totalReceived),
      sub: `${summary.collectionRatePercent}% rate`,
      accent: "var(--success-500)",
      progress: rate,
    },
    {
      label: "Outstanding",
      value: formatInr(summary.totalPending),
      sub: "Yet to collect",
      accent: "var(--warning-500)",
    },
    {
      label: "Overdue",
      value: formatInr(summary.totalOverdueAmount),
      sub: `${summary.overdueCompanyCount} companies`,
      accent: "var(--error-500)",
    },
  ];

  return (
    <div className="erp-payments-kpis">
      {cards.map((card) => (
        <div key={card.label} className="erp-payments-kpi" style={{ ["--kpi-accent" as string]: card.accent }}>
          <div className="erp-payments-kpi-label">{card.label}</div>
          <div className="erp-payments-kpi-value">{card.value}</div>
          {card.progress != null ? (
            <div className="erp-payments-kpi-meta">
              <div className="erp-payments-kpi-sub">{card.sub}</div>
              <div className="erp-payments-kpi-bar" aria-hidden>
                <span style={{ width: `${card.progress}%` }} />
              </div>
            </div>
          ) : (
            <div className="erp-payments-kpi-sub">{card.sub}</div>
          )}
        </div>
      ))}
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
  const [filtersOpen, setFiltersOpen] = useState(false);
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
    <div className="erp-payments">
      <div className="erp-payments-head">
        <div>
          <h1 className="erp-payments-title">Payments</h1>
          <p className="erp-payments-sub">
            {summary ? `${summary.companyCount} companies` : "Companies"} • Project ledgers isolated
          </p>
        </div>
        <div className="erp-payments-actions">
          <button type="button" className="erp-payments-btn" onClick={() => setBulkOpen(true)}>
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Bulk update
          </button>
          <button
            type="button"
            className="erp-payments-btn"
            onClick={handleExport}
            disabled={filteredRows.length === 0}
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
          <button
            type="button"
            className="erp-payments-btn"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "erp-payments-spin")} />
            Refresh
          </button>
        </div>
      </div>

      {summary ? <PaymentsKpis summary={summary} /> : null}

      <div className="erp-payments-toolbar">
        <div className="erp-payments-pills" role="tablist" aria-label="Payment status">
          {STATUS_TABS.map((tab) => {
            const active = statusTab === tab.id;
            const count = statusCounts?.[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => patchSearch({ status: tab.id === "all" ? undefined : tab.id })}
                className={cn("erp-payments-pill", active && "is-active")}
              >
                {tab.id === "overdue" ? <span className="erp-payments-dot" aria-hidden /> : null}
                <span>{tab.label}</span>
                <span className="tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="erp-payments-searchrow">
          <label className="erp-payments-search">
            <Search />
            <input
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search company, city, or project..."
              aria-label="Search payments"
            />
          </label>
          <button
            type="button"
            className="erp-payments-btn"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters
          </button>
          <span className="erp-payments-count">{filteredRows.length} shown</span>
        </div>

        {filtersOpen ? (
          <div className="erp-payments-filterpanel">
            <label>
              <span className="erp-payments-kpi-label">Sort</span>
              <select
                value={`${search.sortBy ?? "pendingAmount"}:${search.sortDir ?? "desc"}`}
                onChange={(event) => {
                  const [sortBy, sortDir] = event.target.value.split(":") as [
                    NonNullable<typeof search.sortBy>,
                    "asc" | "desc",
                  ];
                  patchSearch({
                    sortBy: sortBy === "pendingAmount" ? undefined : sortBy,
                    sortDir: sortDir === "desc" ? undefined : sortDir,
                  });
                }}
              >
                <option value="pendingAmount:desc">Pending ↓</option>
                <option value="pendingAmount:asc">Pending ↑</option>
                <option value="overdueAmount:desc">Overdue ↓</option>
                <option value="nextDueDate:asc">Next due ↑</option>
                <option value="nextDueDate:desc">Next due ↓</option>
                <option value="collectionPercent:desc">Collected ↓</option>
                <option value="companyName:asc">Company A–Z</option>
              </select>
            </label>
            <button
              type="button"
              className="erp-payments-btn"
              onClick={() => patchSearch({ sortBy: undefined, sortDir: undefined })}
            >
              Clear
            </button>
          </div>
        ) : null}
      </div>

      {isLoading ? (
        <p className="erp-payments-sub">Loading ERP payments…</p>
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
        <div className="erp-payments-table">
          <DataTable
            data={filteredRows}
            getRowId={(row) => row.companyId}
            hideSearch
            pageSize={20}
            flush
            layout="fixed"
            expandDuration={0.22}
            expandedRowIds={expandedRowIds}
            getRowClassName={(row) =>
              cn("erp-pay-company-row", expandedRowIds.has(row.companyId) && "is-open")
            }
            onRowClick={(row) => toggleExpand(row.companyId)}
            renderExpandedRow={(row) => <ErpPaymentsCompanyExpand row={row} />}
            columns={[
              {
                key: "expand",
                header: "",
                className: ERP_PAYMENTS_COL.expand,
                render: (row) => <ErpPayChevron open={expandedRowIds.has(row.companyId)} />,
              },
              {
                key: "company",
                header: "Company / Project",
                className: ERP_PAYMENTS_COL.company,
                render: (row) => (
                  <div className="erp-pay-company-id">
                    <ErpPayKind kind="company" />
                    <div className="min-w-0">
                      <Link
                        to="/companies/$companyId"
                        params={{ companyId: row.companyId }}
                        search={{ tab: "Payments" }}
                        className="erp-pay-name"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {row.companyName}
                      </Link>
                      <div className="erp-pay-meta">
                        {[erpPayVisibleCity(row.city), `${row.projectCount} ${row.projectCount === 1 ? "project" : "projects"}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                key: "deal",
                header: "Deal",
                className: cn(ERP_PAYMENTS_COL.deal, "erp-pay-num whitespace-nowrap"),
                render: (row) => <ErpPayAmount value={row.dealSize} />,
              },
              {
                key: "received",
                header: "Received",
                className: cn(ERP_PAYMENTS_COL.received, "erp-pay-num whitespace-nowrap"),
                render: (row) => <ErpPayAmount value={row.paymentReceived} mutedZero />,
              },
              {
                key: "pending",
                header: "Pending",
                className: cn(ERP_PAYMENTS_COL.pending, "erp-pay-num whitespace-nowrap"),
                render: (row) => <ErpPayAmount value={row.pendingAmount} />,
              },
              {
                key: "progress",
                header: "Collected",
                className: ERP_PAYMENTS_COL.collected,
                render: (row) => <ErpPayCollectedBar percent={row.collectionPercent} />,
              },
              {
                key: "status",
                header: "Status",
                className: ERP_PAYMENTS_COL.status,
                render: (row) => <span className={erpPayStatusClass(row.paymentStatus)}>{row.paymentStatus}</span>,
              },
              {
                key: "due",
                header: "Next due",
                className: ERP_PAYMENTS_COL.due,
                render: (row) => (
                  <ErpPayNextDue
                    overdueAmount={row.overdueAmount}
                    nextDueDate={row.nextDueDate}
                    nextDueAmount={row.nextDueAmount}
                  />
                ),
              },
            ]}
          />
        </div>
      )}

      <ErpPaymentsBulkUpdateModal
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: erpPaymentsKeys.list() });
        }}
      />
    </div>
  );
}
