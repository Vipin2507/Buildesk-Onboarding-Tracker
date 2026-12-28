import * as XLSX from "xlsx";

import { normalizeCompanyName } from "@/lib/company-sheet-import";
import { roundMoney } from "@/lib/crm-account-commercial";
import { isEmptyImportDateValue, normalizeImportDate } from "@/lib/project-sheet-import";
import type { Company, Project } from "@/types";

export const ERP_PAYMENTS_SHEET_HEADERS = [
  "Company Name",
  "Renewal/New",
  "Start date",
  "End date",
  "Amount without GST",
  "Amount with GST",
  "Paid amount",
  "Pending amount",
  "Next due/Renewal",
  "Remarks",
] as const;

type Header = (typeof ERP_PAYMENTS_SHEET_HEADERS)[number];

const HEADER_ALIASES: Record<Header, string[]> = {
  "Company Name": ["companyname", "company", "client", "clientname", "name"],
  "Renewal/New": ["renewalnew", "renewalornew", "renewal", "newrenewal", "dealtype"],
  "Start date": ["startdate", "startdat", "start"],
  "End date": ["enddate", "enddat", "expiry"],
  "Amount without GST": [
    "amountwithoutgst",
    "dealvalue",
    "dealvalu",
    "deal",
    "dealsize",
    "totaldealvalue",
    "taxable",
    "taxableamount",
  ],
  "Amount with GST": [
    "amountwithgst",
    "dealvaluewithgst",
    "dealvaluewithg",
    "dealwithgst",
    "gstamount",
  ],
  "Paid amount": ["paidamount", "paid", "amountpaid", "paymentreceived", "received"],
  "Pending amount": [
    "pendingamount",
    "pending",
    "remainingamount",
    "remaining",
    "balancedue",
    "balance",
  ],
  "Next due/Renewal": [
    "nextduerenewal",
    "nextdue",
    "nextrenewal",
    "duedate",
    "renewaldate",
    "nextpayment",
    "nextpaymentdue",
  ],
  Remarks: ["remarks", "remark", "notes", "note"],
};

export const ERP_PAYMENTS_SHEET_INSTALLMENT_NOTE = "Imported from payments sheet";

export type ErpPaymentsSheetRawRow = {
  rowNumber: number;
  client: string;
  renewalOrNew: string;
  startDate: string | null;
  endDate: string | null;
  dealValue: number | null;
  dealValueWithGst: number | null;
  paidAmount: number | null;
  pendingAmount: number | null;
  dueDates: string[];
  remarks: string;
  parseErrors: string[];
};

export type ErpPaymentsCombinedDeal = {
  dealValue: number | null;
  dealValueWithGst: number | null;
  paidAmount: number;
  pendingAmount: number;
  startDate: string | null;
  endDate: string | null;
  years: number;
  multiYear: boolean;
  dueDates: string[];
  renewalDate: string | null;
  nextDueDate: string | null;
  annualDealWithGst: number;
  annualPaidAmount: number;
  annualPendingAmount: number;
  renewalOrNew: string;
  remarks: string;
};

export type ErpPaymentsSheetPlanRow = ErpPaymentsSheetRawRow & {
  companyId?: string;
  companyName?: string;
  projectCount?: number;
  years?: number;
  multiYear?: boolean;
  projectDealWithGst?: number | null;
  projectPaidAmount?: number | null;
  projectPendingAmount?: number | null;
  nextDueDate?: string | null;
  renewalDate?: string | null;
  action: "update" | "pick" | "skip" | "error";
  reason?: string;
};

export type ErpPaymentsSheetPlan = {
  rows: ErpPaymentsSheetPlanRow[];
  summary: { update: number; pick: number; skip: number; error: number };
};

export type ErpPaymentsPickOverrides = Record<number, { companyId?: string; projectId?: string; skip?: boolean }>;

function normKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function cellStr(value: unknown) {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value).trim();
}

function parseNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const raw = String(value).replace(/,/g, "").replace(/[^\d.-]/g, "").trim();
  if (!raw || raw === "-" || raw === ".") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function mapHeaders(keys: string[]) {
  const mapped: Partial<Record<Header, string>> = {};
  const normalized = keys.map((key) => ({ raw: key, key: normKey(key) }));
  for (const header of ERP_PAYMENTS_SHEET_HEADERS) {
    const aliases = [normKey(header), ...HEADER_ALIASES[header]];
    const hit =
      normalized.find((item) => aliases.some((alias) => item.key === alias)) ??
      normalized.find((item) =>
        aliases.some((alias) => alias.length >= 8 && (item.key.startsWith(alias) || alias.startsWith(item.key))),
      );
    if (hit) mapped[header] = hit.raw;
  }
  return mapped;
}

function parseYmd(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function addDaysYmd(value: string, days: number) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Contract length in whole years. 30-09-2026 to 29-09-2031 is 5 years. */
export function contractYearCount(startDate: string | null, endDate: string | null) {
  if (!startDate || !endDate) return 1;
  const start = parseYmd(startDate);
  const endExclusive = parseYmd(addDaysYmd(endDate, 1));
  if (!start || !endExclusive) return 1;
  if (endDate < startDate) return 1;
  let years = endExclusive.y - start.y;
  if (endExclusive.m < start.m || (endExclusive.m === start.m && endExclusive.d < start.d)) {
    years -= 1;
  }
  return Math.max(1, years);
}

export function splitEqually(total: number, parts: number): number[] {
  if (parts <= 0) return [];
  const paise = Math.round(roundMoney(total) * 100);
  const base = Math.trunc(paise / parts);
  const remainder = paise - base * parts;
  return Array.from({ length: parts }, (_, index) => (base + (index < remainder ? 1 : 0)) / 100);
}

export function parseSheetDueDates(value: unknown): { dates: string[]; invalid: boolean } {
  if (isEmptyImportDateValue(value)) return { dates: [], invalid: false };
  if (value instanceof Date || typeof value === "number") {
    const date = normalizeImportDate(value);
    return date ? { dates: [date], invalid: false } : { dates: [], invalid: true };
  }
  const raw = cellStr(value);
  if (!raw) return { dates: [], invalid: false };
  const whole = normalizeImportDate(raw);
  if (whole && !/[,;\n|]/.test(raw)) return { dates: [whole], invalid: false };
  const parts = raw.split(/[,;\n|]+/).map((part) => part.trim()).filter(Boolean);
  const dates: string[] = [];
  let invalid = false;
  for (const part of parts) {
    if (isEmptyImportDateValue(part)) continue;
    const date = normalizeImportDate(part);
    if (date) dates.push(date);
    else invalid = true;
  }
  return { dates: [...new Set(dates)].sort(), invalid: invalid && dates.length === 0 };
}

function settledPaidAndPending(
  dealWithGst: number | null,
  paidAmount: number | null,
  pendingAmount: number | null,
) {
  const deal = dealWithGst ?? 0;
  const paid = paidAmount ?? (pendingAmount != null ? Math.max(0, deal - pendingAmount) : 0);
  const pending = pendingAmount ?? Math.max(0, deal - paid);
  return { paid: roundMoney(paid), pending: roundMoney(pending) };
}

export function combineErpPaymentsSheetRows(rows: ErpPaymentsSheetRawRow[]): ErpPaymentsCombinedDeal {
  const dealValue = rows.reduce<number | null>((sum, row) => {
    if (row.dealValue == null) return sum;
    return (sum ?? 0) + row.dealValue;
  }, null);
  const dealValueWithGst = rows.reduce<number | null>((sum, row) => {
    if (row.dealValueWithGst == null) return sum;
    return (sum ?? 0) + row.dealValueWithGst;
  }, null);
  const gstDeal = dealValueWithGst ?? dealValue;
  const paidAmount = rows.reduce((sum, row) => {
    return sum + settledPaidAndPending(row.dealValueWithGst ?? row.dealValue, row.paidAmount, row.pendingAmount).paid;
  }, 0);
  const pendingAmount = rows.reduce((sum, row) => {
    return (
      sum + settledPaidAndPending(row.dealValueWithGst ?? row.dealValue, row.paidAmount, row.pendingAmount).pending
    );
  }, 0);
  const startDate = rows.map((row) => row.startDate).filter((value): value is string => Boolean(value)).sort()[0] ?? null;
  const endDate =
    rows
      .map((row) => row.endDate)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1) ?? null;
  const years = contractYearCount(startDate, endDate);
  const multiYear = years > 1;
  const dueDates = [...new Set(rows.flatMap((row) => row.dueDates))].sort();
  const annualDealWithGst = gstDeal != null ? roundMoney(gstDeal / years) : 0;
  const annualPaidAmount = roundMoney(paidAmount / years);
  const annualPendingAmount = roundMoney(pendingAmount / years);
  const today = new Date().toISOString().slice(0, 10);
  const renewalDate = multiYear ? null : (dueDates[0] ?? endDate);
  const nextDueDate = multiYear
    ? (dueDates.find((date) => date >= today) ?? dueDates.at(-1) ?? null)
    : renewalDate;
  return {
    dealValue,
    dealValueWithGst: gstDeal,
    paidAmount: roundMoney(paidAmount),
    pendingAmount: roundMoney(pendingAmount),
    startDate,
    endDate,
    years,
    multiYear,
    dueDates,
    renewalDate,
    nextDueDate,
    annualDealWithGst,
    annualPaidAmount,
    annualPendingAmount,
    renewalOrNew: rows.map((row) => row.renewalOrNew).find(Boolean) ?? "",
    remarks: [...new Set(rows.map((row) => row.remarks).filter(Boolean))].join(" · "),
  };
}

export function projectSharesForDeal(deal: ErpPaymentsCombinedDeal, projectCount: number) {
  const parts = Math.max(1, projectCount);
  return {
    deal: splitEqually(deal.annualDealWithGst, parts),
    paid: splitEqually(deal.annualPaidAmount, parts),
    pending: splitEqually(deal.annualPendingAmount, parts),
  };
}

export function downloadErpPaymentsSheetTemplate() {
  const sheet = XLSX.utils.json_to_sheet(
    [
      {
        "Company Name": "Aashritha Properties Pvt Ltd",
        "Renewal/New": "New",
        "Start date": "31-03-2026",
        "End date": "30-03-2027",
        "Amount without GST": 500000,
        "Amount with GST": 590000,
        "Paid amount": 295000,
        "Pending amount": 295000,
        "Next due/Renewal": "31-03-2027",
        Remarks: "",
      },
    ],
    { header: [...ERP_PAYMENTS_SHEET_HEADERS] },
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "ERP Payments");
  XLSX.writeFile(book, "erp-payments-bulk-template.xlsx");
}

export async function parseErpPaymentsSheetFile(file: File): Promise<ErpPaymentsSheetRawRow[]> {
  const buffer = await file.arrayBuffer();
  // Keep Excel date cells as serial numbers. Formatted text can arrive as M/D/YYYY
  // and would be read as day/month.
  const book = XLSX.read(buffer, { type: "array", cellDates: false });
  const sheet = book.Sheets[book.SheetNames[0] ?? ""];
  if (!sheet) throw new Error("The file has no sheet");
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: true });
  if (json.length === 0) throw new Error("No data rows found. Check the headers and try again.");
  const mapped = mapHeaders(Object.keys(json[0] ?? {}));
  if (!mapped["Company Name"]) {
    throw new Error(`Missing Company Name column. Expected: ${ERP_PAYMENTS_SHEET_HEADERS.join(", ")}`);
  }

  return json.map((row, index) => {
    const read = (header: Header) => cellStr(mapped[header] ? row[mapped[header]!] : "");
    const parseErrors: string[] = [];
    const client = read("Company Name");
    const startRaw = mapped["Start date"] ? row[mapped["Start date"]!] : "";
    const endRaw = mapped["End date"] ? row[mapped["End date"]!] : "";
    const dueRaw = mapped["Next due/Renewal"] ? row[mapped["Next due/Renewal"]!] : "";
    const startDate = isEmptyImportDateValue(startRaw) ? null : normalizeImportDate(startRaw);
    const endDate = isEmptyImportDateValue(endRaw) ? null : normalizeImportDate(endRaw);
    const due = parseSheetDueDates(dueRaw);
    if (!isEmptyImportDateValue(startRaw) && !startDate) parseErrors.push("Start date is not a valid date");
    if (!isEmptyImportDateValue(endRaw) && !endDate) parseErrors.push("End date is not a valid date");
    if (due.invalid) parseErrors.push("Next due/Renewal is not a valid date");

    return {
      rowNumber: index + 2,
      client,
      renewalOrNew: read("Renewal/New"),
      startDate,
      endDate,
      dealValue: parseNumber(mapped["Amount without GST"] ? row[mapped["Amount without GST"]!] : ""),
      dealValueWithGst: parseNumber(mapped["Amount with GST"] ? row[mapped["Amount with GST"]!] : ""),
      paidAmount: parseNumber(mapped["Paid amount"] ? row[mapped["Paid amount"]!] : ""),
      pendingAmount: parseNumber(mapped["Pending amount"] ? row[mapped["Pending amount"]!] : ""),
      dueDates: due.dates,
      remarks: read("Remarks"),
      parseErrors: client ? parseErrors : ["Company Name is required", ...parseErrors],
    };
  });
}

function findCompanies(client: string, companies: Company[]) {
  const name = normalizeCompanyName(client);
  return companies.filter((company) => normalizeCompanyName(company.name) === name);
}

export function buildErpPaymentsSheetPlan(
  rawRows: ErpPaymentsSheetRawRow[],
  companies: Company[],
  projects: Project[],
  picks: ErpPaymentsPickOverrides,
): ErpPaymentsSheetPlan {
  const matched = rawRows.map((raw) => {
    const pick = picks[raw.rowNumber];
    if (pick?.skip) return { ...raw, action: "skip" as const, reason: "Skipped" };
    if (raw.parseErrors.length > 0) {
      return { ...raw, action: "error" as const, reason: raw.parseErrors.join(" · ") };
    }

    const companyMatches = pick?.companyId
      ? companies.filter((company) => company.id === pick.companyId)
      : findCompanies(raw.client, companies);
    if (companyMatches.length !== 1) {
      return {
        ...raw,
        action: "pick" as const,
        reason: companyMatches.length === 0 ? "Company not found" : "More than one company matches",
      };
    }
    const company = companyMatches[0]!;
    return {
      ...raw,
      companyId: company.id,
      companyName: company.name,
      action: "update" as const,
    };
  });

  const grouped = new Map<string, typeof matched>();
  for (const row of matched) {
    if (row.action !== "update" || !row.companyId) continue;
    const list = grouped.get(row.companyId) ?? [];
    list.push(row);
    grouped.set(row.companyId, list);
  }

  const rows = matched.map((row) => {
    if (row.action !== "update" || !row.companyId) return row;
    const companyRows = grouped.get(row.companyId) ?? [row];
    const combined = combineErpPaymentsSheetRows(companyRows);
    const projectCount = projects.filter((project) => project.companyId === row.companyId).length;
    const shares = projectSharesForDeal(combined, projectCount);
    return {
      ...row,
      projectCount,
      years: combined.years,
      multiYear: combined.multiYear,
      projectDealWithGst: shares.deal[0] ?? 0,
      projectPaidAmount: shares.paid[0] ?? 0,
      projectPendingAmount: shares.pending[0] ?? 0,
      nextDueDate: combined.nextDueDate,
      renewalDate: combined.renewalDate,
    };
  });

  return {
    rows,
    summary: {
      update: rows.filter((row) => row.action === "update").length,
      pick: rows.filter((row) => row.action === "pick").length,
      skip: rows.filter((row) => row.action === "skip").length,
      error: rows.filter((row) => row.action === "error").length,
    },
  };
}

/** Annual GST deal after year division, before the per-project split. */
export function payableDeal(row: Pick<ErpPaymentsSheetPlanRow, "dealValue" | "dealValueWithGst" | "startDate" | "endDate">) {
  const gst = row.dealValueWithGst ?? row.dealValue;
  if (gst == null) return null;
  return roundMoney(gst / contractYearCount(row.startDate, row.endDate));
}
