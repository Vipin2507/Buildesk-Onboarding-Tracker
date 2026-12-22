import { Building2, ChevronRight, FolderKanban } from "lucide-react";

import { cn, formatDate, formatInr } from "@/lib/utils";
import type { CompanyPaymentStatus } from "@/types";

export function erpPayStatusClass(status: CompanyPaymentStatus | string) {
  if (status === "Fully paid") return "erp-pay-status is-paid";
  if (status === "Pending") return "erp-pay-status is-pending";
  if (status === "Partially paid" || status === "Part payment subscription") {
    return "erp-pay-status is-partial";
  }
  return "erp-pay-status is-na";
}

export function ErpPayKind({ kind }: { kind: "company" | "project" }) {
  const Icon = kind === "company" ? Building2 : FolderKanban;
  return (
    <span className={cn("erp-pay-kind", kind === "company" ? "is-company" : "is-project")}>
      <Icon className="h-3 w-3" aria-hidden />
      {kind === "company" ? "Company" : "Project"}
    </span>
  );
}

export function ErpPayChevron({ open }: { open: boolean }) {
  return (
    <span className={cn("erp-pay-chevron", open && "is-open")} aria-hidden>
      <ChevronRight className="h-4 w-4" />
    </span>
  );
}

export function erpPayVisibleCity(city?: string) {
  const value = city?.trim() ?? "";
  if (!value || value === "—" || value === "-" || value === "–") return "";
  return value;
}

export function ErpPayCollectedBar({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="erp-pay-collected">
      <div className={cn("erp-pay-bar", clamped >= 100 && "is-full")} aria-hidden>
        <span style={{ width: `${clamped}%` }} />
      </div>
      <div className="erp-pay-pct">{clamped}%</div>
    </div>
  );
}

export function ErpPayNextDue({
  overdueAmount,
  nextDueDate,
  nextDueAmount,
}: {
  overdueAmount: number;
  nextDueDate?: string;
  nextDueAmount?: number;
}) {
  if (overdueAmount > 0) {
    return (
      <div>
        <span className="erp-pay-overdue">Overdue {formatInr(overdueAmount)}</span>
        {nextDueDate ? <div className="erp-pay-pct">Next {formatDate(nextDueDate)}</div> : null}
      </div>
    );
  }
  if (!nextDueDate) return <span className="erp-pay-zero">—</span>;
  return (
    <div>
      <div className="tabular-nums">{formatDate(nextDueDate)}</div>
      {nextDueAmount != null ? <div className="erp-pay-pct">{formatInr(nextDueAmount)}</div> : null}
    </div>
  );
}

export function ErpPayAmount({ value, mutedZero = false }: { value: number; mutedZero?: boolean }) {
  return (
    <span className={cn("tabular-nums", mutedZero && value === 0 && "erp-pay-zero")}>{formatInr(value)}</span>
  );
}
