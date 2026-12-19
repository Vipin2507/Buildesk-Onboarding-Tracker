import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { ErpProjectPaymentLedger } from "@/components/erp/erp-project-payment-ledger";
import { ProgressBar } from "@/components/progress-bar";
import { Badge } from "@/components/ui/badge";
import { cn, formatDate, formatInr } from "@/lib/utils";
import type { ErpCompanyPaymentListItem, ErpProjectPaymentListItem } from "@/types/company-payment";

const EASE = [0.22, 1, 0.36, 1] as const;

function statusClass(status: string) {
  if (status === "Fully paid") return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
  if (status === "Pending") return "border-destructive/30 bg-destructive/10 text-destructive";
  if (status === "Partially paid" || status === "Part payment subscription") {
    return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400";
  }
  return "border-border bg-muted/50 text-muted-foreground";
}

function ProjectPaymentRow({ project }: { project: ErpProjectPaymentListItem }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border border-border/80 bg-card">
      <button
        type="button"
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-primary/[0.03]"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="text-muted-foreground">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <Link
            to="/projects/$projectId"
            params={{ projectId: project.projectId }}
            search={{ tab: "payments" }}
            className="text-sm font-medium text-primary hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            {project.projectName}
          </Link>
          <span className="mt-0.5 block text-[11px] text-muted-foreground">
            {project.city}
            {project.nextDueDate ? ` · Next due ${formatDate(project.nextDueDate)}` : ""}
          </span>
        </span>
        <span className="hidden text-xs tabular-nums sm:block">{formatInr(project.dealSize)}</span>
        <span className="hidden text-xs tabular-nums sm:block">{formatInr(project.paymentReceived)}</span>
        <span className="text-xs font-medium tabular-nums">{formatInr(project.pendingAmount)}</span>
        <span className="hidden w-24 md:block">
          <ProgressBar value={project.collectionPercent} />
        </span>
        <Badge variant="outline" className={cn("rounded-md px-1.5 py-0 text-[10px]", statusClass(project.paymentStatus))}>
          {project.paymentStatus}
        </Badge>
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: EASE }}
            className="overflow-hidden border-t border-border/70"
          >
            <ErpProjectPaymentLedger
              companyId={project.companyId}
              projectId={project.projectId}
              title={project.projectName}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export function ErpPaymentsCompanyExpand({ row }: { row: ErpCompanyPaymentListItem }) {
  return (
    <div className="space-y-2 bg-muted/20 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <ErpProjectPaymentLedger companyId={row.companyId} title={`${row.companyName} ledger`} />
      ) : (
        row.projects.map((project) => <ProjectPaymentRow key={project.projectId} project={project} />)
      )}
      {row.unassignedTransactionCount > 0 ? (
        <ErpProjectPaymentLedger
          companyId={row.companyId}
          title="Company ledger not assigned to a project"
        />
      ) : null}
    </div>
  );
}
