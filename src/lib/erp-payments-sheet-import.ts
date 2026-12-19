import * as XLSX from "xlsx";

import { normalizeCompanyName, parseCommercialPaymentStatus } from "@/lib/company-sheet-import";
import { isEmptyImportDateValue, normalizeImportDate } from "@/lib/project-sheet-import";
import type { Company, Project } from "@/types";
import type { CompanyPaymentStatus } from "@/types/company";

export const ERP_PAYMENTS_SHEET_HEADERS = [
  "Client",
  "Project name",
  "Email Id",
  "Quant",
  "Price per project",
  "Deal value",
  "Deal value with GST",
  "Start date",
  "End date",
  "Fully paid/Partially paid",
  "Remarks",
] as const;

type Header = (typeof ERP_PAYMENTS_SHEET_HEADERS)[number];

const HEADER_ALIASES: Record<Header, string[]> = {
  Client: ["client", "clientname", "company", "companyname", "name"],
  "Project name": ["projectname", "project", "projecttitle"],
  "Email Id": ["emailid", "email", "emailaddress", "mail"],
  Quant: ["quant", "quantity", "qty", "users", "userspurchased"],
  "Price per project": ["priceperproject", "priceperproje", "unitprice", "price"],
  "Deal value": ["dealvalue", "dealvalu", "deal", "dealsize", "totaldealvalue"],
  "Deal value with GST": ["dealvaluewithgst", "dealvaluewithg", "amountwithgst", "dealwithgst"],
  "Start date": ["startdate", "startdat", "start"],
  "End date": ["enddate", "enddat", "expiry", "renewaldate"],
  "Fully paid/Partially paid": [
    "fullypaidpartiallypaid",
    "fullypaidpartiallypai",
    "paymentstatus",
    "paidstatus",
    "status",
  ],
  Remarks: ["remarks", "remark", "notes", "note"],
};

export type ErpPaymentsSheetRawRow = {
  rowNumber: number;
  client: string;
  projectName: string;
  email: string;
  quantity: number | null;
  pricePerProject: number | null;
  dealValue: number | null;
  dealValueWithGst: number | null;
  startDate: string | null;
  endDate: string | null;
  paymentStatus: CompanyPaymentStatus | null;
  remarks: string;
  parseErrors: string[];
};

export type ErpPaymentsSheetPlanRow = ErpPaymentsSheetRawRow & {
  companyId?: string;
  companyName?: string;
  projectId?: string;
  matchedProjectName?: string;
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

export function downloadErpPaymentsSheetTemplate() {
  const sheet = XLSX.utils.json_to_sheet(
    [
      {
        Client: "Aashritha Properties Pvt Ltd",
        "Project name": "Aashritha",
        "Email Id": "accounts@example.com",
        Quant: 1,
        "Price per project": 500000,
        "Deal value": 500000,
        "Deal value with GST": 590000,
        "Start date": "31-Mar-2026",
        "End date": "30-Mar-2027",
        "Fully paid/Partially paid": "Partially paid",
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
  const book = XLSX.read(buffer, { type: "array", cellDates: true });
  const sheet = book.Sheets[book.SheetNames[0] ?? ""];
  if (!sheet) throw new Error("The file has no sheet");
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "", raw: false });
  if (json.length === 0) throw new Error("No data rows found. Check the headers and try again.");
  const mapped = mapHeaders(Object.keys(json[0] ?? {}));
  if (!mapped.Client) {
    throw new Error(`Missing Client column. Expected: ${ERP_PAYMENTS_SHEET_HEADERS.join(", ")}`);
  }

  return json.map((row, index) => {
    const read = (header: Header) => cellStr(mapped[header] ? row[mapped[header]!] : "");
    const parseErrors: string[] = [];
    const client = read("Client");
    const statusRaw = read("Fully paid/Partially paid");
    const paymentStatus = statusRaw ? parseCommercialPaymentStatus(statusRaw) : null;
    if (statusRaw && !paymentStatus) {
      parseErrors.push(`Unknown payment status “${statusRaw}”`);
    }
    const startRaw = mapped["Start date"] ? row[mapped["Start date"]!] : "";
    const endRaw = mapped["End date"] ? row[mapped["End date"]!] : "";
    const startDate = isEmptyImportDateValue(startRaw) ? null : normalizeImportDate(startRaw);
    const endDate = isEmptyImportDateValue(endRaw) ? null : normalizeImportDate(endRaw);
    if (!isEmptyImportDateValue(startRaw) && !startDate) parseErrors.push("Start date is not a valid date");
    if (!isEmptyImportDateValue(endRaw) && !endDate) parseErrors.push("End date is not a valid date");

    return {
      rowNumber: index + 2,
      client,
      projectName: read("Project name"),
      email: read("Email Id"),
      quantity: parseNumber(mapped.Quant ? row[mapped.Quant] : ""),
      pricePerProject: parseNumber(mapped["Price per project"] ? row[mapped["Price per project"]!] : ""),
      dealValue: parseNumber(mapped["Deal value"] ? row[mapped["Deal value"]!] : ""),
      dealValueWithGst: parseNumber(mapped["Deal value with GST"] ? row[mapped["Deal value with GST"]!] : ""),
      startDate,
      endDate,
      paymentStatus,
      remarks: read("Remarks"),
      parseErrors: client ? parseErrors : ["Client is required", ...parseErrors],
    };
  });
}

function findCompanies(client: string, email: string, companies: Company[]) {
  const name = normalizeCompanyName(client);
  const byName = companies.filter((company) => normalizeCompanyName(company.name) === name);
  if (byName.length > 0) return byName;
  const mail = email.trim().toLowerCase();
  if (!mail) return [];
  return companies.filter((company) => company.email.trim().toLowerCase() === mail);
}

function findProjects(projectName: string, companyId: string, projects: Project[]) {
  const owned = projects.filter((project) => project.companyId === companyId);
  const name = normalizeCompanyName(projectName);
  if (!name) return owned.length === 1 ? owned : [];
  const exact = owned.filter((project) => normalizeCompanyName(project.name) === name);
  if (exact.length > 0) return exact;
  return owned.filter((project) => normalizeCompanyName(project.name).includes(name) || name.includes(normalizeCompanyName(project.name)));
}

export function buildErpPaymentsSheetPlan(
  rawRows: ErpPaymentsSheetRawRow[],
  companies: Company[],
  projects: Project[],
  picks: ErpPaymentsPickOverrides,
): ErpPaymentsSheetPlan {
  const rows = rawRows.map((raw) => {
    const pick = picks[raw.rowNumber];
    if (pick?.skip) return { ...raw, action: "skip" as const, reason: "Skipped" };
    if (raw.parseErrors.length > 0) {
      return { ...raw, action: "error" as const, reason: raw.parseErrors.join(" · ") };
    }

    const companyMatches = pick?.companyId
      ? companies.filter((company) => company.id === pick.companyId)
      : findCompanies(raw.client, raw.email, companies);
    if (companyMatches.length !== 1) {
      return {
        ...raw,
        action: "pick" as const,
        reason: companyMatches.length === 0 ? "Company not found" : "More than one company matches",
      };
    }
    const company = companyMatches[0]!;
    const projectMatches = pick?.projectId
      ? projects.filter((project) => project.id === pick.projectId && project.companyId === company.id)
      : findProjects(raw.projectName, company.id, projects);
    if (raw.projectName && projectMatches.length !== 1) {
      return {
        ...raw,
        companyId: company.id,
        companyName: company.name,
        action: "pick" as const,
        reason: projectMatches.length === 0 ? "Project not found" : "More than one project matches",
      };
    }
    const project = projectMatches[0];
    return {
      ...raw,
      companyId: company.id,
      companyName: company.name,
      projectId: project?.id,
      matchedProjectName: project?.name,
      action: "update" as const,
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

export function payableDeal(row: Pick<ErpPaymentsSheetRawRow, "dealValue" | "dealValueWithGst" | "quantity" | "pricePerProject">) {
  if (row.dealValueWithGst != null) return row.dealValueWithGst;
  if (row.dealValue != null) return row.dealValue;
  if (row.quantity != null && row.pricePerProject != null) return row.quantity * row.pricePerProject;
  return null;
}
