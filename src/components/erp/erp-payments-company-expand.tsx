import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { Fragment, useState } from "react";

import { ErpProjectPaymentLedger } from "@/components/erp/erp-project-payment-ledger";
import {
  ErpPayAmount,
  ErpPayChevron,
  ErpPayCollectedBar,
  ErpPayNextDue,
  erpPayStatusClass,
  erpPayVisibleCity,
} from "@/components/erp/erp-payments-visual";
import { cn } from "@/lib/utils";
import type { ErpCompanyPaymentListItem, ErpProjectPaymentListItem } from "@/types/company-payment";

export {
  ErpPayAmount,
  ErpPayChevron,
  ErpPayCollectedBar,
  ErpPayNextDue,
  erpPayStatusClass,
} from "@/components/erp/erp-payments-visual";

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

function ProjectLedgerPanel({ project }: { project: ErpProjectPaymentListItem }) {
  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.22, ease: EASE }}
      className="overflow-hidden"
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
        className="erp-pay-name block truncate"
        onClick={(event) => event.stopPropagation()}
      >
        {project.projectName}
      </Link>
      {city ? <div className="erp-pay-meta truncate">{city}</div> : null}
    </div>
  );
}

function ProjectPaymentDesktopRow({ project }: { project: ErpProjectPaymentListItem }) {
  const [open, setOpen] = useState(false);
  const city = erpPayVisibleCity(project.city);

  return (
    <Fragment>
      <tr className="erp-pay-project-row cursor-pointer" onClick={() => setOpen((value) => !value)}>
        <td className={cn(ERP_PAYMENTS_COL.expand, "align-middle")}>
          <ErpPayChevron open={open} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.company, "align-middle")}>
          <ProjectName project={project} city={city} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.deal, "erp-pay-num whitespace-nowrap align-middle")}>
          <ErpPayAmount value={project.dealSize} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.received, "erp-pay-num whitespace-nowrap align-middle")}>
          <ErpPayAmount value={project.paymentReceived} mutedZero />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.pending, "erp-pay-num whitespace-nowrap align-middle")}>
          <ErpPayAmount value={project.pendingAmount} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.collected, "align-middle")}>
          <ErpPayCollectedBar percent={project.collectionPercent} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.status, "align-middle")}>
          <span className={erpPayStatusClass(project.paymentStatus)}>{project.paymentStatus}</span>
        </td>
        <td className={cn(ERP_PAYMENTS_COL.due, "align-middle")}>
          <ErpPayNextDue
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
  const city = erpPayVisibleCity(project.city);

  return (
    <div className="erp-pay-project-row">
      <button
        type="button"
        className="flex w-full items-start gap-2 px-[13px] py-1.5 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ErpPayChevron open={open} />
        <span className="min-w-0 flex-1">
          <ProjectName project={project} city={city} />
          <span className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
            <span>
              <span className="erp-pay-meta block">Deal</span>
              <ErpPayAmount value={project.dealSize} />
            </span>
            <span>
              <span className="erp-pay-meta block">Received</span>
              <ErpPayAmount value={project.paymentReceived} mutedZero />
            </span>
            <span>
              <span className="erp-pay-meta block">Pending</span>
              <ErpPayAmount value={project.pendingAmount} />
            </span>
            <span>
              <span className="erp-pay-meta block">Collected</span>
              <ErpPayCollectedBar percent={project.collectionPercent} />
            </span>
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-2">
            <span className={erpPayStatusClass(project.paymentStatus)}>{project.paymentStatus}</span>
            <ErpPayNextDue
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
    <div className="erp-pay-expand">
      <div className="erp-pay-expand-head">
        <p>
          {row.projectCount} {row.projectCount === 1 ? "project" : "projects"} · each project keeps its own ledger
        </p>
        <Link
          to="/companies/$companyId"
          params={{ companyId: row.companyId }}
          search={{ tab: "Payments" }}
        >
          Open company payments
        </Link>
      </div>
      {row.projects.length === 0 ? (
        <ErpProjectPaymentLedger companyId={row.companyId} title={`${row.companyName} ledger`} />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full table-fixed">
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
        <ErpProjectPaymentLedger
          companyId={row.companyId}
          title="Company ledger not assigned to a project"
        />
      ) : null}
    </div>
  );
}
