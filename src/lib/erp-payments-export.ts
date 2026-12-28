import * as XLSX from "xlsx";

import type { ErpCompanyPaymentListItem, ErpProjectPaymentListItem } from "@/types/company-payment";

const HEADERS = [
  "Company name",
  "Project name",
  "City",
  "Modules",
  "Deal value",
  "Received",
  "Pending",
  "Collection %",
  "Payment status",
  "Next due date",
  "Next due amount",
  "Overdue amount",
  "Payment entries",
] as const;

function dmy(value?: string | null) {
  if (!value) return "";
  const iso = value.slice(0, 10);
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : value;
}

function paymentRow(
  company: ErpCompanyPaymentListItem,
  project?: ErpProjectPaymentListItem,
): Record<(typeof HEADERS)[number], string | number> {
  const source = project ?? company;
  return {
    "Company name": company.companyName,
    "Project name": project?.projectName ?? "",
    City: project?.city || company.city || "",
    Modules: (company.modules ?? []).join(", "),
    "Deal value": source.dealSize,
    Received: source.paymentReceived,
    Pending: source.pendingAmount,
    "Collection %": source.collectionPercent,
    "Payment status": source.paymentStatus,
    "Next due date": dmy(source.nextDueDate),
    "Next due amount": source.nextDueAmount ?? "",
    "Overdue amount": source.overdueAmount,
    "Payment entries": source.transactionCount,
  };
}

export function buildErpPaymentsExportRows(rows: ErpCompanyPaymentListItem[]) {
  const sheetRows: Record<(typeof HEADERS)[number], string | number>[] = [];
  for (const company of rows) {
    const projects = company.projects ?? [];
    if (projects.length === 0) {
      sheetRows.push(paymentRow(company));
      continue;
    }
    for (const project of projects) sheetRows.push(paymentRow(company, project));
  }
  return sheetRows;
}

export function downloadErpPaymentsExcel(rows: ErpCompanyPaymentListItem[], filename?: string) {
  const sheetRows = buildErpPaymentsExportRows(rows);
  const sheet = XLSX.utils.json_to_sheet(sheetRows, { header: [...HEADERS] });
  sheet["!cols"] = [
    { wch: 28 },
    { wch: 28 },
    { wch: 16 },
    { wch: 28 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 16 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
  ];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "ERP Payments");
  XLSX.writeFile(book, filename ?? `erp-payments-${new Date().toISOString().slice(0, 10)}.xlsx`);
  return sheetRows.length;
}
