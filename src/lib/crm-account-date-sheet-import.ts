import * as XLSX from "xlsx";

import { normalizeManagerName } from "@/lib/crm-account-sheet-import";
import { normalizeImportDate } from "@/lib/project-sheet-import";
import type { CrmAccount } from "@/types/crm-account";

export const CRM_ACCOUNT_DATE_IMPORT_HEADERS = [
  "Account",
  "User Id",
  "Start Date",
  "End Date",
  "User Count",
] as const;

type DateImportHeader = (typeof CRM_ACCOUNT_DATE_IMPORT_HEADERS)[number];

const HEADER_ALIASES: Record<DateImportHeader, string[]> = {
  Account: ["account", "accountname", "clientname", "company", "companyname", "name"],
  "User Id": ["userid", "clientid", "clinetid", "accountid", "client"],
  "Start Date": ["startdate", "start", "fromdate"],
  "End Date": ["enddate", "end", "todate", "expiry"],
  "User Count": ["usercount", "users", "userspurchased", "userpurchased", "licences", "licenses", "seats"],
};

export type CrmAccountDateImportRawRow = {
  rowNumber: number;
  serialNo: string;
  accountName: string;
  clientId: string;
  usersRaw: string;
  usersPurchased: number | null;
  startDateRaw: string;
  endDateRaw: string;
  startDate: string | null;
  endDate: string | null;
  parseErrors: string[];
};

export type CrmAccountDateImportPlanRow = {
  rowNumber: number;
  key: string;
  accountName: string;
  clientId: string;
  usersPurchased: number | null;
  startDate: string | null;
  endDate: string | null;
  action: "update" | "skip" | "error" | "not_found";
  existingId?: string;
  existingName?: string;
  previousUsers?: number;
  previousStartDate?: string;
  previousEndDate?: string;
  applyUsers?: number;
  applyStartDate?: string;
  applyEndDate?: string;
  message: string;
};

export type CrmAccountDateImportPlan = {
  rows: CrmAccountDateImportPlanRow[];
  summary: {
    update: number;
    skip: number;
    error: number;
    notFound: number;
  };
};

function normKey(value: string) {
  return value.toLowerCase().replace(/[\s_\-./]+/g, "");
}

function cellStr(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value).trim();
}

function parseNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const cleaned = String(value).replace(/[,\s₹$]/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function mapHeaders(keys: string[]) {
  const mapped: Partial<Record<DateImportHeader, string>> = {};
  const normalized = keys.map((k) => ({ raw: k, key: normKey(k) }));

  for (const header of CRM_ACCOUNT_DATE_IMPORT_HEADERS) {
    const aliases = new Set([normKey(header), ...HEADER_ALIASES[header]]);
    const hit = normalized.find((k) => aliases.has(k.key));
    if (hit) mapped[header] = hit.raw;
  }

  return mapped;
}

function matchAccountByClientId(accounts: CrmAccount[], clientId: string) {
  const needle = normalizeManagerName(clientId);
  if (!needle) return undefined;

  const compact = (s: string) => s.replace(/\s+/g, "");
  const hits = accounts.filter((a) => {
    const uid = a.userId?.trim();
    if (!uid) return false;
    const normalized = normalizeManagerName(uid);
    return normalized === needle || compact(normalized) === compact(needle);
  });

  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return hits[0];

  return undefined;
}

function matchAccountByName(accounts: CrmAccount[], accountName: string) {
  const needle = normalizeManagerName(accountName);
  if (!needle) return undefined;
  const hits = accounts.filter((account) => normalizeManagerName(account.name) === needle);
  if (hits.length === 1) return hits[0];
  return undefined;
}

function findHeaderRow(matrix: unknown[][]) {
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const keys = (matrix[i] ?? []).map((cell) => normKey(cellStr(cell)));
    const hasStart = keys.some((key) => HEADER_ALIASES["Start Date"].includes(key) || key === "startdate");
    const hasId = keys.some(
      (key) =>
        HEADER_ALIASES["User Id"].includes(key) ||
        HEADER_ALIASES.Account.includes(key) ||
        key === "userid" ||
        key === "account",
    );
    if (hasStart && hasId) return i;
  }
  return -1;
}

export function downloadCrmAccountDateImportTemplate() {
  const sample = [
    {
      Account: "MAHAKAL PROPERTIES",
      "User Id": "126681",
      "Start Date": "2022-11-25",
      "End Date": "2027-11-25",
      "User Count": 5,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample, {
    header: [...CRM_ACCOUNT_DATE_IMPORT_HEADERS],
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Dates");
  XLSX.writeFile(wb, "crm_account_dates_update_template.xlsx");
}

export async function parseCrmAccountDateImportFile(file: File): Promise<CrmAccountDateImportRawRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: false });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error("Spreadsheet has no sheets");
  const sheet = wb.Sheets[sheetName];
  if (!sheet) throw new Error("Spreadsheet is empty");

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
  });
  const headerIndex = findHeaderRow(matrix);
  if (headerIndex < 0) {
    throw new Error(
      `Missing required columns. Expected headers: ${CRM_ACCOUNT_DATE_IMPORT_HEADERS.join(", ")}`,
    );
  }

  const headers = (matrix[headerIndex] ?? []).map((cell) => cellStr(cell));
  const mapped = mapHeaders(headers);
  if (!mapped["User Id"] && !mapped.Account) {
    throw new Error(
      `Missing required column: User Id or Account. Expected headers: ${CRM_ACCOUNT_DATE_IMPORT_HEADERS.join(", ")}`,
    );
  }

  const rows: CrmAccountDateImportRawRow[] = [];
  for (let i = headerIndex + 1; i < matrix.length; i++) {
    const line = matrix[i] ?? [];
    const cell = (header: DateImportHeader) => {
      const name = mapped[header];
      if (!name) return "";
      const index = headers.indexOf(name);
      return index >= 0 ? line[index] : "";
    };
    const accountName = cellStr(cell("Account"));
    const clientId = cellStr(cell("User Id"));
    const usersCell = cell("User Count");
    const usersRaw = cellStr(usersCell);
    const usersPurchased = parseNumber(usersCell);
    const startRaw = cell("Start Date");
    const endRaw = cell("End Date");
    if (!accountName && !clientId && !usersRaw && !cellStr(startRaw) && !cellStr(endRaw)) continue;

    const startDate = normalizeImportDate(startRaw);
    const endDate = normalizeImportDate(endRaw);
    const parseErrors: string[] = [];

    if (!clientId.trim() && !accountName.trim()) parseErrors.push("User Id or Account is required");
    if (!usersRaw && !cellStr(startRaw) && !cellStr(endRaw)) {
      parseErrors.push("At least one of User Count, Start Date, or End Date is required");
    }
    if (usersRaw && usersPurchased == null) parseErrors.push(`Invalid User Count: ${usersRaw}`);
    if (cellStr(startRaw) && !startDate) parseErrors.push(`Invalid Start Date: ${cellStr(startRaw)}`);
    if (cellStr(endRaw) && !endDate) parseErrors.push(`Invalid End Date: ${cellStr(endRaw)}`);

    rows.push({
      rowNumber: i + 1,
      serialNo: "",
      accountName,
      clientId,
      usersRaw,
      usersPurchased,
      startDateRaw: cellStr(startRaw),
      endDateRaw: cellStr(endRaw),
      startDate,
      endDate,
      parseErrors,
    });
  }

  if (rows.length === 0) throw new Error("No data rows found — check headers and content");
  return rows;
}

export function buildCrmAccountDateImportPlan(
  rawRows: CrmAccountDateImportRawRow[],
  accounts: CrmAccount[],
): CrmAccountDateImportPlan {
  const rows: CrmAccountDateImportPlanRow[] = [];
  let update = 0;
  let skip = 0;
  let error = 0;
  let notFound = 0;

  for (const raw of rawRows) {
    const key = `row-${raw.rowNumber}`;

    if (raw.parseErrors.length > 0) {
      error += 1;
      rows.push({
        rowNumber: raw.rowNumber,
        key,
        accountName: raw.accountName,
        clientId: raw.clientId,
        usersPurchased: raw.usersPurchased,
        startDate: raw.startDate,
        endDate: raw.endDate,
        action: "error",
        message: raw.parseErrors.join("; "),
      });
      continue;
    }

    if (!raw.clientId.trim() && !raw.accountName.trim()) {
      skip += 1;
      rows.push({
        rowNumber: raw.rowNumber,
        key,
        accountName: "",
        clientId: "",
        usersPurchased: null,
        startDate: null,
        endDate: null,
        action: "skip",
        message: "Empty row skipped",
      });
      continue;
    }

    const existing =
      (raw.clientId.trim() ? matchAccountByClientId(accounts, raw.clientId) : undefined) ??
      (raw.accountName.trim() ? matchAccountByName(accounts, raw.accountName) : undefined);
    if (!existing) {
      notFound += 1;
      rows.push({
        rowNumber: raw.rowNumber,
        key,
        accountName: raw.accountName,
        clientId: raw.clientId,
        usersPurchased: raw.usersPurchased,
        startDate: raw.startDate,
        endDate: raw.endDate,
        action: "not_found",
        message: raw.clientId
          ? `No account found with User Id “${raw.clientId}”`
          : `No account found named “${raw.accountName}”`,
      });
      continue;
    }

    const nextUsers =
      raw.usersPurchased != null ? Math.max(0, Math.round(raw.usersPurchased)) : null;
    const willChangeUsers =
      nextUsers != null && nextUsers !== (existing.usersPurchased ?? undefined);
    const willChangeStart = Boolean(raw.startDate && raw.startDate !== (existing.startDate ?? ""));
    const willChangeEnd = Boolean(raw.endDate && raw.endDate !== (existing.endDate ?? ""));

    if (!willChangeUsers && !willChangeStart && !willChangeEnd) {
      skip += 1;
      rows.push({
        rowNumber: raw.rowNumber,
        key,
        accountName: raw.accountName,
        clientId: raw.clientId,
        usersPurchased: nextUsers,
        startDate: raw.startDate,
        endDate: raw.endDate,
        action: "skip",
        existingId: existing.id,
        existingName: existing.name,
        previousUsers: existing.usersPurchased,
        previousStartDate: existing.startDate,
        previousEndDate: existing.endDate,
        message: "Users and dates already match — skipped",
      });
      continue;
    }

    update += 1;
    const notes: string[] = [`Update ${existing.name}`];
    if (willChangeUsers && nextUsers != null) {
      notes.push(`Users ${existing.usersPurchased ?? "—"} → ${nextUsers}`);
    }
    if (willChangeStart && raw.startDate) notes.push(`Start → ${raw.startDate}`);
    if (willChangeEnd && raw.endDate) notes.push(`End → ${raw.endDate}`);

    rows.push({
      rowNumber: raw.rowNumber,
      key,
      accountName: raw.accountName,
      clientId: raw.clientId,
      usersPurchased: nextUsers,
      startDate: raw.startDate,
      endDate: raw.endDate,
      action: "update",
      existingId: existing.id,
      existingName: existing.name,
      previousUsers: existing.usersPurchased,
      previousStartDate: existing.startDate,
      previousEndDate: existing.endDate,
      applyUsers: willChangeUsers ? (nextUsers ?? undefined) : undefined,
      applyStartDate: willChangeStart ? (raw.startDate ?? undefined) : undefined,
      applyEndDate: willChangeEnd ? (raw.endDate ?? undefined) : undefined,
      message: notes.join(" · "),
    });
  }

  return {
    rows,
    summary: { update, skip, error, notFound },
  };
}
