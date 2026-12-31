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

export type ErpPaymentsSheetKind = "legacy" | "detailed";
export type ErpPaymentsCycleKind = "new" | "renewed" | "not_renewed" | "unknown";
export type ErpPaymentsRowRole = "company" | "project" | "company-total";

export type ErpPaymentsSheetRawRow = {
  rowNumber: number;
  client: string;
  projectName: string | null;
  renewalOrNew: string;
  startDate: string | null;
  endDate: string | null;
  dealValue: number | null;
  dealValueWithGst: number | null;
  paidAmount: number | null;
  pendingAmount: number | null;
  dueDates: string[];
  dueAmounts: number[];
  nextDueAmount: number | null;
  remarks: string;
  parseErrors: string[];
  sheetKind: ErpPaymentsSheetKind;
  cycle: ErpPaymentsCycleKind;
  fyPreviousReceived: number | null;
  fyCurrentReceived: number | null;
  paymentComplete: boolean;
  subscription: string;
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
  projectId?: string;
  projectCount?: number;
  describedProjectCount?: number;
  years?: number;
  multiYear?: boolean;
  projectDealWithGst?: number | null;
  projectPaidAmount?: number | null;
  projectPendingAmount?: number | null;
  nextDueDate?: string | null;
  renewalDate?: string | null;
  role?: ErpPaymentsRowRole;
  action: "update" | "pick" | "skip" | "error";
  reason?: string;
};

export type ErpPaymentsSheetPlan = {
  rows: ErpPaymentsSheetPlanRow[];
  summary: { update: number; pick: number; skip: number; error: number };
};

export type ErpPaymentsPickOverrides = Record<number, { companyId?: string; projectId?: string; skip?: boolean }>;

export function indianFyLabels(today = new Date()) {
  const year = today.getFullYear();
  const startYear = today.getMonth() >= 3 ? year : year - 1;
  const label = (fyStart: number) =>
    `${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`;
  return {
    previous: label(startYear - 1),
    current: label(startYear),
    currentStart: `${startYear}-04-01`,
    currentEnd: `${startYear + 1}-03-31`,
  };
}

export function splitCompanyProjectLabel(value: string) {
  const raw = value.trim();
  const slash = raw.indexOf("/");
  if (slash < 0) return { company: raw, project: null as string | null };
  const company = raw.slice(0, slash).trim();
  const project = raw.slice(slash + 1).trim();
  return { company: company || raw, project: project || null };
}

function fyHeaderLabel(header: string) {
  const match = header.match(/(\d{2})\s*[-/]\s*(\d{2})/);
  return match ? `${match[1]}-${match[2]}` : null;
}

function isDetailedPaymentsSheet(keys: string[]) {
  const normalized = keys.map((key) => normKey(key));
  const hasCompany = normalized.some((key) => key === "company" || key === "companyname");
  const hasDeal = normalized.some((key) => key === "deal" || key === "dealvalue");
  const hasFy = keys.some((key) => Boolean(fyHeaderLabel(key)));
  const hasNextDue = normalized.some((key) => key.includes("nextdue"));
  return hasCompany && hasDeal && (hasFy || hasNextDue);
}

function currentCycleAmounts(input: {
  deal: number | null;
  pending: number | null;
  fyPrevious: number | null;
  fyCurrent: number | null;
}) {
  const previousHas = input.fyPrevious != null;
  const currentHas = input.fyCurrent != null;
  const cycle: ErpPaymentsCycleKind = !previousHas && currentHas
    ? "new"
    : previousHas && currentHas
      ? "renewed"
      : previousHas && !currentHas
        ? "not_renewed"
        : "unknown";
  const deal = input.deal ?? 0;
  const pending =
    input.pending ??
    (currentHas ? Math.max(0, deal - (input.fyCurrent ?? 0)) : previousHas ? Math.max(0, deal - (input.fyPrevious ?? 0)) : deal);
  const paid = currentHas
    ? (input.fyCurrent ?? 0)
    : Math.max(0, roundMoney(deal - pending));
  return {
    cycle,
    paid: roundMoney(paid),
    pending: roundMoney(pending),
    paymentComplete: pending <= 0.009,
    renewalOrNew: cycle === "new" ? "New" : cycle === "renewed" ? "Renewal" : cycle === "not_renewed" ? "Not renewed" : "",
  };
}

function detailedHeaderMap(keys: string[]) {
  const fy = indianFyLabels();
  const mapped: {
    company?: string;
    deal?: string;
    pending?: string;
    payment?: string;
    nextDueDate?: string;
    nextDueAmount?: string;
    modules?: string;
    subscription?: string;
    fyPrevious?: string;
    fyCurrent?: string;
  } = {};
  for (const key of keys) {
    const normalized = normKey(key);
    const year = fyHeaderLabel(key);
    if (year === fy.previous) mapped.fyPrevious = key;
    else if (year === fy.current) mapped.fyCurrent = key;
    else if (!mapped.company && (normalized === "company" || normalized === "companyname")) mapped.company = key;
    else if (!mapped.deal && (normalized === "deal" || normalized === "dealvalue")) mapped.deal = key;
    else if (!mapped.pending && (normalized === "pending" || normalized === "pendingamount")) mapped.pending = key;
    else if (!mapped.nextDueAmount && (normalized === "nextdueamount" || normalized === "dueamount")) {
      mapped.nextDueAmount = key;
    } else if (
      !mapped.nextDueDate &&
      (normalized === "nextduedate" || normalized === "nextdue" || normalized === "renewaldate")
    ) {
      mapped.nextDueDate = key;
    } else if (
      !mapped.payment &&
      (normalized === "payment" ||
        normalized === "paymentstatus" ||
        normalized === "status" ||
        normalized.startsWith("payment"))
    ) {
      mapped.payment = key;
    } else if (!mapped.modules && normalized === "modules") mapped.modules = key;
    else if (!mapped.subscription && (normalized.startsWith("subscrip") || normalized === "subscription")) {
      mapped.subscription = key;
    }
  }
  return mapped;
}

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
  return { dates: [...new Set(dates)], invalid: invalid && dates.length === 0 };
}

function looksLikeGroupedAmount(raw: string) {
  const compact = raw.replace(/\s/g, "");
  return /^-?\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(compact);
}

/** Split comma-separated due amounts. Keeps Indian/Western grouped numbers as one amount. */
export function parseSheetDueAmounts(value: unknown): { amounts: number[]; invalid: boolean } {
  if (value == null || value === "") return { amounts: [], invalid: false };
  if (typeof value === "number" && Number.isFinite(value)) return { amounts: [value], invalid: false };
  const raw = cellStr(value);
  if (!raw) return { amounts: [], invalid: false };

  const listParts = /[;\n|]/.test(raw)
    ? raw.split(/[;\n|]+/)
    : /,\s/.test(raw)
      ? raw.split(/,\s+/)
      : looksLikeGroupedAmount(raw) || !raw.includes(",")
        ? [raw]
        : raw.split(",");

  const amounts: number[] = [];
  let invalid = false;
  for (const part of listParts.map((item) => item.trim()).filter(Boolean)) {
    const amount = parseNumber(part);
    if (amount == null) invalid = true;
    else amounts.push(roundMoney(amount));
  }
  return { amounts, invalid: invalid || (raw.length > 0 && amounts.length === 0) };
}

export function pairDueSchedule(dates: string[], amounts: number[]) {
  if (dates.length === 0) return { dates: [], amounts };
  const pairs = dates.map((date, index) => ({
    date,
    amount: amounts[index] ?? (amounts.length === 1 ? amounts[0]! : null),
  }));
  pairs.sort((left, right) => left.date.localeCompare(right.date));
  return {
    dates: pairs.map((pair) => pair.date),
    amounts: pairs.every((pair) => pair.amount != null)
      ? pairs.map((pair) => pair.amount!)
      : amounts.length === 1
        ? pairs.map(() => amounts[0]!)
        : amounts,
  };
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
  const keys = Object.keys(json[0] ?? {});
  if (isDetailedPaymentsSheet(keys)) return parseDetailedPaymentsRows(json);

  const mapped = mapHeaders(keys);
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
    const schedule = pairDueSchedule(due.dates, []);
    if (!isEmptyImportDateValue(startRaw) && !startDate) parseErrors.push("Start date is not a valid date");
    if (!isEmptyImportDateValue(endRaw) && !endDate) parseErrors.push("End date is not a valid date");
    if (due.invalid) parseErrors.push("Next due/Renewal is not a valid date");

    return {
      rowNumber: index + 2,
      client,
      projectName: null,
      renewalOrNew: read("Renewal/New"),
      startDate,
      endDate,
      dealValue: parseNumber(mapped["Amount without GST"] ? row[mapped["Amount without GST"]!] : ""),
      dealValueWithGst: parseNumber(mapped["Amount with GST"] ? row[mapped["Amount with GST"]!] : ""),
      paidAmount: parseNumber(mapped["Paid amount"] ? row[mapped["Paid amount"]!] : ""),
      pendingAmount: parseNumber(mapped["Pending amount"] ? row[mapped["Pending amount"]!] : ""),
      dueDates: schedule.dates,
      dueAmounts: [],
      nextDueAmount: null,
      remarks: read("Remarks"),
      parseErrors: client ? parseErrors : ["Company Name is required", ...parseErrors],
      sheetKind: "legacy" as const,
      cycle: "unknown" as const,
      fyPreviousReceived: null,
      fyCurrentReceived: null,
      paymentComplete: false,
      subscription: "",
    };
  });
}

function parseDetailedPaymentsRows(json: Record<string, unknown>[]): ErpPaymentsSheetRawRow[] {
  const mapped = detailedHeaderMap(Object.keys(json[0] ?? {}));
  if (!mapped.company) throw new Error("Missing Company column.");
  if (!mapped.deal) throw new Error("Missing Deal column.");
  const fy = indianFyLabels();

  return json.map((row, index) => {
    const parseErrors: string[] = [];
    const label = cellStr(mapped.company ? row[mapped.company] : "");
    const split = splitCompanyProjectLabel(label);
    const deal = parseNumber(mapped.deal ? row[mapped.deal] : "");
    const pending = parseNumber(mapped.pending ? row[mapped.pending] : "");
    const fyPrevious = parseNumber(mapped.fyPrevious ? row[mapped.fyPrevious] : "");
    const fyCurrent = parseNumber(mapped.fyCurrent ? row[mapped.fyCurrent] : "");
    const dueRaw = mapped.nextDueDate ? row[mapped.nextDueDate] : "";
    const due = parseSheetDueDates(dueRaw);
    const dueAmountRaw = mapped.nextDueAmount ? row[mapped.nextDueAmount] : "";
    const parsedAmounts = parseSheetDueAmounts(dueAmountRaw);
    const payment = cellStr(mapped.payment ? row[mapped.payment] : "");
    const subscription = cellStr(mapped.subscription ? row[mapped.subscription] : "");
    const amounts = currentCycleAmounts({ deal, pending, fyPrevious, fyCurrent });
    if (deal == null) parseErrors.push("Deal is required");
    if (due.invalid) parseErrors.push("Next due date is not a valid date");
    if (parsedAmounts.invalid) parseErrors.push("Next due amount is not a valid amount");
    if (
      due.dates.length > 0 &&
      parsedAmounts.amounts.length > 1 &&
      due.dates.length !== parsedAmounts.amounts.length
    ) {
      parseErrors.push("Next due amount count must match next due date count");
    }
    const schedule = pairDueSchedule(due.dates, parsedAmounts.amounts);
    const nextDue = schedule.dates[0] ?? null;
    const nextDueAmount = schedule.amounts[0] ?? parsedAmounts.amounts[0] ?? null;
    const startDate = amounts.cycle === "new" ? fy.currentStart : null;
    const endDate = amounts.paymentComplete ? nextDue : null;

    return {
      rowNumber: index + 2,
      client: split.company,
      projectName: split.project,
      renewalOrNew: amounts.renewalOrNew,
      startDate,
      endDate,
      dealValue: deal,
      dealValueWithGst: deal,
      paidAmount: amounts.paid,
      pendingAmount: amounts.pending,
      dueDates: schedule.dates,
      dueAmounts: schedule.amounts,
      nextDueAmount,
      remarks: [subscription, payment].filter(Boolean).join(" · "),
      parseErrors: split.company ? parseErrors : ["Company is required", ...parseErrors],
      sheetKind: "detailed" as const,
      cycle: amounts.cycle,
      fyPreviousReceived: fyPrevious,
      fyCurrentReceived: fyCurrent,
      paymentComplete: amounts.paymentComplete || /fully\s*paid/i.test(payment),
      subscription,
    };
  });
}

function findCompanies(client: string, companies: Company[]) {
  const name = normalizeCompanyName(client);
  return companies.filter((company) => normalizeCompanyName(company.name) === name);
}

function findProjects(companyId: string, projectName: string, projects: Project[]) {
  const key = normalizeCompanyName(projectName);
  const companyProjects = projects.filter((project) => project.companyId === companyId);
  const exact = companyProjects.filter((project) => normalizeCompanyName(project.name) === key);
  if (exact.length > 0) return exact;
  return companyProjects.filter((project) => {
    const name = normalizeCompanyName(project.name);
    return name.includes(key) || key.includes(name);
  });
}

export function buildErpPaymentsSheetPlan(
  rawRows: ErpPaymentsSheetRawRow[],
  companies: Company[],
  projects: Project[],
  picks: ErpPaymentsPickOverrides,
): ErpPaymentsSheetPlan {
  const companyMatched = rawRows.map((raw) => {
    const pick = picks[raw.rowNumber];
    if (pick?.skip) return { raw, company: null as Company | null, skip: true, error: null as string | null };
    if (raw.parseErrors.length > 0) {
      return { raw, company: null, skip: false, error: raw.parseErrors.join(" · ") };
    }
    const companyMatches = pick?.companyId
      ? companies.filter((company) => company.id === pick.companyId)
      : findCompanies(raw.client, companies);
    return {
      raw,
      company: companyMatches.length === 1 ? companyMatches[0]! : null,
      skip: false,
      error: companyMatches.length === 1
        ? null
        : companyMatches.length === 0
          ? "Company not found"
          : "More than one company matches",
    };
  });

  const companyIdsWithProjectRows = new Set(
    companyMatched
      .filter((item) => item.raw.sheetKind === "detailed" && item.raw.projectName && item.company)
      .map((item) => item.company!.id),
  );
  const sheetNamesWithProjectRows = new Set(
    rawRows
      .filter((row) => row.sheetKind === "detailed" && row.projectName)
      .map((row) => normalizeCompanyName(row.client)),
  );

  const matched = companyMatched.map(({ raw, company, skip, error }) => {
    const pick = picks[raw.rowNumber];
    if (skip) return { ...raw, action: "skip" as const, reason: "Skipped" };
    if (error && !company) {
      return {
        ...raw,
        action: raw.parseErrors.length > 0 ? ("error" as const) : ("pick" as const),
        reason: error,
      };
    }
    if (!company) {
      return { ...raw, action: "pick" as const, reason: "Company not found" };
    }
    const hasDescribedProjects =
      companyIdsWithProjectRows.has(company.id) ||
      sheetNamesWithProjectRows.has(normalizeCompanyName(raw.client));
    const role: ErpPaymentsRowRole = raw.projectName
      ? "project"
      : raw.sheetKind === "detailed" && hasDescribedProjects
        ? "company-total"
        : "company";
    if (role === "company-total") {
      const trackerCount = projects.filter((project) => project.companyId === company.id).length;
      const describedCount = rawRows.filter(
        (item) =>
          item.sheetKind === "detailed" &&
          item.projectName &&
          normalizeCompanyName(item.client) === normalizeCompanyName(raw.client),
      ).length;
      return {
        ...raw,
        companyId: company.id,
        companyName: company.name,
        role,
        projectCount: trackerCount,
        describedProjectCount: describedCount,
        action: "skip" as const,
        reason: `Company total — update ${describedCount} described ${describedCount === 1 ? "project" : "projects"} only`,
      };
    }
    if (role === "project" && raw.projectName) {
      const projectMatches = pick?.projectId
        ? projects.filter((project) => project.id === pick.projectId && project.companyId === company.id)
        : findProjects(company.id, raw.projectName, projects);
      if (projectMatches.length !== 1) {
        return {
          ...raw,
          companyId: company.id,
          companyName: company.name,
          role,
          action: "pick" as const,
          reason: projectMatches.length === 0 ? "Project not found" : "More than one project matches",
        };
      }
      return {
        ...raw,
        companyId: company.id,
        companyName: company.name,
        projectId: projectMatches[0]!.id,
        role,
        action: "update" as const,
      };
    }
    return {
      ...raw,
      companyId: company.id,
      companyName: company.name,
      role,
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
    if (row.sheetKind === "detailed") {
      const deal = row.dealValueWithGst ?? row.dealValue ?? 0;
      const describedProjectCount = (grouped.get(row.companyId) ?? []).filter(
        (item) => "projectId" in item && Boolean(item.projectId),
      ).length;
      return {
        ...row,
        projectCount: projects.filter((project) => project.companyId === row.companyId).length,
        describedProjectCount,
        years: 1,
        multiYear: false,
        projectDealWithGst: deal,
        projectPaidAmount: row.paidAmount ?? 0,
        projectPendingAmount: row.pendingAmount ?? 0,
        nextDueDate: row.dueDates[0] ?? null,
        renewalDate: row.paymentComplete ? (row.dueDates[0] ?? null) : null,
      };
    }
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

/** Tracker projects for companies whose sheet listed projects, excluding projects named on the sheet. */
export function leftoverProjectsAfterPaymentsImport(
  plan: ErpPaymentsSheetPlan,
  projects: Project[],
): Project[] {
  const describedCompanyIds = new Set(
    plan.rows.filter((row) => row.projectName && row.companyId).map((row) => row.companyId!),
  );
  const describedProjectIds = new Set(
    plan.rows.filter((row) => row.projectId).map((row) => row.projectId!),
  );
  const describedNamesByCompany = new Map<string, Set<string>>();
  for (const row of plan.rows) {
    if (!row.companyId || !row.projectName) continue;
    const names = describedNamesByCompany.get(row.companyId) ?? new Set<string>();
    names.add(normalizeCompanyName(row.projectName));
    describedNamesByCompany.set(row.companyId, names);
  }
  return projects.filter((project) => {
    if (!describedCompanyIds.has(project.companyId)) return false;
    if (describedProjectIds.has(project.id)) return false;
    const describedNames = describedNamesByCompany.get(project.companyId);
    if (describedNames?.has(normalizeCompanyName(project.name))) return false;
    return true;
  });
}

/** Annual GST deal after year division, before the per-project split. */
export function payableDeal(row: Pick<ErpPaymentsSheetPlanRow, "dealValue" | "dealValueWithGst" | "startDate" | "endDate">) {
  const gst = row.dealValueWithGst ?? row.dealValue;
  if (gst == null) return null;
  return roundMoney(gst / contractYearCount(row.startDate, row.endDate));
}
