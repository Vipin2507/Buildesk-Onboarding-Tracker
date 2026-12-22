import { z } from "zod";

import { COMPANY_PAYMENT_STATUSES } from "@/types/company";

export const ERP_PAYMENT_STATUS_TABS = [
  "all",
  "overdue",
  "due_this_week",
  "due_this_month",
  "upcoming",
  "fully_paid",
  "pending",
  "partially_paid",
  "na",
] as const;

export type ErpPaymentStatusTabId = (typeof ERP_PAYMENT_STATUS_TABS)[number];

export const ERP_PAYMENT_COLLECTION_BANDS = ["under_50", "50_to_90", "over_90"] as const;
export const ERP_PAYMENT_DATE_TARGETS = ["all", "next_due", "start", "renewal"] as const;
export const ERP_PAYMENT_SORT_FIELDS = [
  "companyName",
  "dealSize",
  "paymentReceived",
  "pendingAmount",
  "paymentStatus",
  "nextDueDate",
  "overdueAmount",
  "collectionPercent",
] as const;

export type ErpPaymentSortField = (typeof ERP_PAYMENT_SORT_FIELDS)[number];

export const erpPaymentsSearchSchema = z.object({
  status: z.enum(ERP_PAYMENT_STATUS_TABS).optional(),
  search: z.string().optional(),
  city: z.string().optional(),
  csm: z.string().optional(),
  salesAgent: z.string().optional(),
  onboardingManager: z.string().optional(),
  supportManager1: z.string().optional(),
  supportManager2: z.string().optional(),
  commercialStatus: z.string().optional(),
  collection: z.enum(ERP_PAYMENT_COLLECTION_BANDS).optional(),
  dateTarget: z.enum(ERP_PAYMENT_DATE_TARGETS).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  sortBy: z.enum(ERP_PAYMENT_SORT_FIELDS).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});

export type ErpPaymentsSearch = z.infer<typeof erpPaymentsSearchSchema>;

export function parseErpPaymentStatusTab(
  value: string | undefined,
): ErpPaymentStatusTabId {
  if (value && (ERP_PAYMENT_STATUS_TABS as readonly string[]).includes(value)) {
    return value as ErpPaymentStatusTabId;
  }
  return "all";
}

/** Legacy commercial status pills → tab ids. */
export function legacyStatusToTab(
  status: (typeof COMPANY_PAYMENT_STATUSES)[number] | "all" | undefined,
): ErpPaymentStatusTabId {
  if (!status || status === "all") return "all";
  if (status === "Fully paid") return "fully_paid";
  if (status === "Pending") return "pending";
  if (status === "NA") return "na";
  if (status === "Partially paid" || status === "Part payment subscription") {
    return "partially_paid";
  }
  return "all";
}
