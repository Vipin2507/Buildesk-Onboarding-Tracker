import * as XLSX from "xlsx";

import { crmAccountStatusLabel } from "@/lib/crm-account-status";

export type CrmUsageExportRow = {
  name: string;
  userId: string;
  startDate: string;
  status: string;
  city: string;
  salesManagerName: string;
  supportManager1: string;
  supportManager2: string;
  licensedUsers: number;
  activeUsers: number;
  leads: number;
  followups: number;
  bookings: number;
  siteVisits: number;
  calls: number;
  tag: string;
  focus: string;
  savedDays: number;
  expectedDays: number;
  connected: boolean;
};

export type CrmUsageExportColumnId =
  | "name"
  | "userId"
  | "startDate"
  | "status"
  | "city"
  | "sales"
  | "support1"
  | "support2"
  | "licensedUsers"
  | "activeUsers"
  | "leads"
  | "followups"
  | "bookings"
  | "siteVisits"
  | "calls"
  | "tag"
  | "focus"
  | "savedDays"
  | "connected";

export const CRM_USAGE_EXPORT_COLUMNS: { id: CrmUsageExportColumnId; label: string }[] = [
  { id: "name", label: "Account" },
  { id: "userId", label: "User ID" },
  { id: "startDate", label: "Onboarding date" },
  { id: "status", label: "Status" },
  { id: "city", label: "City" },
  { id: "sales", label: "Sales manager" },
  { id: "support1", label: "Support 1" },
  { id: "support2", label: "Support 2" },
  { id: "licensedUsers", label: "Licensed users" },
  { id: "activeUsers", label: "Active users" },
  { id: "leads", label: "Leads" },
  { id: "followups", label: "Follow-ups" },
  { id: "bookings", label: "Bookings" },
  { id: "siteVisits", label: "Site visits" },
  { id: "calls", label: "Calls" },
  { id: "tag", label: "Usage status" },
  { id: "focus", label: "Customer success" },
  { id: "savedDays", label: "Days saved" },
  { id: "connected", label: "Connected" },
];

export const CRM_USAGE_EXPORT_DEFAULT_COLUMN_IDS = CRM_USAGE_EXPORT_COLUMNS.map((column) => column.id);

const SEARCH_KEYS = [
  "name",
  "userId",
  "salesManagerName",
  "supportManager1",
  "supportManager2",
  "city",
  "tag",
  "focus",
] as const;

export function filterCrmUsageExportRows<T extends CrmUsageExportRow>(rows: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) =>
    SEARCH_KEYS.some((key) => String(row[key] ?? "").toLowerCase().includes(q)),
  );
}

function metric(value: number) {
  return value < 0 ? "" : value;
}

function columnValue(row: CrmUsageExportRow, id: CrmUsageExportColumnId): string | number {
  switch (id) {
    case "name":
      return row.name;
    case "userId":
      return row.userId;
    case "startDate":
      return row.startDate;
    case "status":
      return crmAccountStatusLabel(row.status);
    case "city":
      return row.city;
    case "sales":
      return row.salesManagerName;
    case "support1":
      return row.supportManager1;
    case "support2":
      return row.supportManager2;
    case "licensedUsers":
      return row.licensedUsers || 0;
    case "activeUsers":
      return metric(row.activeUsers);
    case "leads":
      return metric(row.leads);
    case "followups":
      return metric(row.followups);
    case "bookings":
      return metric(row.bookings);
    case "siteVisits":
      return metric(row.siteVisits);
    case "calls":
      return metric(row.calls);
    case "tag":
      return row.tag;
    case "focus":
      return row.focus;
    case "savedDays":
      return `${row.savedDays}/${row.expectedDays}`;
    case "connected":
      return row.connected ? "Yes" : "No";
    default:
      return "";
  }
}

export function downloadCrmUsageExport(
  rows: CrmUsageExportRow[],
  selectedColumnIds: CrmUsageExportColumnId[],
  range: { from: string; to: string },
) {
  const columns = CRM_USAGE_EXPORT_COLUMNS.filter((column) => selectedColumnIds.includes(column.id));
  if (!columns.length) throw new Error("Select at least one column to export.");
  const headers = columns.map((column) => column.label);
  const sheetRows = rows.map((row) => {
    const out: Record<string, string | number> = {};
    for (const column of columns) out[column.label] = columnValue(row, column.id);
    return out;
  });
  const sheet = XLSX.utils.json_to_sheet(sheetRows, { header: headers });
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "CRM Usage");
  XLSX.writeFile(book, `crm_usage_${range.from}_${range.to}.xlsx`);
}
