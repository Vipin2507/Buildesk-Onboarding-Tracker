import { z } from "zod";

import type { PaymentListFilterStatus } from "@/lib/crm-payment-allocation";

export const CRM_PAYMENT_STATUS_TAB_IDS = [
  "all",
  "overdue",
  "due_this_week",
  "due_this_month",
  "due_in_45_days",
  "due_in_90_days",
  "upcoming",
  "upcoming_renewal",
  "fully_paid",
  "renewal",
  "suspended",
  "suspend_and_close",
  "inactive",
] as const;

export type CrmPaymentStatusTabId = (typeof CRM_PAYMENT_STATUS_TAB_IDS)[number];

const CRM_PAYMENT_STATUS_TAB_SET = new Set<string>(CRM_PAYMENT_STATUS_TAB_IDS);

/** Legacy Sales/Customer Lost → Suspend and Close; All lost → Inactive. */
function normalizePaymentStatusTab(value: unknown): CrmPaymentStatusTabId | undefined {
  if (typeof value !== "string") return undefined;
  if (value === "sales_lost" || value === "customer_lost") {
    return "suspend_and_close";
  }
  if (value === "lost") return "inactive";
  if (CRM_PAYMENT_STATUS_TAB_SET.has(value)) {
    return value as CrmPaymentStatusTabId;
  }
  return undefined;
}

function normalizePaymentStatusFilter(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const keys = parseCrmPaymentStatusTabs(value);
  return keys.length > 0 ? keys.join(",") : undefined;
}

export const CRM_PAYMENT_SCENARIOS = ["installment", "renewal"] as const;
export const CRM_PAYMENT_COLLECTION_BANDS = ["under_50", "50_to_90", "over_90"] as const;
export const CRM_PAYMENT_VIEWS = ["ledger", "analysis", "seats"] as const;

export const CRM_PAYMENT_SORT_FIELDS = [
  "accountName",
  "supportManager1",
  "supportManager2",
  "salesManager",
  "totalDealValue",
  "renewalCount",
  "lifetimeValue",
  "paymentReceived",
  "pendingAmount",
  "nextDueDate",
  "renewalDate",
  "overdueAmount",
  "collectionPercent",
  "paymentStatus",
] as const;

export type CrmPaymentSortField = (typeof CRM_PAYMENT_SORT_FIELDS)[number];

export const crmPaymentsSearchSchema = z.object({
  status: z.preprocess(normalizePaymentStatusFilter, z.string().optional()),
  view: z.enum(CRM_PAYMENT_VIEWS).optional(),
  scenario: z.enum(CRM_PAYMENT_SCENARIOS).optional(),
  collection: z.enum(CRM_PAYMENT_COLLECTION_BANDS).optional(),
  salesManager: z.string().optional(),
  supportManager1: z.string().optional(),
  supportManager2: z.string().optional(),
  dueDateFrom: z.string().optional(),
  dueDateTo: z.string().optional(),
  installmentFrom: z.string().optional(),
  installmentTo: z.string().optional(),
  renewalFrom: z.string().optional(),
  renewalTo: z.string().optional(),
  startFrom: z.string().optional(),
  startTo: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  sortBy: z.enum(CRM_PAYMENT_SORT_FIELDS).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});

export type CrmPaymentsSearch = z.infer<typeof crmPaymentsSearchSchema>;

export function parseCrmPaymentStatusTabs(value: unknown): CrmPaymentStatusTabId[] {
  if (typeof value !== "string" || !value.trim() || value.trim() === "all") return [];
  const keys: CrmPaymentStatusTabId[] = [];
  for (const part of value.split(",")) {
    const key = normalizePaymentStatusTab(part.trim());
    if (!key || key === "all" || keys.includes(key)) continue;
    keys.push(key);
  }
  return keys;
}

export function serializeCrmPaymentStatusTabs(keys: readonly string[]): string | undefined {
  const normalized = parseCrmPaymentStatusTabs(keys.join(","));
  return normalized.length > 0 ? normalized.join(",") : undefined;
}

export function parseCrmPaymentStatusTab(value: unknown): CrmPaymentStatusTabId {
  const keys = parseCrmPaymentStatusTabs(value);
  return keys.length === 1 ? keys[0]! : "all";
}

export function crmPaymentsSearchToApiFilters(search: CrmPaymentsSearch) {
  const statuses = parseCrmPaymentStatusTabs(search.status);
  return {
    status: (statuses.length > 0 ? statuses.join(",") : "all") as PaymentListFilterStatus,
    salesManagerName: search.salesManager,
    supportManager1: search.supportManager1,
    supportManager2: search.supportManager2,
    dueDateFrom: search.dueDateFrom,
    dueDateTo: search.dueDateTo,
    installmentFrom: search.installmentFrom,
    installmentTo: search.installmentTo,
    renewalFrom: search.renewalFrom,
    renewalTo: search.renewalTo,
    startFrom: search.startFrom,
    startTo: search.startTo,
    scenario: search.scenario,
    collection: search.collection,
    search: search.search,
    page: search.page ?? 1,
    pageSize: search.pageSize ?? 15,
    sortBy: search.sortBy,
    sortDir: search.sortDir,
  };
}
