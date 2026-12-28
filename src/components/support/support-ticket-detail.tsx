import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Copy,
  Mail,
  MessageSquareText,
  Pencil,
  Phone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { supportPriorityDot, supportStatusPill, supportTypePill } from "@/components/crm/support/crm-support-visual";
import { ConfirmDeleteDialog } from "@/components/entity-form-modal";
import { DatePickerField } from "@/components/date-picker-field";
import { DetailPageSkeleton } from "@/components/loading-skeleton";
import { EntityNotFound } from "@/components/empty-state";
import { PageWrap } from "@/components/page-header";
import { useDetailLoading } from "@/hooks/use-detail-loading";
import { usePermissions } from "@/hooks/use-permissions";
import { TICKET_KANBAN_COLUMNS } from "@/data/constants";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { CRM_TICKET_PROJECT_ID, isCrmTicket } from "@/lib/crm-tickets";
import { isTechDeskAssignee, isTechDeskLimitedUser } from "@/lib/product-scope";
import { formatAssigneeNames, ticketHasAssignee, ticketSupportAssigneeIds } from "@/lib/ticket-assignees";
import { MultiAssigneeSelect } from "@/components/tasks/multi-assignee-select";
import { SUPPORT_PRIORITIES, SUPPORT_TYPES } from "@/lib/support-tracking";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import {
  useActiveUsers,
  useAuthStore,
  useCompanyStore,
  useCrmAccountStore,
  useEmployeeStore,
  useProjectStore,
  useTicketActivities,
  useTicketStore,
} from "@/stores";
import type { Ticket, TicketPriority, TicketStatus, TicketType } from "@/types";

const INTERNAL_PREFIX = "[Internal]";

export type SupportTicketDesk = "erp" | "crm" | "tech";

export function SupportTicketDetailPage({
  ticketId,
  desk,
}: {
  ticketId: string;
  desk: SupportTicketDesk;
}) {
  const navigate = useNavigate();
  const loading = useDetailLoading();
  const ticket = useTicketStore((s) => s.tickets.find((row) => row.id === ticketId));
  const updateTicket = useTicketStore((s) => s.updateTicket);
  const deleteTicket = useTicketStore((s) => s.deleteTicket);
  const ticketActivities = useTicketActivities(ticketId);
  const companies = useCompanyStore((s) => s.companies);
  const accounts = useCrmAccountStore((s) => s.accounts);
  const projects = useProjectStore((s) => s.projects);
  const employees = useEmployeeStore((s) => s.employees);
  const users = useActiveUsers();
  const currentUser = useAuthStore((s) => s.user);
  const { can, isAdmin } = usePermissions();

  const crmTicket = ticket ? isCrmTicket(ticket) : desk === "crm";
  const listPath = desk === "crm" ? "/crm/support" : desk === "tech" ? "/admin/support" : "/support";
  const listLabel = desk === "crm" ? "Support Desk" : desk === "tech" ? "Tech Support" : "Support";
  const canManageTickets =
    desk === "tech"
      ? Boolean(currentUser)
      : isAdmin || can("manageTickets");
  const canDeleteTickets = canManageTickets;

  const company = companies.find((row) => row.id === ticket?.companyId);
  const account = accounts.find((row) => row.id === ticket?.companyId);
  const project = projects.find((row) => row.id === ticket?.projectId);
  const developer = employees.find((row) => row.id === ticket?.developerId);
  const assignedIds = ticketSupportAssigneeIds(ticket ?? {});
  const owner = users.find((user) => user.id === assignedIds[0]);
  const ownerLabel = formatAssigneeNames(assignedIds, (id) => users.find((user) => user.id === id)?.name);
  const companyProjects = useMemo(
    () => projects.filter((row) => row.companyId === ticket?.companyId),
    [projects, ticket?.companyId],
  );
  const assignees = useMemo(
    () =>
      users.filter(
        (user) => isTechDeskAssignee(user) || assignedIds.includes(user.id),
      ),
    [users, ticket?.assignedUserId, ticket?.assignedUserIds],
  );

  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editingCopy, setEditingCopy] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [descriptionDraft, setDescriptionDraft] = useState("");
  const [actionEditing, setActionEditing] = useState(false);
  const [notesEditing, setNotesEditing] = useState(false);
  const [actionDraft, setActionDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [composerTab, setComposerTab] = useState<"reply" | "internal">("reply");
  const [composerText, setComposerText] = useState("");

  const parsed = useMemo(
    () => parseTicketDescription(ticket?.description ?? ""),
    [ticket?.description],
  );
  const contact = useMemo(
    () =>
      resolveTicketContact(parsed, crmTicket
        ? {
            contact: account?.contact ?? "",
            phone: account?.phone ?? "",
            email: account?.email ?? "",
            pocName: account?.pocName ?? "",
            pocMobile: account?.pocMobile ?? "",
            pocEmail: account?.pocEmail,
          }
        : company),
    [parsed, crmTicket, account, company],
  );

  useEffect(() => {
    setEditingCopy(false);
    setActionEditing(false);
    setNotesEditing(false);
    setComposerText("");
    setComposerTab("reply");
  }, [ticketId]);

  const missing =
    !ticket ||
    (desk === "crm" && !isCrmTicket(ticket)) ||
    (desk === "tech" && isTechDeskLimitedUser(currentUser) && !ticketHasAssignee(ticket, currentUser?.id));

  if (loading) return <DetailPageSkeleton />;
  if (missing) {
    return <EntityNotFound entity="Ticket" listPath={listPath} listLabel={listLabel} />;
  }

  function goBack() {
    if (desk === "crm") void navigate({ to: "/crm/support" });
    else if (desk === "tech") void navigate({ to: "/admin/support" });
    else void navigate({ to: "/support" });
  }

  function requireManage() {
    if (canManageTickets) return true;
    toast.error("You do not have permission to update tickets");
    return false;
  }

  function patchTicket(patch: Partial<Ticket>, message: string) {
    if (!requireManage()) return;
    updateTicket(ticket!.id, patch);
    toast.success(message);
  }

  function onStatusChange(status: TicketStatus) {
    if (!requireManage()) return;
    if (status === ticket!.status) return;
    updateTicket(ticket!.id, { status });
    toast.success(`Status → ${status}`);
  }

  function startCopyEdit() {
    if (!requireManage()) return;
    setTitleDraft(ticket!.title);
    setDescriptionDraft(parsed.body);
    setEditingCopy(true);
  }

  function saveCopyEdit() {
    if (!requireManage()) return;
    const title = titleDraft.trim();
    if (title.length < 3) {
      toast.error("Title needs at least 3 characters");
      return;
    }
    updateTicket(ticket!.id, {
      title,
      description: rebuildDescription(parsed.header, descriptionDraft),
    });
    toast.success("Ticket updated");
    setEditingCopy(false);
  }

  function saveActionTaken() {
    patchTicket({ actionTaken: actionDraft.trim() }, "Action taken saved");
    setActionEditing(false);
  }

  function saveResolutionNotes() {
    patchTicket({ resolutionNotes: notesDraft.trim() }, "Resolution notes saved");
    setNotesEditing(false);
  }

  function focusComposer() {
    composerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => composerRef.current?.focus(), 180);
  }

  function saveUpdate() {
    if (!requireManage()) return;
    const text = composerText.trim();
    if (!text) {
      toast.error(composerTab === "internal" ? "Enter an internal note" : "Enter an update");
      return;
    }
    updateTicket(ticket!.id, {
      updateRemark: composerTab === "internal" ? `${INTERNAL_PREFIX} ${text}` : text,
    });
    toast.success(composerTab === "internal" ? "Internal note added" : "Ticket update recorded");
    setComposerText("");
  }

  async function copyValue(label: string, value: string) {
    const ok = await copyTextToClipboard(value);
    if (ok) toast.success(`${label} copied`);
    else toast.error(`Could not copy ${label.toLowerCase()}`);
  }

  const typeLabel = parsed.category || ticket.type;
  const clientName = crmTicket
    ? account?.name ?? "CRM account"
    : company?.name ?? "ERP company";
  const showProject = !crmTicket;
  const showDeveloper = !crmTicket;
  const clientChoices = crmTicket
    ? accounts.map((row) => ({ id: row.id, name: row.name }))
    : companies.map((row) => ({ id: row.id, name: row.name }));

  const body = (
    <div className="support-ticket space-y-3 pb-4">
      <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold text-slate-500">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 hover:text-[#009bff]"
          onClick={goBack}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {listLabel}
        </button>
        <span className="text-slate-300 dark:text-slate-600">/</span>
        <span className="tabular-nums text-slate-700 dark:text-slate-200">{ticket.id}</span>
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-200"
          aria-label="Copy ticket ID"
          onClick={() => void copyValue("Ticket ID", ticket.id)}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {editingCopy ? (
            <input
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[22px] font-bold tracking-tight dark:border-slate-800 dark:bg-[#0E1C33]"
            />
          ) : (
            <h1 className="text-[22px] font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-50">
              {ticket.title}
            </h1>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", supportTypePill(ticket.type))}>
              {typeLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold dark:border-slate-800 dark:bg-[#0E1C33]">
              <span className={cn("h-2 w-2 rounded-full", supportPriorityDot(ticket.priority))} />
              {ticket.priority}
            </span>
            <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold", supportStatusPill(ticket.status))}>
              {ticket.status}
            </span>
          </div>
        </div>
        {canManageTickets ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#009bff] px-3 text-[12px] font-semibold text-white hover:bg-[#0086de]"
              onClick={focusComposer}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Add Update
            </button>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[12px] font-semibold dark:border-slate-800 dark:bg-[#0E1C33]"
              onClick={() => (editingCopy ? setEditingCopy(false) : startCopyEdit())}
            >
              <Pencil className="h-3.5 w-3.5" />
              {editingCopy ? "Cancel" : "Edit"}
            </button>
            {canDeleteTickets ? (
              <button
                type="button"
                className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-[12px] font-semibold text-rose-600 dark:border-slate-800 dark:bg-[#0E1C33]"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,7fr)_minmax(300px,3fr)]">
        <div className="grid min-w-0 gap-3">
          <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0E1C33]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Description</h2>
              {canManageTickets ? (
                editingCopy ? (
                  <div className="flex gap-1.5">
                    <button type="button" className="text-[12px] font-semibold text-slate-500" onClick={() => setEditingCopy(false)}>
                      Cancel
                    </button>
                    <button type="button" className="text-[12px] font-semibold text-[#009bff]" onClick={saveCopyEdit}>
                      Save
                    </button>
                  </div>
                ) : (
                  <button type="button" className="text-[12px] font-semibold text-[#009bff]" onClick={startCopyEdit}>
                    Edit
                  </button>
                )
              ) : null}
            </div>
            {parsed.kind === "chat" ? (
              <>
                <p className="mb-2 text-[12px] text-slate-500">Converted from live chat · {parsed.sessionId}</p>
                <div className="grid gap-2.5">
                  {parsed.messages.map((message, index) => (
                    <article
                      key={`${message.speaker}-${index}`}
                      className={cn(message.speaker !== "Buildesk Assistant" && "ml-4")}
                    >
                      {message.speaker ? (
                        <p className="mb-0.5 text-[11px] font-bold text-slate-500">{message.speaker}</p>
                      ) : null}
                      <p className="whitespace-pre-wrap text-[14px] leading-6 text-slate-800 dark:text-slate-100">
                        {renderTicketText(message.text)}
                      </p>
                    </article>
                  ))}
                </div>
              </>
            ) : editingCopy ? (
              <textarea
                value={descriptionDraft}
                onChange={(event) => setDescriptionDraft(event.target.value)}
                rows={Math.min(16, Math.max(4, descriptionDraft.split("\n").length + 1))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[14px] leading-6 dark:border-slate-800 dark:bg-[#08101e]"
              />
            ) : (
              <p className="whitespace-pre-wrap text-[14px] leading-6 text-slate-800 dark:text-slate-100">
                {parsed.body.trim() ? renderTicketText(parsed.body) : "No description provided."}
              </p>
            )}
            {ticket.sourceDesignTicketId || parsed.clonedFrom ? (
              <div className="mt-3">
                {ticket.sourceDesignTicketId ? (
                  desk === "crm" || (desk === "tech" && crmTicket) ? (
                    <Link
                      to="/crm/tickets/$ticketId"
                      params={{ ticketId: ticket.sourceDesignTicketId }}
                      className="inline-flex rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-[#009bff] dark:border-slate-800"
                    >
                      {parsed.clonedFrom
                        ? `Cloned from ${parsed.clonedFrom}`
                        : "Open linked Ticket Tracking item"}
                    </Link>
                  ) : desk === "tech" ? (
                    <span className="inline-flex rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:border-slate-800">
                      {parsed.clonedFrom
                        ? `Cloned from ${parsed.clonedFrom}`
                        : "Linked Ticket Tracking item"}
                    </span>
                  ) : (
                    <Link
                      to="/tickets/$ticketId"
                      params={{ ticketId: ticket.sourceDesignTicketId }}
                      className="inline-flex rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-[#009bff] dark:border-slate-800"
                    >
                      {parsed.clonedFrom
                        ? `Cloned from ${parsed.clonedFrom}`
                        : "Open linked Ticket Tracking item"}
                    </Link>
                  )
                ) : (
                  <span className="inline-flex rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-500 dark:border-slate-800">
                    Cloned from {parsed.clonedFrom}
                  </span>
                )}
              </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0E1C33]">
            <h2 className="mb-3 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Resolution & action
            </h2>
            <InlineNoteField
              label="Action taken"
              value={ticket.actionTaken}
              empty="No action recorded yet."
              editing={actionEditing}
              draft={actionDraft}
              canEdit={canManageTickets}
              onStart={() => {
                setActionDraft(ticket.actionTaken ?? "");
                setActionEditing(true);
              }}
              onDraft={setActionDraft}
              onCancel={() => setActionEditing(false)}
              onSave={saveActionTaken}
            />
            <div className="my-3 border-t border-slate-200 dark:border-slate-800" />
            <InlineNoteField
              label="Resolution notes"
              value={ticket.resolutionNotes}
              empty="No resolution notes yet."
              editing={notesEditing}
              draft={notesDraft}
              canEdit={canManageTickets}
              onStart={() => {
                setNotesDraft(ticket.resolutionNotes ?? "");
                setNotesEditing(true);
              }}
              onDraft={setNotesDraft}
              onCancel={() => setNotesEditing(false)}
              onSave={saveResolutionNotes}
            />
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0E1C33]">
            <h2 className="mb-3 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Activity & updates
            </h2>
            {canManageTickets ? (
              <div
                className={cn(
                  "mb-3 rounded-xl border p-2.5",
                  composerTab === "internal"
                    ? "border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30"
                    : "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#08101e]",
                )}
              >
                <div className="mb-2 flex gap-1">
                  {(
                    [
                      ["reply", "Reply / Update"],
                      ["internal", "Internal Note"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setComposerTab(id)}
                      className={cn(
                        "rounded-lg px-2.5 py-1 text-[12px] font-semibold",
                        composerTab === id
                          ? "bg-white text-slate-900 shadow-sm dark:bg-[#0E1C33] dark:text-slate-50"
                          : "text-slate-500",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <textarea
                  ref={composerRef}
                  value={composerText}
                  onChange={(event) => setComposerText(event.target.value)}
                  rows={3}
                  placeholder={
                    composerTab === "internal"
                      ? "Visible to the tech team only…"
                      : "Record action, communication, customer discussion, or follow-up notes…"
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px] dark:border-slate-800 dark:bg-[#0E1C33]"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    className="inline-flex h-8 items-center rounded-xl bg-[#009bff] px-3 text-[12px] font-semibold text-white"
                    onClick={saveUpdate}
                  >
                    {composerTab === "internal" ? "Add note" : "Post update"}
                  </button>
                </div>
              </div>
            ) : null}

            {ticketActivities.length === 0 ? (
              <p className="text-[13px] text-slate-500">No tracked updates yet.</p>
            ) : (
              <ol className="relative grid gap-0 border-l border-slate-200 pl-4 dark:border-slate-800">
                {ticketActivities
                  .slice()
                  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                  .map((activity) => {
                    const internal = Boolean(activity.remark?.startsWith(INTERNAL_PREFIX));
                    const remark = internal
                      ? activity.remark!.slice(INTERNAL_PREFIX.length).trim()
                      : activity.remark;
                    return (
                      <li key={activity.id} className="relative pb-3 last:pb-0">
                        <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-[#009bff]" />
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600 dark:bg-white/10 dark:text-slate-200">
                            {initials(activity.actorName)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <strong className="text-[13px] font-semibold">{activity.actorName}</strong>
                              <span
                                className={cn(
                                  "rounded-full px-1.5 py-0.5 text-[10px] font-semibold capitalize",
                                  internal
                                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                                    : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
                                )}
                              >
                                {internal ? "Internal note" : activity.eventType.replaceAll("_", " ")}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {formatDateTime(activity.createdAt) || formatDate(activity.createdAt)}
                              </span>
                            </div>
                            {remark ? (
                              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-slate-700 dark:text-slate-200">
                                {remark}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })}
              </ol>
            )}
          </section>
        </div>

        <aside className="grid gap-3 lg:sticky lg:top-3">
          <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0E1C33]">
            <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Details & assignment
            </h2>
            <dl className="grid">
              <MetaRow label="Status">
                <select
                  value={ticket.status}
                  disabled={!canManageTickets}
                  onChange={(event) => onStatusChange(event.target.value as TicketStatus)}
                  className={cn(
                    "h-8 w-full rounded-full border px-2 text-[12px] font-semibold",
                    supportStatusPill(ticket.status),
                  )}
                >
                  {TICKET_KANBAN_COLUMNS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </MetaRow>
              <MetaRow label="Priority">
                <div className="flex items-center gap-2">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", supportPriorityDot(ticket.priority))} />
                  <select
                    value={ticket.priority}
                    disabled={!canManageTickets}
                    onChange={(event) =>
                      patchTicket({ priority: event.target.value as TicketPriority }, "Priority updated")
                    }
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-semibold dark:border-slate-800 dark:bg-[#08101e]"
                  >
                    {SUPPORT_PRIORITIES.map((priority) => (
                      <option key={priority} value={priority}>
                        {priority}
                      </option>
                    ))}
                  </select>
                </div>
              </MetaRow>
              <MetaRow label="Type">
                <select
                  value={ticket.type}
                  disabled={!canManageTickets}
                  onChange={(event) =>
                    patchTicket({ type: event.target.value as TicketType }, "Type updated")
                  }
                  className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-semibold dark:border-slate-800 dark:bg-[#08101e]"
                >
                  {SUPPORT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </MetaRow>
              <MetaRow label="Assigned executives">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#009bff]/10 text-[10px] font-bold text-[#009bff]">
                    {initials(owner?.name ?? "—")}
                  </span>
                  <MultiAssigneeSelect
                    users={assignees}
                    value={assignedIds}
                    disabled={!canManageTickets}
                    placeholder="Unassigned"
                    onChange={(ids) =>
                      patchTicket(
                        { assignedUserIds: ids, assignedUserId: ids[0] },
                        ids.length ? "Assignees updated" : "Ticket unassigned",
                      )
                    }
                  />
                </div>
                {ownerLabel ? (
                  <p className="mt-1 text-[11px] text-slate-500">{ownerLabel}</p>
                ) : null}
              </MetaRow>
              {desk === "tech" ? (
                <MetaRow label="Source">{crmTicket ? "CRM" : "ERP"}</MetaRow>
              ) : null}
              <MetaRow label={crmTicket ? "Account" : "Company"}>
                {canManageTickets && desk !== "tech" ? (
                  <select
                    value={ticket.companyId}
                    onChange={(event) => {
                      const companyId = event.target.value;
                      const nextProject = crmTicket
                        ? CRM_TICKET_PROJECT_ID
                        : projects.find((row) => row.companyId === companyId)?.id ?? "";
                      patchTicket(
                        { companyId, projectId: nextProject },
                        crmTicket ? "Account updated" : "Company updated",
                      );
                    }}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-semibold dark:border-slate-800 dark:bg-[#08101e]"
                  >
                    {clientChoices.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  clientName
                )}
                {desk !== "tech" && crmTicket && account ? (
                  <Link
                    to="/crm/accounts/$accountId"
                    params={{ accountId: account.id }}
                    className="mt-1 inline-block text-[11px] font-semibold text-[#009bff]"
                  >
                    Open account
                  </Link>
                ) : null}
                {desk !== "tech" && !crmTicket && company ? (
                  <Link
                    to="/companies/$companyId"
                    params={{ companyId: company.id }}
                    className="mt-1 inline-block text-[11px] font-semibold text-[#009bff]"
                  >
                    Open company
                  </Link>
                ) : null}
              </MetaRow>
              {showProject ? (
                <MetaRow label="Project">
                  {canManageTickets && desk !== "tech" ? (
                    <select
                      value={ticket.projectId ?? ""}
                      onChange={(event) => patchTicket({ projectId: event.target.value }, "Project updated")}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-semibold dark:border-slate-800 dark:bg-[#08101e]"
                    >
                      {companyProjects.length === 0 ? (
                        <option value="">No projects for this company</option>
                      ) : (
                        companyProjects.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.name}
                          </option>
                        ))
                      )}
                    </select>
                  ) : (
                    project?.name ?? "—"
                  )}
                  {desk !== "tech" && project ? (
                    <Link
                      to="/projects/$projectId"
                      params={{ projectId: project.id }}
                      search={{ tab: "onboarding" }}
                      className="mt-1 inline-block text-[11px] font-semibold text-[#009bff]"
                    >
                      Open project
                    </Link>
                  ) : null}
                </MetaRow>
              ) : (
                <MetaRow label="Project tag">{ticket.projectId || CRM_TICKET_PROJECT_ID}</MetaRow>
              )}
              {showDeveloper ? (
                <MetaRow label="Developer">
                  {canManageTickets && desk !== "tech" ? (
                    <select
                      value={ticket.developerId ?? ""}
                      onChange={(event) =>
                        patchTicket({ developerId: event.target.value }, "Developer updated")
                      }
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-semibold dark:border-slate-800 dark:bg-[#08101e]"
                    >
                      <option value="">—</option>
                      {employees.map((employee) => (
                        <option key={employee.id} value={employee.id}>
                          {employee.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    developer?.name ?? "—"
                  )}
                </MetaRow>
              ) : null}
              <MetaRow label="ETA">
                {canManageTickets ? (
                  <DatePickerField
                    compact
                    value={ticket.eta ?? ""}
                    onChange={(value) => patchTicket({ eta: value }, "ETA updated")}
                    placeholder="Pick ETA"
                    yearsBack={1}
                    yearsForward={3}
                  />
                ) : ticket.eta ? (
                  formatDate(ticket.eta)
                ) : (
                  "—"
                )}
              </MetaRow>
              <MetaRow label="ETA revised">
                {ticket.etaRevisedAt ? formatDate(ticket.etaRevisedAt) : "—"}
              </MetaRow>
              <MetaRow label="Resolution status">
                <select
                  value={ticket.resolutionStatus}
                  disabled={!canManageTickets}
                  onChange={(event) =>
                    patchTicket(
                      { resolutionStatus: event.target.value as Ticket["resolutionStatus"] },
                      "Resolution status updated",
                    )
                  }
                  className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-semibold dark:border-slate-800 dark:bg-[#08101e]"
                >
                  <option value="Not Resolved">Not Resolved</option>
                  <option value="Resolved">Resolved</option>
                </select>
              </MetaRow>
              <MetaRow label="Resolution date">
                {ticket.resolutionAt ? formatDateTime(ticket.resolutionAt) || formatDate(ticket.resolutionAt) : "—"}
              </MetaRow>
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0E1C33]">
            <h2 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Client contact
            </h2>
            <p className="text-[13px] font-semibold">{contact.name || "—"}</p>
            <ContactLine
              icon={Phone}
              value={contact.phone}
              href={contact.phone ? `tel:${contact.phone.replace(/\s+/g, "")}` : undefined}
              onCopy={contact.phone ? () => void copyValue("Phone", contact.phone!) : undefined}
            />
            <ContactLine
              icon={Mail}
              value={contact.email}
              href={contact.email ? `mailto:${contact.email}` : undefined}
              onCopy={contact.email ? () => void copyValue("Email", contact.email!) : undefined}
            />
          </section>

          <section className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-[#0E1C33]">
            <div className="flex flex-wrap justify-between gap-2 text-[12px]">
              <span className="text-slate-500">
                Raised on <strong className="font-semibold text-slate-800 dark:text-slate-100">{formatDate(ticket.raisedOn)}</strong>
              </span>
              <span className="text-slate-500">
                Last updated <strong className="font-semibold text-slate-800 dark:text-slate-100">{formatDate(ticket.updatedAt)}</strong>
              </span>
            </div>
          </section>
        </aside>
      </div>

      <ConfirmDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete ticket?"
        description={
          desk === "crm" ? "This permanently removes the CRM support ticket." : undefined
        }
        onConfirm={() => {
          deleteTicket(ticket.id);
          toast.success("Ticket deleted");
          setDeleteOpen(false);
          goBack();
        }}
      />
    </div>
  );

  if (desk === "tech") return body;
  return (
    <PageWrap compact flushTop>
      {body}
    </PageWrap>
  );
}

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-slate-200 py-2 first:border-t-0 first:pt-0 last:pb-0 dark:border-slate-800">
      <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-[13px] font-semibold text-slate-800 dark:text-slate-100">{children}</dd>
    </div>
  );
}

function InlineNoteField({
  label,
  value,
  empty,
  editing,
  draft,
  canEdit,
  onStart,
  onDraft,
  onCancel,
  onSave,
}: {
  label: string;
  value?: string;
  empty: string;
  editing: boolean;
  draft: string;
  canEdit: boolean;
  onStart: () => void;
  onDraft: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">{label}</h3>
        {canEdit && !editing ? (
          <button type="button" className="text-[12px] font-semibold text-[#009bff]" onClick={onStart}>
            Edit
          </button>
        ) : null}
      </div>
      {editing ? (
        <div className="grid gap-2">
          <textarea
            value={draft}
            onChange={(event) => onDraft(event.target.value)}
            rows={3}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] dark:border-slate-800 dark:bg-[#08101e]"
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="text-[12px] font-semibold text-slate-500" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="text-[12px] font-semibold text-[#009bff]" onClick={onSave}>
              Save
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={!canEdit}
          onClick={onStart}
          className={cn(
            "w-full rounded-lg text-left text-[13px] leading-5",
            value?.trim() ? "text-slate-800 dark:text-slate-100" : "text-slate-400",
            canEdit && "hover:bg-slate-50 dark:hover:bg-white/5",
          )}
        >
          {value?.trim() || empty}
        </button>
      )}
    </div>
  );
}

function ContactLine({
  icon: Icon,
  value,
  href,
  onCopy,
}: {
  icon: typeof Phone;
  value?: string;
  href?: string;
  onCopy?: () => void;
}) {
  return (
    <div className="mt-2 flex items-center gap-2 text-[13px]">
      <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      {value && href ? (
        <a href={href} className="min-w-0 flex-1 truncate font-medium text-[#009bff]">
          {value}
        </a>
      ) : (
        <span className="min-w-0 flex-1 text-slate-400">—</span>
      )}
      {onCopy ? (
        <button
          type="button"
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
          aria-label="Copy"
          onClick={onCopy}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0 || name === "—") return "—";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

type ParsedDescription = {
  kind: "plain" | "chat";
  sessionId?: string;
  messages: { speaker: string; text: string }[];
  header: string;
  body: string;
  clonedFrom?: string;
  category?: string;
  contactName?: string;
  phone?: string;
  email?: string;
};

function parseTicketDescription(description: string): ParsedDescription {
  const trimmed = description.trim();
  const chat = /^Converted from live chat session ([^\n]+)\n+([\s\S]*)$/.exec(trimmed);
  if (chat) {
    const messages: { speaker: string; text: string }[] = [];
    for (const line of chat[2].split("\n")) {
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
    return { kind: "chat", sessionId: chat[1], messages, header: "", body: trimmed };
  }

  const headerLines: string[] = [];
  const bodyLines: string[] = [];
  let clonedFrom: string | undefined;
  let category: string | undefined;
  let contactName: string | undefined;
  let phone: string | undefined;
  let email: string | undefined;
  let inHeader = true;

  for (const line of trimmed.split("\n")) {
    const text = line.trim();
    if (inHeader) {
      const clone = /^Cloned from Ticket Tracking\s+(\S+)/i.exec(text);
      if (clone) {
        clonedFrom = clone[1];
        headerLines.push(line);
        continue;
      }
      const raised = /^Raised by:\s*(.+?)(?:\s*\(([^)]+)\))?$/i.exec(text);
      if (raised) {
        contactName = raised[1].trim();
        headerLines.push(line);
        continue;
      }
      const categoryLine = /^Category:\s*(.+)$/i.exec(text);
      if (categoryLine) {
        category = categoryLine[1].trim();
        headerLines.push(line);
        continue;
      }
      const nameLine = /^(?:Contact(?: name)?|Name|POC)\s*:\s*(.+)$/i.exec(text);
      if (nameLine) {
        contactName = nameLine[1].trim();
        headerLines.push(line);
        continue;
      }
      const phoneLine = /^(?:Phone|Mobile|Contact number)\s*:\s*(.+)$/i.exec(text);
      if (phoneLine) {
        phone = phoneLine[1].trim();
        headerLines.push(line);
        continue;
      }
      const emailLine = /^(?:Email|E-mail)\s*:\s*(.+)$/i.exec(text);
      if (emailLine) {
        email = emailLine[1].trim();
        headerLines.push(line);
        continue;
      }
      if (!text) {
        headerLines.push(line);
        continue;
      }
      inHeader = false;
    }
    bodyLines.push(line);
  }

  const header = headerLines.join("\n").trim();
  const body = bodyLines.join("\n").trim();
  return {
    kind: "plain",
    messages: [],
    header,
    body: header ? body : body || trimmed,
    clonedFrom,
    category,
    contactName,
    phone,
    email,
  };
}

function resolveTicketContact(
  parsed: ParsedDescription,
  company?: {
    contact?: string;
    phone?: string;
    email?: string;
    pocName?: string;
    pocMobile?: string;
    pocEmail?: string;
  },
) {
  return {
    name: parsed.contactName || company?.pocName || company?.contact || "",
    phone: parsed.phone || company?.pocMobile || company?.phone || "",
    email: parsed.email || company?.pocEmail || company?.email || "",
  };
}

function rebuildDescription(header: string, body: string) {
  const nextBody = body.trim();
  if (!header.trim()) return nextBody;
  return `${header.trim()}\n\n${nextBody}`.trim();
}

function renderTicketText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (!bold) return <span key={index}>{part}</span>;
    return <strong key={index}>{bold[1]}</strong>;
  });
}
