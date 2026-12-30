import { Link } from "@tanstack/react-router";

import { ErpCompanyPaymentSplitPanel } from "@/components/erp/erp-company-payment-split-panel";
import { ErpProjectPaymentLedger } from "@/components/erp/erp-project-payment-ledger";
import { EmptyState } from "@/components/empty-state";
import { Pill } from "@/components/status-pill";
import { useCompanyPayments } from "@/hooks/use-company-payments";
import { formatInr } from "@/lib/utils";

function paymentStatusTone(status?: string) {
  if (status === "Fully paid") return "success" as const;
  if (status === "Partially paid" || status === "Part payment subscription") return "warning" as const;
  if (status === "Pending") return "danger" as const;
  return "muted" as const;
}

export function CompanyPaymentsTab({ companyId }: { companyId: string }) {
  const { data, isLoading, isError, refetch } = useCompanyPayments(companyId);

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading ERP payments…</p>;
  if (isError || !data) {
    return (
      <EmptyState
        title="Could not load payments"
        description="ERP payment data is separate from CRM. Try again."
        actionLabel="Retry"
        onAction={() => void refetch()}
      />
    );
  }

  const collectionPct =
    data.dealSize > 0 ? Math.min(100, Math.round((data.paymentReceived / data.dealSize) * 100)) : 0;

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Deal size" value={formatInr(data.dealSize)} />
        <SummaryCard label="Received" value={formatInr(data.paymentReceived)} />
        <SummaryCard label="Pending" value={formatInr(data.pendingAmount)} />
        <div className="card-soft flex flex-col gap-1 px-3 py-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Status</div>
          <div className="flex items-center gap-2">
            <Pill tone={paymentStatusTone(data.paymentStatus)}>{data.paymentStatus}</Pill>
            <span className="text-xs tabular-nums text-muted-foreground">{collectionPct}%</span>
          </div>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Record a payment on a project, or record one company payment and divide it across projects.
      </p>

      {data.projects.length === 0 ? (
        <ErpProjectPaymentLedger companyId={companyId} title={`${data.companyName} ledger`} />
      ) : (
        <div className="space-y-3">
          <section className="overflow-hidden rounded-xl border border-border/80 bg-card">
            <ErpCompanyPaymentSplitPanel companyId={companyId} />
          </section>
          {data.projects.map((project) => (
            <section key={project.projectId} className="overflow-hidden rounded-xl border border-border/80 bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: project.projectId }}
                  search={{ tab: "payments" }}
                  className="text-sm font-medium text-primary hover:underline"
                >
                  {project.projectName}
                </Link>
                <span className="text-xs tabular-nums text-muted-foreground">
                  Pending {formatInr(project.pendingAmount)}
                </span>
              </div>
              <ErpProjectPaymentLedger
                companyId={companyId}
                projectId={project.projectId}
                title={project.projectName}
              />
            </section>
          ))}
        </div>
      )}

      {data.unassignedTransactionCount > 0 || data.unassignedInstallmentCount > 0 ? (
        <section className="overflow-hidden rounded-xl border border-border/80">
          <div className="border-b px-3 py-2 text-sm font-medium">Company ledger not assigned to a project</div>
          <ErpProjectPaymentLedger companyId={companyId} title="Unassigned company ledger" />
        </section>
      ) : null}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card-soft px-3 py-2.5">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums">{value}</div>
    </div>
  );
}
