import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  CalendarRange,
  Download,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Megaphone,
  MessageCircle,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { CrmAccountAnalysis } from "@/components/crm/crm-account-analysis";
import { CrmAccountApiKeyBulkUploadModal } from "@/components/crm/crm-account-api-key-bulk-upload-modal";
import { CrmAccountBulkUploadModal } from "@/components/crm/crm-account-bulk-upload-modal";
import { CrmAccountClientTransferModal } from "@/components/crm/crm-account-client-transfer-modal";
import { CrmAccountDateBulkUploadModal } from "@/components/crm/crm-account-date-bulk-upload-modal";
import { CrmAccountExportModal } from "@/components/crm/crm-account-export-modal";
import { CrmAccountGoLiveActions } from "@/components/crm/crm-account-go-live-actions";
import { CrmAccountRenewDialog } from "@/components/crm/crm-account-renew-dialog";
import { CrmAccountStageSelect } from "@/components/crm/crm-account-stage-select";
import { CrmAccountStatusSelect } from "@/components/crm/crm-account-status-select";
import { CrmAccountWhatsappSyncModal } from "@/components/crm/crm-account-whatsapp-sync-modal";
import { CrmAccountModulesCell } from "@/components/crm/crm-account-modules-cell";
import {
  CrmAccountFormFields,
  crmAccountSchema,
  crmAccountToFormValues,
  emptyCrmAccountForm,
  normalizeCrmAccountForm,
  type CrmAccountFormValues,
} from "@/components/crm/crm-account-form";
import {
  DesignTicketDateField,
  DesignTicketFilterField,
  DesignTicketMultiSelect,
  DesignTicketSelect,
} from "@/components/design-ticket/design-ticket-fields";
import { DesignTicketFilterBar } from "@/components/design-ticket/design-ticket-shared";
import { DataTable } from "@/components/data-table";
import { EmptyState } from "@/components/empty-state";
import { ConfirmDeleteDialog, EntityFormModal } from "@/components/entity-form-modal";
import { inDateRange } from "@/components/list-toolbar";
import { PageWrap } from "@/components/page-header";
import { PhoneToolbar, phoneStatChip, phoneStatTrack } from "@/components/phone-toolbar";
import { ProgressBar } from "@/components/progress-bar";
import { Pill } from "@/components/status-pill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isCrmGoLiveStage } from "@/lib/crm-implementation-stages";
import {
  CRM_ACCOUNT_STATUSES,
  crmAccountStatusLabel,
  isCrmAccountLiveForList,
} from "@/lib/crm-account-status";
import { crmAccountHasRenewalCycle, crmRenewalWindowLabel, isCrmAccountInRenewalWindow } from "@/lib/crm-account-renewal";
import { isAdminRoleKey } from "@/lib/permissions";
import {
  listActiveCrmImplementationStages,
  resolveCrmStageLabel,
} from "@/stores/useCrmMasterStore";
import { cn, formatDateDmy } from "@/lib/utils";
import {
  CRM_LAST_ENGAGED_KIND_OPTIONS,
  CRM_LAST_ENGAGED_RECENCY_OPTIONS,
  formatCrmLastEngaged,
  formatCrmLastEngagedKind,
  matchesCrmLastEngagedDateRange,
  matchesCrmLastEngagedKind,
  matchesCrmLastEngagedRecency,
  type CrmLastEngagedRecencyFilter,
} from "@/lib/crm-account-last-engaged";
import { useSessionFilterState } from "@/hooks/use-session-filter";
import {
  useAuthStore,
  useCompanyPortalStore,
  useCrmAccountStore,
  useCrmOnboardingStore,
} from "@/stores";
import { useCrmDashboardOverview, type CrmAccountRow } from "@/stores/crm-dashboard-selectors";
import { filterCrmAccountsForTableSearch } from "@/lib/crm-account-sheet-export";
import {
  composeCrmAccountSortBy,
  CRM_ACCOUNT_SORT_DIRS,
  CRM_ACCOUNT_SORT_FIELDS,
  DEFAULT_CRM_ACCOUNT_SORT,
  parseCrmAccountSortBy,
  sortCrmAccounts,
  type CrmAccountSortBy,
  type CrmAccountSortDir,
  type CrmAccountSortField,
} from "@/lib/crm-account-sort";
import { findPortalSlugConflictMessage } from "@/lib/portal-slug-conflict";
import { isValidPortalSlug, normalizePortalSlug } from "@/lib/design-ticket-portal";
import { getCrmMasterProductModuleCatalog } from "@/stores/useCrmMasterStore";
import type { CrmProductModuleKey, CrmImplementationStage } from "@/types/crm-onboarding";
import { COMPANY_TYPES } from "@/types/company";
import type { CrmAccount } from "@/types/crm-account";

export const Route = createFileRoute("/crm/accounts")({
  component: CrmAccountsLayout,
});

type AccountKpiFilter = "all" | "onboarding" | "live" | "critical";

const ACCOUNT_LIST_FILTER_DEFAULTS: {
  kpiFilter: AccountKpiFilter;
  statusFilter: string;
  typeFilter: string;
  cityFilter: string;
  regionFilter: string;
  progressFilter: string;
  managerFilter: string;
  supportManager1Filter: string;
  supportManager2Filter: string;
  stageFilter: string;
  providerFilter: string;
  moduleFilter: string;
  dateFrom: string;
  dateTo: string;
  dateAppliesTo: string;
  engagedRecencyFilter: CrmLastEngagedRecencyFilter;
  engagedKindFilter: string;
  engagedFrom: string;
  engagedTo: string;
  signOffFilter: string;
  sortBy: CrmAccountSortBy;
  tableSearch: string;
} = {
  kpiFilter: "all",
  /** Comma-separated statuses; empty / "all" = any status. */
  statusFilter: "",
  typeFilter: "all",
  cityFilter: "all",
  regionFilter: "all",
  progressFilter: "all",
  managerFilter: "all",
  supportManager1Filter: "all",
  supportManager2Filter: "all",
  /** Comma-separated stages; empty / "all" = any stage. */
  stageFilter: "",
  providerFilter: "all",
  moduleFilter: "",
  dateFrom: "",
  dateTo: "",
  dateAppliesTo: "all",
  engagedRecencyFilter: "all",
  engagedKindFilter: "all",
  engagedFrom: "",
  engagedTo: "",
  signOffFilter: "all",
  sortBy: DEFAULT_CRM_ACCOUNT_SORT,
  tableSearch: "",
};

function parseCsvFilterKeys(value: string): string[] {
  if (!value.trim() || value.trim() === "all") return [];
  return [
    ...new Set(
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

function parseModuleFilterKeys(value: string): string[] {
  return parseCsvFilterKeys(value);
}

function rowMatchesStatusFilter(row: CrmAccountRow, statusKey: string): boolean {
  if (statusKey === "onboarding") {
    return row.status === "onboarding" && !isCrmGoLiveStage(row.stage);
  }
  if (statusKey === "live") {
    return isCrmAccountLiveForList(row);
  }
  return row.status === statusKey;
}

const STATUS_CHIPS = [
  { id: "all", label: "All", status: null as CrmAccount["status"] | null },
  { id: "onboarding", label: "Onboarding", status: "onboarding" as const },
  { id: "live", label: "Live", status: "live" as const },
  { id: "suspended", label: "Suspended", status: "suspended" as const },
  { id: "suspend_and_close", label: "Suspend and Close", status: "suspend_and_close" as const },
  { id: "inactive", label: "Inactive", status: "inactive" as const },
  { id: "closed", label: "Closed", status: "closed" as const },
  { id: "critical", label: "Critical", status: null },
] as const;

type AccountFilterPillId = (typeof STATUS_CHIPS)[number]["id"];

type AccountFilterTone = "muted" | "warning" | "success" | "info" | "danger";

const FILTER_BOX_COUNT_TONE: Record<AccountFilterTone, string> = {
  muted: "text-foreground",
  warning: "text-amber-600 dark:text-amber-400",
  success: "text-emerald-600 dark:text-emerald-400",
  info: "text-primary",
  danger: "text-destructive",
};

function filterPillTone(id: AccountFilterPillId): AccountFilterTone {
  if (id === "onboarding") return "warning";
  if (id === "live") return "success";
  if (id === "critical" || id === "suspend_and_close") return "danger";
  if (id === "suspended") return "warning";
  return "muted";
}

function isAccountFilterPillActive(
  id: AccountFilterPillId,
  statusKeys: string[],
  kpiFilter: AccountKpiFilter,
) {
  if (id === "critical") return kpiFilter === "critical";
  if (id === "all") return statusKeys.length === 0 && kpiFilter === "all";
  return statusKeys.includes(id) && kpiFilter === "all";
}

function accountStatusTone(status: CrmAccount["status"]) {
  if (status === "live") return "success" as const;
  if (status === "onboarding") return "warning" as const;
  if (status === "active") return "info" as const;
  if (status === "suspended") return "warning" as const;
  if (status === "suspend_and_close" || status === "inactive" || status === "closed") {
    return "danger" as const;
  }
  return "muted" as const;
}

/** Split a person name into two lines for consistent table row height. */
function twoLinePersonName(value?: string | null) {
  const name = value?.trim();
  if (!name) {
    return <span className="block min-h-[2rem] text-xs leading-4 text-muted-foreground">—</span>;
  }
  const parts = name.split(/\s+/).filter(Boolean);
  const splitAt = Math.max(1, Math.ceil(parts.length / 2));
  const first = parts.slice(0, splitAt).join(" ");
  const second = parts.slice(splitAt).join(" ");
  return (
    <span className="block min-h-[2rem] text-xs leading-4">
      <span className="block truncate">{first}</span>
      <span className="block truncate text-muted-foreground">{second || "\u00A0"}</span>
    </span>
  );
}

function matchesAccountKpi(row: CrmAccountRow, filter: AccountKpiFilter) {
  if (filter === "all") return true;
  if (filter === "onboarding") {
    return row.status === "onboarding" && !isCrmGoLiveStage(row.stage);
  }
  if (filter === "live") return isCrmAccountLiveForList(row);
  if (filter === "critical") return row.healthBucket === "Critical" || row.overdue;
  return true;
}

type AccountListFilters = {
  statusFilter?: string;
  typeFilter: string;
  cityFilter: string;
  regionFilter: string;
  managerFilter: string;
  supportManager1Filter: string;
  supportManager2Filter: string;
  stageFilter: string;
  providerFilter: string;
  moduleFilter: string;
  progressFilter: string;
  dateFrom: string;
  dateTo: string;
  engagedRecencyFilter: CrmLastEngagedRecencyFilter;
  engagedKindFilter: string;
  engagedFrom: string;
  engagedTo: string;
  signOffFilter?: string;
};

function matchesAccountListFilters(row: CrmAccountRow, f: AccountListFilters) {
  const statusKeys = parseCsvFilterKeys(f.statusFilter ?? "");
  if (statusKeys.length > 0 && !statusKeys.some((key) => rowMatchesStatusFilter(row, key))) {
    return false;
  }
  if (f.typeFilter !== "all" && row.companyType !== f.typeFilter) return false;
  if (f.cityFilter !== "all" && row.city !== f.cityFilter) return false;
  if (f.regionFilter !== "all" && row.region !== f.regionFilter) return false;
  if (f.managerFilter === "unassigned" && row.salesManagerName?.trim()) return false;
  if (
    f.managerFilter !== "all" &&
    f.managerFilter !== "unassigned" &&
    row.salesManagerName !== f.managerFilter
  ) {
    return false;
  }
  const hasSupport1 = Boolean(row.supportManager1?.trim());
  const hasSupport2 = Boolean(row.supportManager2?.trim());
  if (f.supportManager1Filter === "unassigned" && hasSupport1) return false;
  if (
    f.supportManager1Filter !== "all" &&
    f.supportManager1Filter !== "unassigned" &&
    row.supportManager1 !== f.supportManager1Filter
  ) {
    return false;
  }
  if (f.supportManager2Filter === "unassigned" && hasSupport2) return false;
  if (
    f.supportManager2Filter !== "all" &&
    f.supportManager2Filter !== "unassigned" &&
    row.supportManager2 !== f.supportManager2Filter
  ) {
    return false;
  }
  const stageKeys = parseCsvFilterKeys(f.stageFilter);
  if (stageKeys.length > 0 && !stageKeys.includes(row.stage)) return false;
  if (f.providerFilter === "none" && row.providers.length > 0) return false;
  if (
    f.providerFilter !== "all" &&
    f.providerFilter !== "none" &&
    !row.providers.includes(f.providerFilter)
  ) {
    return false;
  }
  const moduleFilterKeys = parseModuleFilterKeys(f.moduleFilter);
  if (
    moduleFilterKeys.length > 0 &&
    !moduleFilterKeys.some((key) => row.enabledModuleKeys.includes(key))
  ) {
    return false;
  }
  if (f.progressFilter === "0" && row.progress !== 0) return false;
  if (f.progressFilter === "1-49" && !(row.progress >= 1 && row.progress <= 49)) return false;
  if (f.progressFilter === "50-99" && !(row.progress >= 50 && row.progress <= 99)) return false;
  if (f.progressFilter === "100" && row.progress !== 100) return false;
  if (!matchesCrmLastEngagedRecency(row.lastEngaged, f.engagedRecencyFilter)) return false;
  if (!matchesCrmLastEngagedKind(row.lastEngaged, f.engagedKindFilter)) return false;
  const hasStartWindow = Boolean(f.dateFrom || f.dateTo);
  const hasEngagedWindow = Boolean(f.engagedFrom || f.engagedTo);
  if (hasStartWindow && hasEngagedWindow) {
    const startOk = inDateRange(row.startDate, f.dateFrom, f.dateTo);
    const engagedOk = matchesCrmLastEngagedDateRange(row.lastEngaged, f.engagedFrom, f.engagedTo);
    if (!startOk && !engagedOk) return false;
  } else {
    if (!inDateRange(row.startDate, f.dateFrom, f.dateTo)) return false;
    if (!matchesCrmLastEngagedDateRange(row.lastEngaged, f.engagedFrom, f.engagedTo)) return false;
  }
  if (f.signOffFilter === "done" && !row.signOffUploadedAt) return false;
  if (f.signOffFilter === "missing" && row.signOffUploadedAt) return false;
  return true;
}

function CrmAccountsLayout() {
  const isDetail = useRouterState({
    select: (s) =>
      s.location.pathname.startsWith("/crm/accounts/") && s.location.pathname !== "/crm/accounts",
  });
  if (isDetail) return <Outlet />;
  return <CrmAccountsPage />;
}

function CrmAccountsPage() {
  const navigate = useNavigate();
  const accounts = useCrmAccountStore((s) => s.accounts);
  const upsertAccount = useCrmAccountStore((s) => s.upsertAccount);
  const deleteAccount = useCrmAccountStore((s) => s.deleteAccount);
  const updateAccount = useCrmAccountStore((s) => s.updateAccount);
  const ensure = useCrmOnboardingStore((s) => s.ensureForCompany);
  const setProductModuleEnabled = useCrmOnboardingStore((s) => s.setProductModuleEnabled);
  const removeRecord = useCrmOnboardingStore((s) => s.removeRecord);
  const bulkUpdateTracker = useCrmOnboardingStore((s) => s.bulkUpdateTracker);
  const currentUser = useAuthStore((s) => s.user);
  const isAdmin = isAdminRoleKey(currentUser?.role);
  const overview = useCrmDashboardOverview();

  const tableRef = useRef<HTMLDivElement>(null);

  const [listFilters, setListFilters] = useSessionFilterState(
    "crm.accounts.list",
    ACCOUNT_LIST_FILTER_DEFAULTS,
  );
  const {
    kpiFilter,
    statusFilter,
    typeFilter,
    cityFilter,
    regionFilter,
    progressFilter,
    managerFilter,
    supportManager1Filter,
    supportManager2Filter,
    stageFilter,
    providerFilter,
    moduleFilter,
    dateFrom,
    dateTo,
    dateAppliesTo,
    engagedRecencyFilter,
    engagedKindFilter,
    engagedFrom,
    engagedTo,
    signOffFilter,
    sortBy,
    tableSearch,
  } = listFilters;

  const moduleFilterKeys = useMemo(() => parseModuleFilterKeys(moduleFilter), [moduleFilter]);
  const statusFilterKeys = useMemo(() => parseCsvFilterKeys(statusFilter), [statusFilter]);
  const stageFilterKeys = useMemo(() => parseCsvFilterKeys(stageFilter), [stageFilter]);

  const setKpiFilter = useCallback(
    (value: AccountKpiFilter) => setListFilters({ kpiFilter: value }),
    [setListFilters],
  );
  const setStatusFilterKeys = useCallback(
    (keys: string[]) => {
      setListFilters({
        statusFilter: keys.join(","),
        kpiFilter: "all",
      });
    },
    [setListFilters],
  );
  const setTypeFilter = useCallback(
    (value: string) => setListFilters({ typeFilter: value }),
    [setListFilters],
  );
  const setCityFilter = useCallback(
    (value: string) => setListFilters({ cityFilter: value }),
    [setListFilters],
  );
  const setRegionFilter = useCallback(
    (value: string) => setListFilters({ regionFilter: value }),
    [setListFilters],
  );
  const setProgressFilter = useCallback(
    (value: string) => setListFilters({ progressFilter: value }),
    [setListFilters],
  );
  const setManagerFilter = useCallback(
    (value: string) => setListFilters({ managerFilter: value }),
    [setListFilters],
  );
  const setSupportManager1Filter = useCallback(
    (value: string) => setListFilters({ supportManager1Filter: value }),
    [setListFilters],
  );
  const setSupportManager2Filter = useCallback(
    (value: string) => setListFilters({ supportManager2Filter: value }),
    [setListFilters],
  );
  const setStageFilterKeys = useCallback(
    (keys: string[]) => setListFilters({ stageFilter: keys.join(",") }),
    [setListFilters],
  );
  const setProviderFilter = useCallback(
    (value: string) => setListFilters({ providerFilter: value }),
    [setListFilters],
  );
  const setModuleFilterKeys = useCallback(
    (keys: string[]) => setListFilters({ moduleFilter: keys.join(",") }),
    [setListFilters],
  );
  const applyAccountDates = useCallback(
    (target: "all" | "start" | "engaged", from: string, to: string) => {
      if (target === "start") {
        setListFilters({
          dateAppliesTo: "start",
          dateFrom: from,
          dateTo: to,
          engagedFrom: "",
          engagedTo: "",
        });
        return;
      }
      if (target === "engaged") {
        setListFilters({
          dateAppliesTo: "engaged",
          dateFrom: "",
          dateTo: "",
          engagedFrom: from,
          engagedTo: to,
        });
        return;
      }
      setListFilters({
        dateAppliesTo: "all",
        dateFrom: from,
        dateTo: to,
        engagedFrom: from,
        engagedTo: to,
      });
    },
    [setListFilters],
  );
  const setEngagedRecencyFilter = useCallback(
    (value: string) =>
      setListFilters({ engagedRecencyFilter: value as CrmLastEngagedRecencyFilter }),
    [setListFilters],
  );
  const setEngagedKindFilter = useCallback(
    (value: string) => setListFilters({ engagedKindFilter: value }),
    [setListFilters],
  );
  const setSignOffFilter = useCallback(
    (value: string) => setListFilters({ signOffFilter: value }),
    [setListFilters],
  );
  const { field: sortField, dir: sortDir } = useMemo(() => parseCrmAccountSortBy(sortBy), [sortBy]);
  const setSortField = useCallback(
    (field: string) =>
      setListFilters({
        sortBy: composeCrmAccountSortBy(field as CrmAccountSortField, sortDir),
      }),
    [setListFilters, sortDir],
  );
  const setSortDir = useCallback(
    (dir: string) =>
      setListFilters({
        sortBy: composeCrmAccountSortBy(sortField, dir as CrmAccountSortDir),
      }),
    [setListFilters, sortField],
  );
  const setTableSearch = useCallback(
    (value: string) => setListFilters({ tableSearch: value }),
    [setListFilters],
  );

  const [pageTab, setPageTab] = useState<"list" | "analysis">("list");
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkUpdateOpen, setBulkUpdateOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [bulkStageOpen, setBulkStageOpen] = useState(false);
  const [bulkStage, setBulkStage] = useState<CrmImplementationStage>("new_account");
  const [dateBulkOpen, setDateBulkOpen] = useState(false);
  const [apiKeyBulkOpen, setApiKeyBulkOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [whatsappSyncOpen, setWhatsappSyncOpen] = useState(false);
  const [editing, setEditing] = useState<CrmAccount | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState<CrmAccountRow | null>(null);
  const [renewAccount, setRenewAccount] = useState<CrmAccount | null>(null);
  const [selectedModules, setSelectedModules] = useState<CrmProductModuleKey[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const toggleSelection = useCallback((id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const toggleSelectionAll = useCallback((ids: string[], checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);

  const stageOptions = listActiveCrmImplementationStages().map((s) => ({
    value: s.key,
    label: s.label,
  }));

  function openBulkStage() {
    const firstId = [...selectedIds][0];
    const firstStage = firstId ? overview.rows.find((r) => r.id === firstId)?.stage : undefined;
    setBulkStage((firstStage as CrmImplementationStage | undefined) ?? "new_account");
    setBulkStageOpen(true);
  }

  function runBulkStageUpdate() {
    if (selectedIds.size === 0) return;
    const count = bulkUpdateTracker([...selectedIds], { stage: bulkStage }, currentUser?.name);
    toast.success(
      `Updated stage to ${resolveCrmStageLabel(bulkStage)} for ${count} ${count === 1 ? "account" : "accounts"}`,
    );
    setBulkStageOpen(false);
    setSelectedIds(new Set());
  }

  const form = useForm<CrmAccountFormValues>({
    resolver: zodResolver(crmAccountSchema),
    defaultValues: emptyCrmAccountForm(),
  });

  useEffect(() => {
    // Keep live status when stage is go-live. Never auto-demote live → onboarding
    // from a stage mismatch (that previously wiped go-live progress after stage resets).
    for (const row of overview.rows) {
      if (row.status === "onboarding" && isCrmGoLiveStage(row.stage)) {
        updateAccount(row.id, { status: "live" });
      }
    }
  }, [overview.rows, updateAccount]);
  const rows = overview.rows;

  const cities = useMemo(() => {
    const set = new Set(rows.map((r) => r.city).filter(Boolean));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const regions = useMemo(() => {
    const set = new Set(rows.map((r) => r.region).filter(Boolean) as string[]);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const managers = useMemo(() => {
    const set = new Set(
      rows.map((r) => r.salesManagerName).filter((n): n is string => Boolean(n?.trim())),
    );
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const supportManagers1 = useMemo(() => {
    const set = new Set(
      rows.map((r) => r.supportManager1?.trim()).filter((n): n is string => Boolean(n)),
    );
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const supportManagers2 = useMemo(() => {
    const set = new Set(
      rows.map((r) => r.supportManager2?.trim()).filter((n): n is string => Boolean(n)),
    );
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const stages = useMemo(() => {
    const catalog = listActiveCrmImplementationStages();
    const seen = new Set(catalog.map((s) => s.key));
    const extras = [...new Set(rows.map((r) => r.stage))].filter((s) => !seen.has(s));
    return [
      ...catalog.map((s) => s.key),
      ...extras.sort((a, b) => resolveCrmStageLabel(a).localeCompare(resolveCrmStageLabel(b))),
    ];
  }, [rows]);

  const providers = useMemo(() => {
    const set = new Set(rows.flatMap((r) => r.providers));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const moduleOptions = useMemo(
    () =>
      getCrmMasterProductModuleCatalog().map((module) => ({
        value: module.key,
        label: module.label,
      })),
    [],
  );

  const toolbarFilters = useMemo(
    () => ({
      typeFilter,
      cityFilter,
      regionFilter,
      managerFilter,
      supportManager1Filter,
      supportManager2Filter,
      stageFilter,
      providerFilter,
      moduleFilter,
      progressFilter,
      dateFrom,
      dateTo,
      engagedRecencyFilter,
      engagedKindFilter,
      engagedFrom,
      engagedTo,
      signOffFilter,
    }),
    [
      typeFilter,
      cityFilter,
      regionFilter,
      managerFilter,
      supportManager1Filter,
      supportManager2Filter,
      stageFilter,
      providerFilter,
      moduleFilter,
      progressFilter,
      dateFrom,
      dateTo,
      engagedRecencyFilter,
      engagedKindFilter,
      engagedFrom,
      engagedTo,
      signOffFilter,
    ],
  );

  /** Rows after toolbar filters — used for pill counts (status chip applied separately). */
  const toolbarScopedRows = useMemo(
    () => rows.filter((r) => matchesAccountListFilters(r, toolbarFilters)),
    [rows, toolbarFilters],
  );

  /** Toolbar filters + status tab — KPI pill applied separately. */
  const scopedRows = useMemo(
    () => rows.filter((r) => matchesAccountListFilters(r, { ...toolbarFilters, statusFilter })),
    [rows, toolbarFilters, statusFilter],
  );

  const avgProgress = useMemo(() => {
    if (!toolbarScopedRows.length) return 0;
    return Math.round(
      toolbarScopedRows.reduce((sum, r) => sum + r.progress, 0) / toolbarScopedRows.length,
    );
  }, [toolbarScopedRows]);

  function accountFilterPillCount(id: AccountFilterPillId) {
    if (id === "all") return toolbarScopedRows.length;
    if (id === "critical") {
      return toolbarScopedRows.filter((r) => matchesAccountKpi(r, "critical")).length;
    }
    if (id === "onboarding") {
      return toolbarScopedRows.filter(
        (r) => r.status === "onboarding" && !isCrmGoLiveStage(r.stage),
      ).length;
    }
    if (id === "live") {
      return toolbarScopedRows.filter((r) => isCrmAccountLiveForList(r)).length;
    }
    return toolbarScopedRows.filter((r) => r.status === id).length;
  }

  function selectAccountFilterPill(id: AccountFilterPillId) {
    if (id === "critical") {
      setStatusFilterKeys([]);
      setKpiFilter("critical");
      return;
    }
    if (id === "all") {
      setStatusFilterKeys([]);
      setKpiFilter("all");
      return;
    }
    setStatusFilterKeys([id]);
  }

  const filtered = useMemo(() => {
    return sortCrmAccounts(
      scopedRows.filter((r) => matchesAccountKpi(r, kpiFilter)),
      sortBy,
    );
  }, [scopedRows, kpiFilter, sortBy]);

  const tableSort = useMemo(() => {
    const [field, dir] = sortBy.split(":");
    return {
      key: field === "users" ? "usersPurchased" : field || "startDate",
      dir: (dir === "asc" ? "asc" : "desc") as "asc" | "desc",
    };
  }, [sortBy]);

  const exportRows = useMemo(
    () => filterCrmAccountsForTableSearch(filtered, tableSearch),
    [filtered, tableSearch],
  );

  const portalAccess = useCompanyPortalStore((s) => s.access);
  const exportContext = useMemo(
    () => ({
      portalSlugByCompanyId: new Map(portalAccess.map((item) => [item.companyId, item.slug])),
    }),
    [portalAccess],
  );

  const activeFilterCount = [
    statusFilterKeys.length > 0,
    typeFilter !== "all",
    cityFilter !== "all",
    regionFilter !== "all",
    progressFilter !== "all",
    managerFilter !== "all",
    supportManager1Filter !== "all",
    supportManager2Filter !== "all",
    stageFilterKeys.length > 0,
    providerFilter !== "all",
    moduleFilterKeys.length > 0,
    Boolean(dateFrom || dateTo || engagedFrom || engagedTo),
    engagedRecencyFilter !== "all",
    engagedKindFilter !== "all",
    signOffFilter !== "all",
    sortBy !== DEFAULT_CRM_ACCOUNT_SORT,
    kpiFilter !== "all",
  ].filter(Boolean).length;

  function applyFilters() {
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function clearFilters() {
    setListFilters({ ...ACCOUNT_LIST_FILTER_DEFAULTS });
  }

  const hasStartWindow = Boolean(dateFrom || dateTo);
  const hasEngagedWindow = Boolean(engagedFrom || engagedTo);
  const dateTarget: "all" | "start" | "engaged" =
    hasStartWindow && !hasEngagedWindow
      ? "start"
      : hasEngagedWindow && !hasStartWindow
        ? "engaged"
        : dateAppliesTo === "start" || dateAppliesTo === "engaged"
          ? dateAppliesTo
          : "all";
  const dateRange =
    dateTarget === "engaged"
      ? { from: engagedFrom, to: engagedTo }
      : dateTarget === "start"
        ? { from: dateFrom, to: dateTo }
        : { from: dateFrom || engagedFrom, to: dateTo || engagedTo };

  function openCreate() {
    setEditing(null);
    setSelectedModules([]);
    form.reset(emptyCrmAccountForm());
    setModalOpen(true);
  }

  function openEdit(account: CrmAccount) {
    setEditing(account);
    const portal = useCompanyPortalStore.getState().getByCompanyId(account.id);
    form.reset(crmAccountToFormValues(account, portal?.slug ?? ""));
    setModalOpen(true);
  }

  function onSubmit() {
    void form.handleSubmit(
      async (values) => {
        const data = normalizeCrmAccountForm(values);
        try {
          if (editing) {
            await upsertAccount({
              ...editing,
              ...data,
              status: editing.status,
            });
            ensure(editing.id, data.companyType);

            const apiKey = values.portalApiKey?.trim();
            if (apiKey) {
              const result = await useCompanyPortalStore.getState().setPortalApiKey(
                {
                  id: editing.id,
                  name: data.name,
                  contact: data.contact,
                  email: data.email,
                },
                apiKey,
              );
              if (!result.ok) {
                toast.error(result.error);
                return;
              }
            }

            toast.success(`${data.name} updated`);
          } else {
            const portalSlug = normalizePortalSlug(values.portalApiKey ?? "");
            if (!portalSlug) {
              toast.error("Portal API key is required");
              return;
            }
            if (!isValidPortalSlug(portalSlug)) {
              toast.error("Portal API key must be 3–48 characters (letters, numbers, hyphens)");
              return;
            }
            const portalConflict = findPortalSlugConflictMessage(
              useCompanyPortalStore.getState().access,
              portalSlug,
              "",
              (id) => {
                const account = useCrmAccountStore.getState().getById(id);
                return account ? { name: account.name, userId: account.userId } : undefined;
              },
            );
            if (portalConflict) {
              toast.error(portalConflict);
              return;
            }

            const created = await upsertAccount({
              ...data,
              status: "onboarding",
            });
            const portalResult = await useCompanyPortalStore.getState().setPortalApiKey(
              {
                id: created.id,
                name: created.name,
                contact: created.contact,
                email: created.email,
              },
              portalSlug,
            );
            if (!portalResult.ok) {
              toast.error(portalResult.error);
              setEditing(created);
              return;
            }
            const record = ensure(created.id, created.companyType);
            const catalogKeys = new Set(getCrmMasterProductModuleCatalog().map((m) => m.key));
            for (const mod of record.productModules) {
              if (!catalogKeys.has(mod.key)) continue;
              const shouldEnable = selectedModules.includes(mod.key as CrmProductModuleKey);
              if (mod.enabled !== shouldEnable) {
                setProductModuleEnabled(created.id, mod.key, shouldEnable);
              }
            }
            toast.success(`${created.name} created`, {
              action: {
                label: "Open",
                onClick: () =>
                  void navigate({
                    to: "/crm/accounts/$accountId",
                    params: { accountId: created.id },
                  }),
              },
            });
            void navigate({
              to: "/crm/accounts/$accountId",
              params: { accountId: created.id },
            });
          }
          setModalOpen(false);
          setEditing(null);
        } catch {
          // upsertAccount surfaces save errors
        }
      },
      (errors) => {
        const first = Object.values(errors)[0];
        toast.error(first?.message?.toString() ?? "Please complete the required fields");
      },
    )();
  }

  function confirmDelete() {
    if (!deleting) return;
    const removed = deleteAccount(deleting.id);
    removeRecord(deleting.id);
    if (removed) {
      toast.success("Account deleted", {
        action: {
          label: "Undo",
          onClick: () => {
            void upsertAccount({ ...removed }).then(() => {
              ensure(removed.id, removed.companyType);
            });
          },
        },
      });
    }
    setDeleteOpen(false);
    setDeleting(null);
  }

  const unassignedManagerCount = rows.filter((r) => !r.salesManagerName?.trim()).length;
  const unassignedSupportManager1Count = rows.filter((r) => !r.supportManager1?.trim()).length;
  const unassignedSupportManager2Count = rows.filter((r) => !r.supportManager2?.trim()).length;

  return (
    <PageWrap compact flushTop>
      <div className="pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-base font-medium tracking-tight">CRM Accounts</h1>
            <p className="text-xs text-muted-foreground">
              {pageTab === "analysis"
                ? "Account analysis"
                : `${filtered.length} ${filtered.length === 1 ? "account" : "accounts"}`}
            </p>
          </div>
          <PhoneToolbar
            className="ml-auto max-md:w-full"
            moreLabel="More account actions"
            primary={
              pageTab === "analysis" ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 px-3 text-xs"
                    onClick={() => setExportOpen(true)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Report
                  </Button>
                  <Button size="sm" className="h-8 gap-1 bg-primary px-3 text-xs" onClick={openCreate}>
                    <Plus className="h-3.5 w-3.5" />
                    Add account
                  </Button>
                </>
              ) : (
                <Button size="sm" className="h-8 gap-1 bg-primary px-3 text-xs" onClick={openCreate}>
                  <Plus className="h-3.5 w-3.5" />
                  Add account
                </Button>
              )
            }
          >
            {pageTab === "list" ? (
            <>
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => setExportOpen(true)}
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => setWhatsappSyncOpen(true)}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Sync accounts
            </Button>
            <Button size="sm" variant="ghost" className="h-8 gap-1 px-3 text-xs" asChild>
              <Link to="/crm/broadcasts">
                <Megaphone className="h-3.5 w-3.5" />
                Broadcast
              </Link>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => setTransferOpen(true)}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Client transfer
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => setBulkUpdateOpen(true)}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Client bulk update
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => setApiKeyBulkOpen(true)}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Update API keys
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => setDateBulkOpen(true)}
            >
              <CalendarRange className="h-3.5 w-3.5" />
              Update users & dates
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1 px-3 text-xs"
              onClick={() => setBulkOpen(true)}
            >
              <Upload className="h-3.5 w-3.5" />
              Bulk upload
            </Button>
            </>
            ) : null}
          </PhoneToolbar>
        </div>

        <div
          className="mt-3 flex items-end gap-6 border-b border-border"
          role="tablist"
          aria-label="Accounts views"
        >
          {(
            [
              { id: "list", label: "Accounts List" },
              { id: "analysis", label: "Account Analysis" },
            ] as const
          ).map((tab) => {
            const active = pageTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPageTab(tab.id)}
                className={cn(
                  "relative -mb-px pb-2 text-sm leading-none transition-colors",
                  active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {active ? (
                  <motion.span
                    layoutId="crm-accounts-view-tab"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
      {pageTab === "list" ? (
      <motion.div
        key="list"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mt-2.5 flex items-stretch gap-1.5">
          <div
            role="tablist"
            aria-label="Account filters"
            className={cn("flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5", phoneStatTrack)}
          >
            {STATUS_CHIPS.map((chip) => {
              const tone = filterPillTone(chip.id);
              const active = isAccountFilterPillActive(chip.id, statusFilterKeys, kpiFilter);
              const count = accountFilterPillCount(chip.id);
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectAccountFilterPill(chip.id)}
                  className={cn(
                    "flex min-w-[4.75rem] flex-1 flex-col rounded-lg border bg-card px-2.5 py-2 text-left shadow-sm transition-all",
                    phoneStatChip,
                    "hover:border-primary/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                    active
                      ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                      : "border-border/80",
                  )}
                >
                  <span className="truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    {chip.label}
                  </span>
                  <span
                    className={cn(
                      "mt-1 text-lg font-semibold tabular-nums leading-none",
                      FILTER_BOX_COUNT_TONE[tone],
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 flex-col justify-center rounded-lg border border-border/80 bg-card px-3 py-2 shadow-sm min-w-[4.75rem]">
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Avg
            </span>
            <span className="mt-1 text-lg font-semibold tabular-nums leading-none text-foreground">
              {avgProgress}%
            </span>
          </div>
        </div>

      <div className="-mx-3 sm:-mx-4 lg:-mx-5">
        <div className="px-3 sm:px-4 lg:px-5">
          <DesignTicketFilterBar
            variant="inline"
            compact
            className="items-end lg:!grid-cols-4"
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
            onApply={applyFilters}
            resultCount={filtered.length}
            resultLabel={filtered.length === 1 ? "account" : "accounts"}
            trailing={
              <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/70" />
                <input
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Search accounts…"
                  aria-label="Search accounts"
                  className="h-8 w-full rounded-md border border-slate-400 bg-card pl-8 pr-3 text-xs text-foreground shadow-sm outline-none placeholder:text-slate-500 focus:border-primary focus:ring-2 focus:ring-ring/40 dark:border-slate-500 dark:placeholder:text-slate-400"
                />
              </div>
            }
          >
            <DesignTicketFilterField label="Type" compact>
              <DesignTicketSelect
                compact
                value={typeFilter}
                onChange={setTypeFilter}
                options={[
                  { value: "all", label: "All types" },
                  ...COMPANY_TYPES.map((t) => ({ value: t, label: t })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Module" compact>
              <DesignTicketMultiSelect
                compact
                values={moduleFilterKeys}
                onChange={setModuleFilterKeys}
                placeholder="All modules"
                searchPlaceholder="Search modules…"
                options={moduleOptions}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Status" compact>
              <DesignTicketMultiSelect
                compact
                values={statusFilterKeys}
                onChange={setStatusFilterKeys}
                placeholder="All statuses"
                searchPlaceholder="Search statuses…"
                options={CRM_ACCOUNT_STATUSES.map((status) => ({
                  value: status,
                  label: crmAccountStatusLabel(status),
                }))}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Progress" compact>
              <DesignTicketSelect
                compact
                value={progressFilter}
                onChange={setProgressFilter}
                options={[
                  { value: "all", label: "Any progress" },
                  { value: "0", label: "Not started (0%)" },
                  { value: "1-49", label: "Early (1–49%)" },
                  { value: "50-99", label: "Advanced (50–99%)" },
                  { value: "100", label: "Complete (100%)" },
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Stage" compact>
              <DesignTicketMultiSelect
                compact
                values={stageFilterKeys}
                onChange={setStageFilterKeys}
                placeholder="All stages"
                searchPlaceholder="Search stages…"
                options={stages.map((s) => ({
                  value: s,
                  label: resolveCrmStageLabel(s),
                }))}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Sales Manager" compact>
              <DesignTicketSelect
                compact
                value={managerFilter}
                onChange={setManagerFilter}
                options={[
                  { value: "all", label: "All managers" },
                  ...(unassignedManagerCount > 0
                    ? [{ value: "unassigned", label: `Unassigned (${unassignedManagerCount})` }]
                    : []),
                  ...managers.map((m) => ({ value: m, label: m })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Support Manager 1" compact>
              <DesignTicketSelect
                compact
                value={supportManager1Filter}
                onChange={setSupportManager1Filter}
                options={[
                  { value: "all", label: "All support managers 1" },
                  ...(unassignedSupportManager1Count > 0
                    ? [
                        {
                          value: "unassigned",
                          label: `Unassigned (${unassignedSupportManager1Count})`,
                        },
                      ]
                    : []),
                  ...supportManagers1.map((m) => ({ value: m, label: m })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Support Manager 2" compact>
              <DesignTicketSelect
                compact
                value={supportManager2Filter}
                onChange={setSupportManager2Filter}
                options={[
                  { value: "all", label: "All support managers 2" },
                  ...(unassignedSupportManager2Count > 0
                    ? [
                        {
                          value: "unassigned",
                          label: `Unassigned (${unassignedSupportManager2Count})`,
                        },
                      ]
                    : []),
                  ...supportManagers2.map((m) => ({ value: m, label: m })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Provider" compact>
              <DesignTicketSelect
                compact
                value={providerFilter}
                onChange={setProviderFilter}
                options={[
                  { value: "all", label: "All providers" },
                  { value: "none", label: "No provider" },
                  ...providers.map((p) => ({ value: p, label: p })),
                ]}
              />
            </DesignTicketFilterField>
            {cities.length > 1 ? (
              <DesignTicketFilterField label="City" compact>
                <DesignTicketSelect
                  compact
                  value={cityFilter}
                  onChange={setCityFilter}
                  options={[
                    { value: "all", label: "All cities" },
                    ...cities.map((city) => ({ value: city, label: city })),
                  ]}
                />
              </DesignTicketFilterField>
            ) : null}
            {regions.length > 1 ? (
              <DesignTicketFilterField label="Region" compact>
                <DesignTicketSelect
                  compact
                  value={regionFilter}
                  onChange={setRegionFilter}
                  options={[
                    { value: "all", label: "All regions" },
                    ...regions.map((region) => ({ value: region, label: region })),
                  ]}
                />
              </DesignTicketFilterField>
            ) : null}
            <DesignTicketFilterField label="Last engaged" compact>
              <DesignTicketSelect
                compact
                value={engagedRecencyFilter}
                onChange={setEngagedRecencyFilter}
                options={CRM_LAST_ENGAGED_RECENCY_OPTIONS.map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Sign off" compact>
              <DesignTicketSelect
                compact
                value={signOffFilter}
                onChange={setSignOffFilter}
                options={[
                  { value: "all", label: "Any" },
                  { value: "done", label: "Done" },
                  { value: "missing", label: "Not done" },
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Engaged via" compact>
              <DesignTicketSelect
                compact
                value={engagedKindFilter}
                onChange={setEngagedKindFilter}
                options={CRM_LAST_ENGAGED_KIND_OPTIONS.map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Date applies to" compact className="min-w-0">
              <DesignTicketSelect
                compact
                value={dateTarget}
                onChange={(value) => {
                  const target = value === "start" || value === "engaged" ? value : "all";
                  applyAccountDates(target, dateRange.from, dateRange.to);
                }}
                options={[
                  { value: "all", label: "All" },
                  { value: "start", label: "Start date" },
                  { value: "engaged", label: "Last engaged" },
                ]}
              />
            </DesignTicketFilterField>
            <div className="grid min-w-0 grid-cols-2 items-end gap-2 sm:col-span-2">
              <DesignTicketDateField
                compact
                label="From"
                className="min-w-0"
                value={dateRange.from}
                onChange={(value) => applyAccountDates(dateTarget, value, dateRange.to)}
                placeholder="From"
              />
              <DesignTicketDateField
                compact
                label="To"
                className="min-w-0"
                value={dateRange.to}
                onChange={(value) => applyAccountDates(dateTarget, dateRange.from, value)}
                placeholder="To"
              />
            </div>
            <DesignTicketFilterField label="Sort by" compact>
              <DesignTicketSelect
                compact
                value={sortField}
                onChange={setSortField}
                options={CRM_ACCOUNT_SORT_FIELDS.map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Order" compact>
              <DesignTicketSelect
                compact
                value={sortDir}
                onChange={setSortDir}
                options={CRM_ACCOUNT_SORT_DIRS.map((opt) => ({
                  value: opt.value,
                  label: opt.label,
                }))}
              />
            </DesignTicketFilterField>
          </DesignTicketFilterBar>
        </div>

        <div ref={tableRef} className="min-w-0">
          {selectedIds.size > 0 ? (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mx-3 mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/5 px-2.5 py-1.5 sm:mx-4 lg:mx-5"
            >
              <span className="text-xs font-medium">
                {selectedIds.size} {selectedIds.size === 1 ? "account" : "accounts"} selected
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1 text-xs"
                onClick={() => setTransferOpen(true)}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Transfer selected
              </Button>
              {isAdmin ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={openBulkStage}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Update stage
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => setSelectedIds(new Set())}
              >
                Clear
              </Button>
            </motion.div>
          ) : null}
          {rows.length === 0 ? (
            <div className="px-3 sm:px-4 lg:px-5">
              <EmptyState
                title="No CRM accounts yet"
                description="Create your first CRM customer account to start onboarding."
                actionLabel="+ Add account"
                onAction={openCreate}
              />
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-3 sm:px-4 lg:px-5">
              <EmptyState
                title="No matches"
                description="Try another filter, clear filters, or adjust your search."
                actionLabel="Clear filters"
                onAction={clearFilters}
              />
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="bg-card [&_tbody_tr]:bg-card [&_thead]:bg-card"
            >
              <DataTable
                key={sortBy}
                flush
                data={filtered}
                initialSortKey={tableSort.key}
                initialSortDir={tableSort.dir}
                getRowId={(r) => r.id}
                getRowClassName={(r) =>
                  isCrmAccountInRenewalWindow(r)
                    ? "border-amber-500/50 bg-amber-500/[0.07] dark:bg-amber-500/10"
                    : undefined
                }
                selection={{
                  selectedIds,
                  onToggle: toggleSelection,
                  onToggleAll: toggleSelectionAll,
                }}
                hideSearch
                searchQuery={tableSearch}
                onSearchQueryChange={setTableSearch}
                searchKeys={[
                  "name",
                  "userId",
                  "city",
                  "contact",
                  "email",
                  "companyType",
                  "salesManagerName",
                  "supportManager1",
                  "supportManager2",
                ]}
                pageSize={15}
                density="compact"
                onRowClick={(r) =>
                  void navigate({
                    to: "/crm/accounts/$accountId",
                    params: { accountId: r.id },
                  })
                }
                columns={[
                  {
                    key: "name",
                    header: "Account",
                    sortable: true,
                    render: (r) => {
                      const location = [r.city?.trim(), r.region?.trim()]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <div className="min-w-[10rem]">
                          <div className="font-medium">
                            <a
                              href={`/crm/accounts/${r.id}`}
                              className="hover:underline"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {r.name}
                            </a>
                          </div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {r.userId?.trim() || "—"}
                          </div>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            <span>{location || "—"}</span>
                            {r.companyType ? (
                              <span className="text-muted-foreground/80"> · {r.companyType}</span>
                            ) : null}
                          </div>
                          {crmRenewalWindowLabel(r) ? (
                            <div className="mt-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                              {crmRenewalWindowLabel(r)}
                            </div>
                          ) : null}
                        </div>
                      );
                    },
                  },
                  {
                    key: "subscribedModules",
                    header: "Modules",
                    className: "min-w-[11.5rem]",
                    render: (r) => <CrmAccountModulesCell modules={r.subscribedModules} />,
                  },
                  {
                    key: "usersPurchased",
                    header: "Users",
                    sortable: true,
                    render: (r) => (
                      <span className="tabular-nums text-xs">{r.usersPurchased ?? "—"}</span>
                    ),
                  },
                  {
                    key: "supportManager1",
                    header: "Support 1",
                    sortable: true,
                    render: (r) => twoLinePersonName(r.supportManager1),
                  },
                  {
                    key: "supportManager2",
                    header: "Support 2",
                    sortable: true,
                    render: (r) => twoLinePersonName(r.supportManager2),
                  },
                  {
                    key: "salesManagerName",
                    header: "Sales Manager",
                    sortable: true,
                    render: (r) => twoLinePersonName(r.salesManagerName),
                  },
                  {
                    key: "startDate",
                    header: "Dates",
                    sortable: true,
                    render: (r) => (
                      <div className="text-xs tabular-nums text-muted-foreground">
                        <div className="whitespace-nowrap">{formatDateDmy(r.startDate)}</div>
                        <div className="whitespace-nowrap">{formatDateDmy(r.endDate)}</div>
                      </div>
                    ),
                  },
                  {
                    key: "lastEngagedAt",
                    header: "Last engaged",
                    sortable: true,
                    render: (r) => (
                      <div className="min-w-[5.5rem] text-xs">
                        <div className="font-medium tabular-nums text-foreground">
                          {formatCrmLastEngaged(r.lastEngaged)}
                        </div>
                        {r.lastEngaged ? (
                          <div className="text-[10px] text-muted-foreground">
                            {formatCrmLastEngagedKind(r.lastEngaged)}
                          </div>
                        ) : null}
                      </div>
                    ),
                  },
                  {
                    key: "progress",
                    header: "Progress",
                    sortable: true,
                    render: (r) => (
                      <div className="flex items-center gap-2">
                        <ProgressBar value={r.progress} className="w-20" />
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {r.progress}%
                        </span>
                      </div>
                    ),
                  },
                  {
                    key: "stage",
                    header: "Stage",
                    sortable: true,
                    render: (r) => (
                      <CrmAccountStageSelect
                        companyId={r.id}
                        stage={r.stage}
                        who={currentUser?.name}
                        compact
                      />
                    ),
                  },
                  {
                    key: "status",
                    header: "Status",
                    sortable: true,
                    render: (r) =>
                      isAdmin ? (
                        <CrmAccountStatusSelect
                          companyId={r.id}
                          status={r.status}
                          who={currentUser?.name}
                          compact
                        />
                      ) : (
                        <Pill tone={accountStatusTone(r.status)}>
                          {crmAccountStatusLabel(r.status)}
                        </Pill>
                      ),
                  },
                ]}
                actions={(r) => (
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    {isCrmAccountInRenewalWindow(r) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenewAccount(r);
                        }}
                      >
                        Renew
                      </Button>
                    ) : null}
                    <CrmAccountGoLiveActions
                      variant="icon"
                      companyId={r.id}
                      accountName={r.name}
                      accountStatus={r.status}
                      who={currentUser?.name}
                      onOpenGoLiveTab={() =>
                        void navigate({
                          to: "/crm/accounts/$accountId",
                          params: { accountId: r.id },
                          search: { tab: "golive" },
                        })
                      }
                      onEdit={() => openEdit(r)}
                      onCreateQuery={() =>
                        void navigate({
                          to: "/crm/accounts/$accountId",
                          params: { accountId: r.id },
                          search: { tab: "queries" },
                        })
                      }
                      onDelete={() => {
                        setDeleting(r);
                        setDeleteOpen(true);
                      }}
                    />
                  </div>
                )}
              />
            </motion.div>
          )}
        </div>
      </div>
      </motion.div>
      ) : (
        <motion.div
          key="analysis"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <CrmAccountAnalysis rows={rows} />
        </motion.div>
      )}
      </AnimatePresence>

      <CrmAccountWhatsappSyncModal
        open={whatsappSyncOpen}
        onOpenChange={setWhatsappSyncOpen}
        accounts={rows}
      />

      <CrmAccountRenewDialog
        account={renewAccount}
        open={Boolean(renewAccount)}
        onOpenChange={(open) => {
          if (!open) setRenewAccount(null);
        }}
      />

      <EntityFormModal
        open={modalOpen}
        onOpenChange={(open) => {
          setModalOpen(open);
          if (!open) {
            setEditing(null);
            setSelectedModules([]);
          }
        }}
        title={editing ? "Edit CRM account" : "Add CRM account"}
        submitLabel={editing ? "Save changes" : "Create account"}
        onSubmit={onSubmit}
        contentClassName="sm:max-w-3xl"
      >
        <CrmAccountFormFields
          form={form}
          showModulePicker={!editing}
          portalApiKeyRequired={!editing}
          allowRenewalInstallments={
            editing ? crmAccountHasRenewalCycle(editing.paymentCycleBaseline) : false
          }
          selectedModules={selectedModules}
          onSelectedModulesChange={setSelectedModules}
        />
      </EntityFormModal>

      <CrmAccountBulkUploadModal open={bulkOpen} onOpenChange={setBulkOpen} />
      <CrmAccountBulkUploadModal
        open={bulkUpdateOpen}
        onOpenChange={setBulkUpdateOpen}
        updatesOnly
      />
      <CrmAccountClientTransferModal
        open={transferOpen}
        onOpenChange={setTransferOpen}
        scopedAccounts={filtered}
        selectedAccountIds={selectedIds}
        onTransferred={() => setSelectedIds(new Set())}
      />

      <Dialog open={bulkStageOpen} onOpenChange={setBulkStageOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              Update stage ({selectedIds.size} {selectedIds.size === 1 ? "account" : "accounts"})
            </DialogTitle>
          </DialogHeader>
          <DesignTicketFilterField label="Implementation stage">
            <DesignTicketSelect
              value={bulkStage}
              onChange={(v) => setBulkStage(v as CrmImplementationStage)}
              options={stageOptions}
            />
          </DesignTicketFilterField>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkStageOpen(false)}>
              Cancel
            </Button>
            <Button onClick={runBulkStageUpdate}>Update stage</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <CrmAccountDateBulkUploadModal open={dateBulkOpen} onOpenChange={setDateBulkOpen} />
      <CrmAccountApiKeyBulkUploadModal open={apiKeyBulkOpen} onOpenChange={setApiKeyBulkOpen} />
      <CrmAccountExportModal
        open={exportOpen}
        onOpenChange={setExportOpen}
        rows={exportRows}
        exportContext={exportContext}
      />

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete CRM account?"
        description={
          deleting
            ? `This will remove ${deleting.name} and its onboarding checklist data.`
            : "This account will be removed."
        }
        confirmLabel="Delete account"
        onConfirm={confirmDelete}
      />
    </PageWrap>
  );
}
