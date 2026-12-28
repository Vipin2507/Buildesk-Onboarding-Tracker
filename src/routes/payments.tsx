import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { DatePickerField } from "@/components/date-picker-field";
import { ErpPaymentsBulkUpdateModal } from "@/components/erp/erp-payments-bulk-update-modal";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { ERP_PAYMENTS_COL, ErpPaymentsCompanyExpand } from "@/components/erp/erp-payments-company-expand";
import {
  ErpPayAmount,
  ErpPayChevron,
  ErpPayModules,
  ErpPayNextDue,
  erpPayStatusClass,
  erpPayVisibleCity,
} from "@/components/erp/erp-payments-visual";
import { erpPaymentsKeys, useErpCompanyPaymentsList } from "@/hooks/use-erp-payments";
import { downloadErpPaymentsExcel } from "@/lib/erp-payments-export";
import {
  erpPaymentsSearchSchema,
  parseErpPaymentStatusTab,
  type ErpPaymentSortField,
  type ErpPaymentStatusTabId,
  type ErpPaymentsSearch,
} from "@/lib/erp-payments-search";
import { cn, formatInr } from "@/lib/utils";
import { useUserStore } from "@/stores";
import { COMPANY_COMMERCIAL_STATUSES } from "@/types/company";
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

const WINDOW_PRESETS = [
  { id: "month", label: "This month" },
  { id: "30", label: "Next 30 days" },
  { id: "90", label: "Next 90 days" },
  { id: "quarter", label: "This quarter" },
] as const;

type PaymentWindowChoice = (typeof WINDOW_PRESETS)[number]["id"] | "any" | "custom";

function localYmd(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function paymentWindowPreset(preset: (typeof WINDOW_PRESETS)[number]["id"]) {
  const today = new Date();
  const from = new Date(today);
  const to = new Date(today);
  if (preset === "month") {
    from.setDate(1);
    to.setMonth(to.getMonth() + 1, 0);
  } else if (preset === "30") {
    to.setDate(to.getDate() + 30);
  } else if (preset === "90") {
    to.setDate(to.getDate() + 90);
  } else {
    const quarterStart = Math.floor(today.getMonth() / 3) * 3;
    from.setMonth(quarterStart, 1);
    to.setMonth(quarterStart + 3, 0);
  }
  return { from: localYmd(from), to: localYmd(to) };
}

function paymentWindowChoice(from?: string, to?: string): PaymentWindowChoice {
  if (!from && !to) return "any";
  for (const preset of WINDOW_PRESETS) {
    const range = paymentWindowPreset(preset.id);
    if (range.from === from && range.to === to) return preset.id;
  }
  return "custom";
}

function ymd(value?: string) {
  return value?.slice(0, 10) ?? "";
}

function dateInRange(value: string | undefined, from?: string, to?: string) {
  const date = ymd(value);
  if (!date) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

function rowMatchesDateFilter(row: ErpCompanyPaymentListItem, search: ErpPaymentsSearch) {
  if (!search.dateFrom && !search.dateTo) return true;
  const target = search.dateTarget ?? "all";
  if (target === "start") return dateInRange(row.startDate, search.dateFrom, search.dateTo);
  if (target === "renewal") return dateInRange(row.endDate, search.dateFrom, search.dateTo);
  if (target === "next_due") return dateInRange(row.nextDueDate, search.dateFrom, search.dateTo);
  return (
    dateInRange(row.nextDueDate, search.dateFrom, search.dateTo) ||
    dateInRange(row.startDate, search.dateFrom, search.dateTo) ||
    dateInRange(row.endDate, search.dateFrom, search.dateTo)
  );
}

function matchesPerson(id: string | undefined, filter?: string) {
  if (!filter) return true;
  if (filter === "unassigned") return !id;
  return id === filter;
}

function matchesCollection(percent: number, band?: ErpPaymentsSearch["collection"]) {
  if (!band) return true;
  if (band === "under_50") return percent < 50;
  if (band === "50_to_90") return percent >= 50 && percent < 90;
  return percent >= 90;
}

function uniqueOptions(values: Array<string | undefined>) {
  return [...new Set(values.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))].sort(
    (a, b) => a.localeCompare(b),
  );
}

function personOptions(
  rows: ErpCompanyPaymentListItem[],
  users: { id: string; name: string }[],
  pick: (row: ErpCompanyPaymentListItem) => string | undefined,
) {
  const ids = uniqueOptions(rows.map(pick));
  return [
    { value: "", label: "All" },
    { value: "unassigned", label: "Unassigned" },
    ...ids.map((id) => ({
      value: id,
      label: users.find((user) => user.id === id)?.name ?? "Unknown",
    })),
  ];
}

function compareRows(a: ErpCompanyPaymentListItem, b: ErpCompanyPaymentListItem, sortBy: ErpPaymentSortField) {
  if (sortBy === "companyName") return a.companyName.localeCompare(b.companyName);
  if (sortBy === "dealSize") return a.dealSize - b.dealSize;
  if (sortBy === "paymentReceived") return a.paymentReceived - b.paymentReceived;
  if (sortBy === "paymentStatus") return a.paymentStatus.localeCompare(b.paymentStatus);
  if (sortBy === "nextDueDate") return (a.nextDueDate ?? "9999-12-31").localeCompare(b.nextDueDate ?? "9999-12-31");
  if (sortBy === "overdueAmount") return a.overdueAmount - b.overdueAmount;
  if (sortBy === "collectionPercent") return a.collectionPercent - b.collectionPercent;
  return a.pendingAmount - b.pendingAmount;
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
  const users = useUserStore((s) => s.users);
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
      if (search.city && row.city !== search.city) return false;
      if (!matchesPerson(row.csmId, search.csm)) return false;
      if (!matchesPerson(row.salesAgentId, search.salesAgent)) return false;
      if (!matchesPerson(row.onboardingManagerId, search.onboardingManager)) return false;
      if (!matchesPerson(row.supportManager1Id, search.supportManager1)) return false;
      if (!matchesPerson(row.supportManager2Id, search.supportManager2)) return false;
      if (search.commercialStatus && row.commercialStatus !== search.commercialStatus) return false;
      if (!matchesCollection(row.collectionPercent, search.collection)) return false;
      if (!rowMatchesDateFilter(row, search)) return false;
      if (!q) return true;
      return (
        row.companyName.toLowerCase().includes(q) ||
        row.city.toLowerCase().includes(q) ||
        (row.commercialStatus?.toLowerCase().includes(q) ?? false) ||
        row.projects.some((project) => project.projectName.toLowerCase().includes(q)) ||
        (row.modules ?? []).some((module) => module.toLowerCase().includes(q))
      );
    });

    const sortBy = search.sortBy ?? "pendingAmount";
    const sortDir = search.sortDir ?? (sortBy === "nextDueDate" || sortBy === "companyName" ? "asc" : "desc");
    const dir = sortDir === "asc" ? 1 : -1;
    next = [...next].sort((a, b) => compareRows(a, b, sortBy) * dir);
    return next;
  }, [
    data?.rows,
    search.city,
    search.collection,
    search.commercialStatus,
    search.csm,
    search.dateFrom,
    search.dateTarget,
    search.dateTo,
    search.onboardingManager,
    search.salesAgent,
    search.search,
    search.sortBy,
    search.sortDir,
    search.supportManager1,
    search.supportManager2,
    statusTab,
  ]);

  const summary = data?.summary;
  const statusCounts = summary?.statusCounts;
  const rows = data?.rows ?? [];
  const cityOptions = uniqueOptions(rows.map((row) => row.city));
  const dateChoice = paymentWindowChoice(search.dateFrom, search.dateTo);
  const activeFilterCount = [
    search.city,
    search.csm,
    search.salesAgent,
    search.onboardingManager,
    search.supportManager1,
    search.supportManager2,
    search.commercialStatus,
    search.collection,
    search.dateFrom,
    search.dateTo,
    search.dateTarget && search.dateTarget !== "all" ? search.dateTarget : undefined,
  ].filter(Boolean).length;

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
    const exported = downloadErpPaymentsExcel(filteredRows);
    toast.success(`Exported ${exported} ${exported === 1 ? "row" : "rows"} to Excel`);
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
            Export Excel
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
            {activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </button>
          <span className="erp-payments-count">
            {filteredRows.length} shown
            {activeFilterCount > 0 ? ` · ${activeFilterCount} filters` : ""}
          </span>
        </div>

        {filtersOpen ? (
        <div className="erp-payments-filterpanel">
          <label>
            <span className="erp-payments-kpi-label">City</span>
            <select
              value={search.city ?? ""}
              onChange={(event) => patchSearch({ city: event.target.value || undefined })}
            >
              <option value="">All cities</option>
              {cityOptions.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">CSM</span>
            <select
              value={search.csm ?? ""}
              onChange={(event) => patchSearch({ csm: event.target.value || undefined })}
            >
              {personOptions(rows, users, (row) => row.csmId).map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Sales</span>
            <select
              value={search.salesAgent ?? ""}
              onChange={(event) => patchSearch({ salesAgent: event.target.value || undefined })}
            >
              {personOptions(rows, users, (row) => row.salesAgentId).map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Onboarding</span>
            <select
              value={search.onboardingManager ?? ""}
              onChange={(event) => patchSearch({ onboardingManager: event.target.value || undefined })}
            >
              {personOptions(rows, users, (row) => row.onboardingManagerId).map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Support 1</span>
            <select
              value={search.supportManager1 ?? ""}
              onChange={(event) => patchSearch({ supportManager1: event.target.value || undefined })}
            >
              {personOptions(rows, users, (row) => row.supportManager1Id).map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Support 2</span>
            <select
              value={search.supportManager2 ?? ""}
              onChange={(event) => patchSearch({ supportManager2: event.target.value || undefined })}
            >
              {personOptions(rows, users, (row) => row.supportManager2Id).map((option) => (
                <option key={option.value || "all"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Subscription</span>
            <select
              value={search.commercialStatus ?? ""}
              onChange={(event) => patchSearch({ commercialStatus: event.target.value || undefined })}
            >
              <option value="">All statuses</option>
              {COMPANY_COMMERCIAL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Collected</span>
            <select
              value={search.collection ?? ""}
              onChange={(event) =>
                patchSearch({
                  collection:
                    event.target.value === "under_50" ||
                    event.target.value === "50_to_90" ||
                    event.target.value === "over_90"
                      ? event.target.value
                      : undefined,
                })
              }
            >
              <option value="">Any %</option>
              <option value="under_50">Under 50%</option>
              <option value="50_to_90">50–90%</option>
              <option value="over_90">90%+</option>
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Date applies to</span>
            <select
              value={search.dateTarget ?? "all"}
              onChange={(event) =>
                patchSearch({
                  dateTarget:
                    event.target.value === "next_due" ||
                    event.target.value === "start" ||
                    event.target.value === "renewal"
                      ? event.target.value
                      : undefined,
                })
              }
            >
              <option value="all">All dates</option>
              <option value="next_due">Next due</option>
              <option value="start">Start date</option>
              <option value="renewal">Renewal date</option>
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">Range</span>
            <select
              value={dateChoice}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "custom") return;
                if (value === "any") {
                  patchSearch({ dateFrom: undefined, dateTo: undefined });
                  return;
                }
                const range = paymentWindowPreset(value as (typeof WINDOW_PRESETS)[number]["id"]);
                patchSearch({ dateFrom: range.from, dateTo: range.to });
              }}
            >
              <option value="any">Any date</option>
              {WINDOW_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
              <option value="custom">Custom range</option>
            </select>
          </label>
          <label>
            <span className="erp-payments-kpi-label">From</span>
            <DatePickerField
              compact
              displayFormat="dd/MM/yyyy"
              value={search.dateFrom ?? ""}
              onChange={(value) => patchSearch({ dateFrom: value || undefined })}
            />
          </label>
          <label>
            <span className="erp-payments-kpi-label">To</span>
            <DatePickerField
              compact
              displayFormat="dd/MM/yyyy"
              value={search.dateTo ?? ""}
              onChange={(value) => patchSearch({ dateTo: value || undefined })}
            />
          </label>
          <button
            type="button"
            className="erp-payments-btn"
            disabled={activeFilterCount === 0}
            onClick={() =>
              patchSearch({
                city: undefined,
                csm: undefined,
                salesAgent: undefined,
                onboardingManager: undefined,
                supportManager1: undefined,
                supportManager2: undefined,
                commercialStatus: undefined,
                collection: undefined,
                dateTarget: undefined,
                dateFrom: undefined,
                dateTo: undefined,
              })
            }
          >
            Clear filters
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
            sortKey={search.sortBy ?? "pendingAmount"}
            sortDir={search.sortDir ?? ((search.sortBy ?? "pendingAmount") === "nextDueDate" || search.sortBy === "companyName" ? "asc" : "desc")}
            onSortChange={(key, dir) =>
              patchSearch({
                sortBy: key as ErpPaymentSortField,
                sortDir: dir,
              })
            }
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
                sortable: true,
                sortKey: "companyName",
                render: (row) => (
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
                ),
              },
              {
                key: "modules",
                header: "Modules",
                className: ERP_PAYMENTS_COL.modules,
                render: (row) => <ErpPayModules modules={row.modules} />,
              },
              {
                key: "deal",
                header: "Deal",
                className: cn(ERP_PAYMENTS_COL.deal, "erp-pay-num whitespace-nowrap"),
                sortable: true,
                sortKey: "dealSize",
                render: (row) => <ErpPayAmount value={row.dealSize} />,
              },
              {
                key: "received",
                header: "Received",
                className: cn(ERP_PAYMENTS_COL.received, "erp-pay-num whitespace-nowrap"),
                sortable: true,
                sortKey: "paymentReceived",
                render: (row) => <ErpPayAmount value={row.paymentReceived} mutedZero />,
              },
              {
                key: "pending",
                header: "Pending",
                className: cn(ERP_PAYMENTS_COL.pending, "erp-pay-num whitespace-nowrap"),
                sortable: true,
                sortKey: "pendingAmount",
                render: (row) => <ErpPayAmount value={row.pendingAmount} />,
              },
              {
                key: "status",
                header: "Status",
                className: ERP_PAYMENTS_COL.status,
                sortable: true,
                sortKey: "paymentStatus",
                render: (row) => <span className={erpPayStatusClass(row.paymentStatus)}>{row.paymentStatus}</span>,
              },
              {
                key: "due",
                header: "Next due",
                className: ERP_PAYMENTS_COL.due,
                sortable: true,
                sortKey: "nextDueDate",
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
