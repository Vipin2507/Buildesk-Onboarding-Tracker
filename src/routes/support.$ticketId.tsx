import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowLeft, History, MessageSquareText, Pencil, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";

import { supportPriorityDot, supportStatusPill, supportTypePill } from "@/components/crm/support/crm-support-visual";
import { PageWrap } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteDialog, EntityFormModal } from "@/components/entity-form-modal";
import { DatePickerField } from "@/components/date-picker-field";
import { DetailPageSkeleton } from "@/components/loading-skeleton";
import { EntityNotFound } from "@/components/empty-state";
import { useDetailLoading } from "@/hooks/use-detail-loading";
import { TICKET_KANBAN_COLUMNS } from "@/data/constants";
import {
  useTicketStore,
  useCompanyStore,
  useEmployeeStore,
  useProjectStore,
  useActiveUsers,
  useTicketActivities,
} from "@/stores";
import { usePermissions } from "@/hooks/use-permissions";
import type { TicketStatus } from "@/types";
import { cn, formatDate } from "@/lib/utils";

export const Route = createFileRoute("/support/$ticketId")({
  component: TicketDetail,
});

const ticketSchema = z.object({
  title: z.string().min(3),
  description: z.string().optional(),
  type: z.enum(["Bug", "Feature Request", "Customization", "Enhancement", "Requirement", "Other"]),
  priority: z.enum(["Critical", "High", "Medium", "Low"]),
  status: z.enum(TICKET_KANBAN_COLUMNS),
  companyId: z.string().min(1),
  projectId: z.string().min(1),
  developerId: z.string(),
  assignedUserId: z.string().optional(),
  actionTaken: z.string().optional(),
  backendAssigned: z.boolean(),
  backendAssigneeId: z.string().optional(),
  backendForwardedAt: z.string().optional(),
  resolutionStatus: z.enum(["Resolved", "Not Resolved"]),
  resolutionAt: z.string().optional(),
  resolutionNotes: z.string().optional(),
  eta: z.string(),
});

function TicketDetail() {
  const { ticketId } = Route.useParams();
  const navigate = useNavigate();
  const loading = useDetailLoading();
  const ticket = useTicketStore((s) => s.tickets.find((t) => t.id === ticketId));
  const updateTicket = useTicketStore((s) => s.updateTicket);
  const ticketActivities = useTicketActivities(ticketId);
  const deleteTicket = useTicketStore((s) => s.deleteTicket);
  const companies = useCompanyStore((s) => s.companies);
  const projects = useProjectStore((s) => s.projects);
  const employees = useEmployeeStore((s) => s.employees);
  const users = useActiveUsers();
  const { can, isAdmin } = usePermissions();
  const canManageTickets = isAdmin || can("manageTickets");
  const company = companies.find((c) => c.id === ticket?.companyId);
  const project = projects.find((p) => p.id === ticket?.projectId);
  const developer = employees.find((e) => e.id === ticket?.developerId);
  const owner = users.find((user) => user.id === ticket?.assignedUserId);
  const backendAssignee = employees.find((e) => e.id === ticket?.backendAssigneeId);

  const [modalOpen, setModalOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateRemark, setUpdateRemark] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);

  const form = useForm({
    resolver: zodResolver(ticketSchema),
    defaultValues: {
      title: "",
      description: "",
      type: "Bug" as const,
      priority: "Medium" as const,
      status: "Open" as const,
      companyId: "",
      projectId: "",
      developerId: "",
      assignedUserId: "",
      actionTaken: "",
      backendAssigned: false,
      backendAssigneeId: "",
      backendForwardedAt: "",
      resolutionStatus: "Not Resolved" as const,
      resolutionAt: "",
      resolutionNotes: "",
      eta: "",
    },
  });

  const watchedCompanyId = form.watch("companyId");
  const companyProjects = useMemo(
    () => projects.filter((p) => p.companyId === watchedCompanyId),
    [projects, watchedCompanyId],
  );

  if (loading) return <DetailPageSkeleton />;
  if (!ticket) return <EntityNotFound entity="Ticket" listPath="/support" listLabel="Support" />;

  function openEdit() {
    form.reset({
      title: ticket!.title,
      description: ticket!.description ?? "",
      type: ticket!.type,
      priority: ticket!.priority,
      status: ticket!.status,
      companyId: ticket!.companyId,
      projectId: ticket!.projectId ?? "",
      developerId: ticket!.developerId,
      assignedUserId: ticket!.assignedUserId ?? "",
      actionTaken: ticket!.actionTaken ?? "",
      backendAssigned: ticket!.backendAssigned,
      backendAssigneeId: ticket!.backendAssigneeId ?? "",
      backendForwardedAt: ticket!.backendForwardedAt ?? "",
      resolutionStatus: ticket!.resolutionStatus,
      resolutionAt: ticket!.resolutionAt ?? "",
      resolutionNotes: ticket!.resolutionNotes ?? "",
      eta: ticket!.eta,
    });
    setModalOpen(true);
  }

  function onStatusChange(status: TicketStatus) {
    if (!canManageTickets) {
      toast.error("You do not have permission to update tickets");
      return;
    }
    if (status === ticket!.status) return;
    updateTicket(ticket!.id, { status });
    toast.success(`Status → ${status}`);
  }

  function onSubmit() {
    form.handleSubmit((data) => {
      updateTicket(ticket!.id, { ...data, description: data.description ?? "" });
      toast.success("Ticket updated");
      setModalOpen(false);
    })();
  }

  function saveUpdate() {
    if (!updateRemark.trim()) {
      toast.error("Enter an update or discussion note");
      return;
    }
    updateTicket(ticket!.id, { updateRemark: updateRemark.trim() });
    toast.success("Ticket update recorded");
    setUpdateRemark("");
    setUpdateOpen(false);
  }

  const description = parseTicketDescription(ticket.description ?? "");

  return (
    <PageWrap compact flushTop>
      <div className="support-ticket">
      <button type="button" className="support-ticket-back" onClick={() => void navigate({ to: "/support" })}>
        <ArrowLeft className="h-3.5 w-3.5" />
        Support
      </button>

      <div className="support-ticket-head">
        <div>
          <p className="support-ticket-kicker">{ticket.id}</p>
          <h1 className="support-ticket-title">{ticket.title}</h1>
          <div className="support-ticket-pills">
            <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", supportTypePill(ticket.type))}>
              {ticket.type}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-2 py-0.5 text-[11px] font-semibold">
              <span className={cn("h-2 w-2 rounded-full", supportPriorityDot(ticket.priority))} />
              {ticket.priority}
            </span>
            <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold", supportStatusPill(ticket.status))}>
              {ticket.status}
            </span>
          </div>
        </div>
        {canManageTickets ? (
          <div className="support-ticket-actions">
            <button type="button" className="support-ticket-btn" onClick={() => setUpdateOpen(true)}>
              <MessageSquareText className="h-3.5 w-3.5" />
              Add Update
            </button>
            <button type="button" className="support-ticket-btn" onClick={openEdit}>
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
            <button type="button" className="support-ticket-btn is-danger" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        ) : null}
      </div>

      <div className="support-ticket-layout">
        <div className="support-ticket-main">
          <section className="support-ticket-section">
            <h2 className="support-ticket-label">Description</h2>
            {description.kind === "chat" ? (
              <>
                <p className="support-ticket-source">Converted from live chat · {description.sessionId}</p>
                <div className="support-ticket-chat">
                  {description.messages.map((message, index) => (
                    <article
                      key={`${message.speaker}-${index}`}
                      className={cn("support-ticket-msg", message.speaker !== "Buildesk Assistant" && "is-visitor")}
                    >
                      {message.speaker ? <p className="support-ticket-speaker">{message.speaker}</p> : null}
                      <p>{renderTicketText(message.text)}</p>
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <p className="support-ticket-prose">
                {ticket.description?.trim() ? renderTicketText(ticket.description) : "No description provided."}
              </p>
            )}
            {ticket.sourceDesignTicketId ? (
              <p className="mt-3">
                <Link
                  to="/tickets/$ticketId"
                  params={{ ticketId: ticket.sourceDesignTicketId }}
                  className="support-ticket-link"
                >
                  Open linked Ticket Tracking item
                </Link>
              </p>
            ) : null}
          </section>

          <section className="support-ticket-section">
            <div className="support-ticket-work">
              <div>
                <h2 className="support-ticket-label">Status</h2>
                <select
                  value={ticket.status}
                  disabled={!canManageTickets}
                  onChange={(e) => onStatusChange(e.target.value as TicketStatus)}
                  className={cn("support-ticket-status", supportStatusPill(ticket.status))}
                >
                  {TICKET_KANBAN_COLUMNS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="support-ticket-notes">
                <div>
                  <h2 className="support-ticket-label">Action taken</h2>
                  <p className={cn("support-ticket-value", !ticket.actionTaken?.trim() && "is-empty")}>
                    {ticket.actionTaken?.trim() || "No action recorded yet."}
                  </p>
                </div>
                <div>
                  <h2 className="support-ticket-label">Resolution notes</h2>
                  <p className={cn("support-ticket-value", !ticket.resolutionNotes?.trim() && "is-empty")}>
                    {ticket.resolutionNotes?.trim() || "No resolution notes yet."}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section className="support-ticket-section">
            <h2 className="support-ticket-label">
              <History className="mr-1 inline h-3.5 w-3.5" />
              Activity
            </h2>
            {ticketActivities.length === 0 ? (
              <p className="support-ticket-value is-empty">No tracked updates yet.</p>
            ) : (
              <ol className="support-ticket-activity">
                {ticketActivities
                  .slice()
                  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                  .map((activity) => (
                    <li key={activity.id} className="support-ticket-event">
                      <span className="support-ticket-dot" aria-hidden />
                      <div>
                        <strong>{activity.eventType.replaceAll("_", " ")}</strong>
                        {activity.remark ? <p>{activity.remark}</p> : null}
                        <span>
                          {activity.actorName} · {formatDate(activity.createdAt)}
                        </span>
                      </div>
                    </li>
                  ))}
              </ol>
            )}
          </section>
        </div>

        <aside className="support-ticket-side">
          <h2 className="support-ticket-label">Details</h2>
          <dl className="support-ticket-meta">
            <div>
              <dt>Company</dt>
              <dd>
                {company ? (
                  <Link to="/companies/$companyId" params={{ companyId: company.id }} className="support-ticket-link">
                    {company.name}
                  </Link>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Project</dt>
              <dd>
                {project ? (
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: project.id }}
                    search={{ tab: "onboarding" }}
                    className="support-ticket-link"
                  >
                    {project.name}
                  </Link>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt>Developer</dt>
              <dd>{developer?.name ?? "—"}</dd>
            </div>
            <div>
              <dt>Internal owner</dt>
              <dd>{owner?.name ?? "Unassigned"}</dd>
            </div>
            <div>
              <dt>Backend assigned</dt>
              <dd>{ticket.backendAssigned ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>Backend assignee</dt>
              <dd>{backendAssignee?.name ?? "—"}</dd>
            </div>
            <div>
              <dt>Forwarded to backend</dt>
              <dd>{ticket.backendForwardedAt ? formatDate(ticket.backendForwardedAt) : "—"}</dd>
            </div>
            <div>
              <dt>Raised on</dt>
              <dd>{formatDate(ticket.raisedOn)}</dd>
            </div>
            <div>
              <dt>ETA</dt>
              <dd>{ticket.eta ? formatDate(ticket.eta) : "—"}</dd>
            </div>
            <div>
              <dt>ETA revised</dt>
              <dd>{ticket.etaRevisedAt ? formatDate(ticket.etaRevisedAt) : "—"}</dd>
            </div>
            <div>
              <dt>Resolution status</dt>
              <dd>{ticket.resolutionStatus}</dd>
            </div>
            <div>
              <dt>Resolution date</dt>
              <dd>{ticket.resolutionAt ? formatDate(ticket.resolutionAt) : "—"}</dd>
            </div>
            <div>
              <dt>Updated</dt>
              <dd>{formatDate(ticket.updatedAt)}</dd>
            </div>
          </dl>
        </aside>
      </div>
      </div>

      <EntityFormModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title="Edit Ticket"
        onSubmit={onSubmit}
      >
        <div className="grid gap-3">
          <input
            {...form.register("title")}
            placeholder="Title"
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          />
          <textarea
            {...form.register("description")}
            placeholder="Description"
            rows={4}
            className="rounded-md border border-input bg-card px-3 py-2 text-sm"
          />
          <select
            {...form.register("type")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          >
            {["Bug", "Feature Request", "Customization", "Enhancement", "Requirement", "Other"].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            {...form.register("priority")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          >
            {["Critical", "High", "Medium", "Low"].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            {...form.register("status")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          >
            {TICKET_KANBAN_COLUMNS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            {...form.register("companyId")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            onChange={(e) => {
              const companyId = e.target.value;
              form.setValue("companyId", companyId);
              const nextProject = projects.find((p) => p.companyId === companyId)?.id ?? "";
              form.setValue("projectId", nextProject);
            }}
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            {...form.register("projectId")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          >
            {companyProjects.length === 0 ? (
              <option value="">No projects for this company</option>
            ) : (
              companyProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))
            )}
          </select>
          <select
            {...form.register("developerId")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          >
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <select
            {...form.register("assignedUserId")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="">Unassigned internal owner</option>
            {users
              .filter((user) => user.techDesk || user.id === form.watch("assignedUserId"))
              .map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
          <textarea
            {...form.register("actionTaken")}
            placeholder="Action taken"
            rows={3}
            className="rounded-md border border-input bg-card px-3 py-2 text-sm"
          />
          <label className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
            <input type="checkbox" {...form.register("backendAssigned")} />
            Forwarded / assigned to Backend
          </label>
          {form.watch("backendAssigned") ? (
            <>
              <select
                {...form.register("backendAssigneeId")}
                className="h-9 rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="">Select Backend assignee</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </select>
              <label className="space-y-1 text-xs text-muted-foreground">
                Forwarded date & time
                <input
                  type="datetime-local"
                  {...form.register("backendForwardedAt")}
                  className="mt-1 h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground"
                />
              </label>
            </>
          ) : null}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">ETA</label>
            <DatePickerField
              modal
              value={form.watch("eta")}
              onChange={(value) => form.setValue("eta", value, { shouldDirty: true, shouldValidate: true })}
              placeholder="Pick ETA"
              yearsBack={1}
              yearsForward={3}
            />
          </div>
          {ticket.etaRevisedAt ? (
            <p className="text-xs text-muted-foreground">
              Latest ETA revision: {formatDate(ticket.etaRevisedAt)}
            </p>
          ) : null}
          <select
            {...form.register("resolutionStatus")}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="Not Resolved">Not Resolved</option>
            <option value="Resolved">Resolved</option>
          </select>
          {form.watch("resolutionStatus") === "Resolved" ? (
            <label className="space-y-1 text-xs text-muted-foreground">
              Resolution date & time
              <input
                type="datetime-local"
                {...form.register("resolutionAt")}
                className="mt-1 h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground"
              />
            </label>
          ) : null}
          <textarea
            {...form.register("resolutionNotes")}
            placeholder="Resolution notes / comments"
            rows={3}
            className="rounded-md border border-input bg-card px-3 py-2 text-sm"
          />
        </div>
      </EntityFormModal>

      <EntityFormModal
        open={updateOpen}
        onOpenChange={setUpdateOpen}
        title="Add Ticket Update"
        submitLabel="Record Update"
        onSubmit={saveUpdate}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {["Follow-up taken", "Customer contacted", "Backend discussion completed"].map(
              (preset) => (
                <Button
                  key={preset}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setUpdateRemark(preset)}
                >
                  {preset}
                </Button>
              ),
            )}
          </div>
          <textarea
            value={updateRemark}
            onChange={(e) => setUpdateRemark(e.target.value)}
            rows={5}
            placeholder="Record action, communication, customer discussion, or follow-up notes…"
            className="w-full rounded-md border border-input bg-card px-3 py-2 text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Updates are stored in the immutable ticket activity log for audit and reporting.
          </p>
        </div>
      </EntityFormModal>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete ticket?"
        onConfirm={() => {
          deleteTicket(ticket.id);
          toast.success("Ticket deleted");
          setDeleteOpen(false);
          void navigate({ to: "/support" });
        }}
      />
    </PageWrap>
  );
}

function parseTicketDescription(description: string) {
  const trimmed = description.trim();
  const match = /^Converted from live chat session ([^\n]+)\n+([\s\S]*)$/.exec(trimmed);
  if (!match) return { kind: "plain" as const, text: trimmed };

  const messages: { speaker: string; text: string }[] = [];
  for (const line of match[2].split("\n")) {
    const row = /^\[([^\]]+)\]\s?(.*)$/.exec(line);
    if (row) {
      messages.push({ speaker: row[1], text: row[2] });
      continue;
    }
    if (messages.length === 0) {
      if (line.trim()) messages.push({ speaker: "", text: line });
      continue;
    }
    messages[messages.length - 1].text += `${messages[messages.length - 1].text ? "\n" : ""}${line}`;
  }
  return { kind: "chat" as const, sessionId: match[1], messages };
}

function renderTicketText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (!bold) return <span key={index}>{part}</span>;
    return <strong key={index}>{bold[1]}</strong>;
  });
}
