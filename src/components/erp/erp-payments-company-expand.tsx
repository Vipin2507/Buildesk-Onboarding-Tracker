import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";

import { ErpProjectPaymentLedger } from "@/components/erp/erp-project-payment-ledger";
import { ProgressBar } from "@/components/progress-bar";
import { Badge } from "@/components/ui/badge";
import { cn, formatDate, formatInr } from "@/lib/utils";
import type { ErpCompanyPaymentListItem, ErpProjectPaymentListItem } from "@/types/company-payment";

const EASE = [0.22, 1, 0.36, 1] as const;

export const ERP_PAYMENTS_COL = {
  expand: "w-10",
  company: "min-w-[12rem]",
  deal: "w-[7.75rem]",
  received: "w-[7.75rem]",
  pending: "w-[7.75rem]",
  collected: "w-[8.75rem]",
  status: "w-[9rem]",
  due: "w-[10.5rem]",
} as const;

function statusClass(status: string) {
  if (status === "Fully paid") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
  if (status === "Pending") return "border-destructive/30 bg-destructive/10 text-destructive";
  if (status === "Partially paid" || status === "Part payment subscription") {
    return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400";
  }
  return "border-border bg-muted/50 text-muted-foreground";
}

function NextDueCell({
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
        <Badge variant="outline" className="rounded-md border-destructive/30 bg-destructive/10 px-1.5 py-0 text-[10px] text-destructive">
          Overdue {formatInr(overdueAmount)}
        </Badge>
        {nextDueDate ? (
          <div className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">Next {formatDate(nextDueDate)}</div>
        ) : null}
      </div>
    );
  }
  if (!nextDueDate) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <div className="text-xs">
      <div className="tabular-nums">{formatDate(nextDueDate)}</div>
      {nextDueAmount != null ? (
        <div className="text-[10px] tabular-nums text-muted-foreground">{formatInr(nextDueAmount)}</div>
      ) : null}
    </div>
  );
}

function CollectedCell({ percent }: { percent: number }) {
  return (
    <div className="min-w-0">
      <ProgressBar value={percent} />
      <div className="mt-0.5 text-[10px] tabular-nums text-muted-foreground">{percent}%</div>
    </div>
  );
}

function ProjectLedgerPanel({ project }: { project: ErpProjectPaymentListItem }) {
  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.28, ease: EASE }}
      className="overflow-hidden border-t border-border/70 bg-muted/20"
    >
      <ErpProjectPaymentLedger
        companyId={project.companyId}
        projectId={project.projectId}
        title={project.projectName}
      />
    </motion.div>
  );
}

function ProjectName({ project, city }: { project: ErpProjectPaymentListItem; city: string }) {
  return (
    <div className="min-w-0">
      <Link
        to="/projects/$projectId"
        params={{ projectId: project.projectId }}
        search={{ tab: "payments" }}
        className="block truncate text-sm font-medium text-primary hover:underline"
        onClick={(event) => event.stopPropagation()}
      >
        {project.projectName}
      </Link>
      {city ? <div className="truncate text-[11px] text-muted-foreground">{city}</div> : null}
    </div>
  );
}

function ProjectPaymentDesktopRow({ project }: { project: ErpProjectPaymentListItem }) {
  const [open, setOpen] = useState(false);
  const city = project.city.trim();

  return (
    <Fragment>
      <tr
        className="cursor-pointer border-t border-border/70 bg-card hover:bg-primary/[0.03]"
        onClick={() => setOpen((value) => !value)}
      >
        <td className={cn(ERP_PAYMENTS_COL.expand, "px-2.5 py-2 align-middle")}>
          <span className="inline-flex w-6 justify-center text-muted-foreground">
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </span>
        </td>
        <td className={cn(ERP_PAYMENTS_COL.company, "px-2.5 py-2 align-middle")}>
          <ProjectName project={project} city={city} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.deal, "whitespace-nowrap px-2.5 py-2 align-middle tabular-nums")}>
          {formatInr(project.dealSize)}
        </td>
        <td className={cn(ERP_PAYMENTS_COL.received, "whitespace-nowrap px-2.5 py-2 align-middle tabular-nums")}>
          {formatInr(project.paymentReceived)}
        </td>
        <td className={cn(ERP_PAYMENTS_COL.pending, "whitespace-nowrap px-2.5 py-2 align-middle font-medium tabular-nums")}>
          {formatInr(project.pendingAmount)}
        </td>
        <td className={cn(ERP_PAYMENTS_COL.collected, "px-2.5 py-2 align-middle")}>
          <CollectedCell percent={project.collectionPercent} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.status, "px-2.5 py-2 align-middle")}>
          <Badge variant="outline" className={cn("rounded-md px-1.5 py-0 text-[10px] font-medium", statusClass(project.paymentStatus))}>
            {project.paymentStatus}
          </Badge>
        </td>
        <td className={cn(ERP_PAYMENTS_COL.due, "px-2.5 py-2 align-middle")}>
          <NextDueCell
            overdueAmount={project.overdueAmount}
            nextDueDate={project.nextDueDate}
            nextDueAmount={project.nextDueAmount}
          />
        </td>
      </tr>
      <AnimatePresence initial={false}>
        {open ? (
          <tr>
            <td colSpan={8} className="p-0">
              <ProjectLedgerPanel project={project} />
            </td>
          </tr>
        ) : null}
      </AnimatePresence>
    </Fragment>
  );
}

function ProjectPaymentMobileCard({ project }: { project: ErpProjectPaymentListItem }) {
  const [open, setOpen] = useState(false);
  const city = project.city.trim();

  return (
    <div className="border-t border-border/70 bg-card">
      <button
        type="button"
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="mt-0.5 text-muted-foreground">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <ProjectName project={project} city={city} />
          <span className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <span>
              <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">Deal</span>
              <span className="tabular-nums">{formatInr(project.dealSize)}</span>
            </span>
            <span>
              <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">Received</span>
              <span className="tabular-nums">{formatInr(project.paymentReceived)}</span>
            </span>
            <span>
              <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">Pending</span>
              <span className="font-medium tabular-nums">{formatInr(project.pendingAmount)}</span>
            </span>
            <span>
              <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">Collected</span>
              <CollectedCell percent={project.collectionPercent} />
            </span>
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={cn("rounded-md px-1.5 py-0 text-[10px] font-medium", statusClass(project.paymentStatus))}>
              {project.paymentStatus}
            </Badge>
            <NextDueCell
              overdueAmount={project.overdueAmount}
              nextDueDate={project.nextDueDate}
              nextDueAmount={project.nextDueAmount}
            />
          </span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open ? <ProjectLedgerPanel project={project} /> : null}
      </AnimatePresence>
    </div>
  );
}

export function ErpPaymentsCompanyExpand({ row }: { row: ErpCompanyPaymentListItem }) {
  return (
    <div className="bg-muted/25">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2">
        <p className="text-xs text-muted-foreground">
          {row.projectCount} {row.projectCount === 1 ? "project" : "projects"} · each project keeps its own ledger
        </p>
        <Link
          to="/companies/$companyId"
          params={{ companyId: row.companyId }}
          search={{ tab: "Payments" }}
          className="text-xs font-medium text-primary hover:underline"
        >
          Open company payments
        </Link>
      </div>
      {row.projects.length === 0 ? (
        <div className="border-t border-border/70 bg-card">
          <ErpProjectPaymentLedger companyId={row.companyId} title={`${row.companyName} ledger`} />
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full table-fixed text-xs">
              <tbody>
                {row.projects.map((project) => (
                  <ProjectPaymentDesktopRow key={project.projectId} project={project} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="md:hidden">
            {row.projects.map((project) => (
              <ProjectPaymentMobileCard key={project.projectId} project={project} />
            ))}
          </div>
        </>
      )}
      {row.unassignedTransactionCount > 0 ? (
        <div className="border-t border-border/70 bg-card">
          <ErpProjectPaymentLedger
            companyId={row.companyId}
            title="Company ledger not assigned to a project"
          />
        </div>
      ) : null}
    </div>
  );
}
