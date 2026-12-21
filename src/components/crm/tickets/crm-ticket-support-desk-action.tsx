import { useNavigate } from "@tanstack/react-router";
import { ExternalLink, LifeBuoy, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { EntityFormModal } from "@/components/entity-form-modal";
import { Button } from "@/components/ui/button";
import { listTechDeskAssignees } from "@/lib/api";
import { isCrmTicket } from "@/lib/crm-tickets";
import { isTechDeskAssignee } from "@/lib/product-scope";
import { cn } from "@/lib/utils";
import { useDesignTicketStore } from "@/stores/useDesignTicketStore";
import { useTicketStore } from "@/stores/useTicketStore";
import { useUserStore } from "@/stores";
import type { DesignTicket } from "@/types/design-ticket";

type TechAssigneeOption = { id: string; name: string };

export function CrmTicketSupportDeskAction({
  ticket,
  actorName,
  className,
  size = "sm",
  /** Prefer CRM Support Desk routes when cloning from CRM Ticket Tracking. */
  preferCrm = true,
}: {
  ticket: Pick<DesignTicket, "id" | "supportTicketId">;
  actorName: string;
  className?: string;
  size?: "sm" | "default";
  preferCrm?: boolean;
}) {
  const navigate = useNavigate();
  const linkToSupportDesk = useDesignTicketStore((s) => s.linkToSupportDesk);
  const live = useDesignTicketStore((s) => s.getById(ticket.id));
  const supportTicketId = live?.supportTicketId ?? ticket.supportTicketId;
  const users = useUserStore((s) => s.users);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [assigneeId, setAssigneeId] = useState("");
  const [remoteAssignees, setRemoteAssignees] = useState<TechAssigneeOption[]>([]);

  const storeAssignees = useMemo(
    () =>
      users
        .filter((user) => isTechDeskAssignee(user))
        .map((user) => ({ id: user.id, name: user.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users],
  );
  const assignees = remoteAssignees.length > 0 ? remoteAssignees : storeAssignees;

  useEffect(() => {
    if (!pickerOpen) return;
    let cancelled = false;
    void listTechDeskAssignees()
      .then((rows) => {
        if (cancelled) return;
        setRemoteAssignees(
          rows
            .map((row) => ({ id: row.id, name: row.name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      })
      .catch(() => {
        if (!cancelled) setRemoteAssignees([]);
      });
    return () => {
      cancelled = true;
    };
  }, [pickerOpen]);

  function openSupportDesk(id: string) {
    const support = useTicketStore.getState().getById(id);
    const useCrm = preferCrm || (support ? isCrmTicket(support) : true);
    if (useCrm) {
      void navigate({ to: "/crm/support/$ticketId", params: { ticketId: id } });
    } else {
      void navigate({ to: "/support/$ticketId", params: { ticketId: id } });
    }
  }

  async function confirmAdd() {
    if (!assigneeId) {
      toast.error("Choose a tech executive");
      return;
    }
    setBusy(true);
    try {
      const result = await linkToSupportDesk(ticket.id, actorName, assigneeId);
      if (!result) {
        toast.error("Could not add to Support Desk");
        return;
      }
      if (result.alreadyLinked) {
        toast.message(`Already linked to ${result.supportTicketId}`);
      } else {
        toast.success(`Cloned to Support Desk as ${result.supportTicketId}`);
      }
      setPickerOpen(false);
      openSupportDesk(result.supportTicketId);
    } finally {
      setBusy(false);
    }
  }

  if (supportTicketId) {
    return (
      <Button
        type="button"
        size={size}
        variant="outline"
        className={cn("h-8 gap-1.5 text-xs", className)}
        onClick={() => openSupportDesk(supportTicketId)}
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Support Desk {supportTicketId}
      </Button>
    );
  }

  return (
    <>
      <Button
        type="button"
        size={size}
        variant="outline"
        className={cn(
          "h-8 gap-1.5 border-violet-500/30 bg-violet-500/5 text-xs text-violet-700 hover:bg-violet-500/10 dark:text-violet-300",
          className,
        )}
        disabled={busy}
        onClick={() => {
          setAssigneeId("");
          setPickerOpen(true);
        }}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LifeBuoy className="h-3.5 w-3.5" />}
        Add to Support Desk
      </Button>
      <EntityFormModal
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Add to Support Desk"
        submitLabel={busy ? "Adding…" : "Add to Support Desk"}
        submitDisabled={busy || !assigneeId}
        onSubmit={confirmAdd}
      >
        <label className="text-xs font-medium">
          Tech executive
          <select
            className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
            value={assigneeId}
            onChange={(event) => setAssigneeId(event.target.value)}
          >
            <option value="">Select a tech executive</option>
            {assignees.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
        </label>
        {assignees.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No active tech executives are available. Add a tech-team login in Command Center first.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Only tech executives can be assigned to Support Desk tickets.
          </p>
        )}
      </EntityFormModal>
    </>
  );
}
