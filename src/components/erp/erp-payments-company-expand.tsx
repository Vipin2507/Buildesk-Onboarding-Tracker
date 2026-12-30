import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { Fragment, useState } from "react";

import { ErpCompanyPaymentSplitPanel } from "@/components/erp/erp-company-payment-split-panel";
import { ErpProjectPaymentLedger } from "@/components/erp/erp-project-payment-ledger";
import {
  ErpPayAmount,
  ErpPayChevron,
  ErpPayModules,
  ErpPayNextDue,
  erpPayStatusClass,
  erpPayVisibleCity,
} from "@/components/erp/erp-payments-visual";
import { cn } from "@/lib/utils";
import type { ErpCompanyPaymentListItem, ErpProjectPaymentListItem } from "@/types/company-payment";

export {
  ErpPayAmount,
  ErpPayChevron,
  ErpPayModules,
  ErpPayNextDue,
  erpPayStatusClass,
} from "@/components/erp/erp-payments-visual";

const EASE = [0.22, 1, 0.36, 1] as const;

export const ERP_PAYMENTS_COL = {
  expand: "w-10",
  company: "min-w-[12rem]",
  modules: "min-w-[10rem]",
  deal: "w-[7.75rem]",
  received: "w-[7.75rem]",
  pending: "w-[7.75rem]",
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
        compact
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

function ProjectPaymentDesktopRow({
  project,
  modules,
  index,
}: {
  project: ErpProjectPaymentListItem;
  modules: string[];
  index: number;
}) {
  const [open, setOpen] = useState(false);
  const city = erpPayVisibleCity(project.city);

  return (
    <Fragment>
      <motion.tr
        className={cn("erp-pay-project-row cursor-pointer", open && "is-open")}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, delay: Math.min(index * 0.04, 0.16), ease: EASE }}
        onClick={() => setOpen((value) => !value)}
      >
        <td className={cn(ERP_PAYMENTS_COL.expand, "align-middle")}>
          <ErpPayChevron open={open} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.company, "align-middle")}>
          <ProjectName project={project} city={city} />
        </td>
        <td className={cn(ERP_PAYMENTS_COL.modules, "align-middle")}>
          <ErpPayModules modules={modules} />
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
      </motion.tr>
      <AnimatePresence initial={false}>
        {open ? (
          <tr className="erp-pay-ledger-row">
            <td colSpan={8} className="p-0">
              <ProjectLedgerPanel project={project} />
            </td>
          </tr>
        ) : null}
      </AnimatePresence>
    </Fragment>
  );
}

function ProjectPaymentMobileCard({
  project,
  modules,
  index,
}: {
  project: ErpProjectPaymentListItem;
  modules: string[];
  index: number;
}) {
  const [open, setOpen] = useState(false);
  const city = erpPayVisibleCity(project.city);

  return (
    <motion.div
      className={cn("erp-pay-project-row", open && "is-open")}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay: Math.min(index * 0.04, 0.16), ease: EASE }}
    >
      <button
        type="button"
        className="flex w-full items-start gap-2 px-[13px] py-1.5 text-left"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ErpPayChevron open={open} />
        <span className="min-w-0 flex-1">
          <ProjectName project={project} city={city} />
          <span className="mt-1.5 block">
            <ErpPayModules modules={modules} />
          </span>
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
    </motion.div>
  );
}

export function ErpPaymentsCompanyExpand({ row }: { row: ErpCompanyPaymentListItem }) {
  return (
    <div className="erp-pay-expand">
      <div className="erp-pay-expand-head">
        <p>
          {row.projectCount} {row.projectCount === 1 ? "project" : "projects"} under this company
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
        <ErpProjectPaymentLedger companyId={row.companyId} title={`${row.companyName} ledger`} compact />
      ) : (
        <>
          <ErpCompanyPaymentSplitPanel companyId={row.companyId} compact />
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full table-fixed">
              <tbody>
                {row.projects.map((project, index) => (
                  <ProjectPaymentDesktopRow
                    key={project.projectId}
                    project={project}
                    modules={row.modules}
                    index={index}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <div className="md:hidden">
            {row.projects.map((project, index) => (
              <ProjectPaymentMobileCard
                key={project.projectId}
                project={project}
                modules={row.modules}
                index={index}
              />
            ))}
          </div>
        </>
      )}
      {row.unassignedTransactionCount > 0 ? (
        <ErpProjectPaymentLedger
          companyId={row.companyId}
          title="Company ledger not assigned to a project"
          compact
        />
      ) : null}
    </div>
  );
}
