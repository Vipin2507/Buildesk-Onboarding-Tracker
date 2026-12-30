import { useEffect } from "react";

import { listTicketActivities, listTickets } from "@/lib/api";
import { isTransientFetchError } from "@/lib/sync";
import { mapTicket, mapTicketActivity } from "@/lib/tickets";
import { useTicketStore } from "@/stores/useTicketStore";

const POLL_MS = 3_000;

/** Keeps Support Desk tickets current for other executives and admins. */
export function SupportTicketBootstrap() {
  const hydrateTickets = useTicketStore((s) => s.hydrateTickets);
  const setActivities = useTicketStore((s) => s.setActivities);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;

    async function sync() {
      if (inFlight) return;
      inFlight = true;
      try {
        const [tickets, activities] = await Promise.all([
          listTickets(),
          listTicketActivities({ data: {} }).catch(() => []),
        ]);
        if (cancelled) return;
        hydrateTickets(tickets.map((ticket) => mapTicket(ticket as Record<string, unknown>)));
        setActivities(activities.map((activity) => mapTicketActivity(activity as Record<string, unknown>)));
      } catch (error) {
        if (!isTransientFetchError(error)) {
          console.warn("[support tickets bootstrap]", error);
        }
      } finally {
        inFlight = false;
      }
    }

    function syncWhenVisible() {
      if (document.visibilityState === "visible") void sync();
    }

    void sync();
    const timer = window.setInterval(() => void sync(), POLL_MS);
    window.addEventListener("focus", syncWhenVisible);
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", syncWhenVisible);
      document.removeEventListener("visibilitychange", syncWhenVisible);
    };
  }, [hydrateTickets, setActivities]);

  return null;
}
