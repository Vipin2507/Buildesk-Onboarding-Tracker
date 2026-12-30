import { useEffect } from "react";

import { listDesignTickets } from "@/server/api/design-tickets";
import { listNotifications } from "@/server/api/notifications";
import { ensureCompanyPortals } from "@/server/api/portal";
import { useCompanyStore } from "@/stores/useCompanyStore";
import { useCompanyPortalStore } from "@/stores/useCompanyPortalStore";
import { useDesignTicketStore } from "@/stores/useDesignTicketStore";
import { useNotificationStore } from "@/stores/useNotificationStore";

const POLL_MS = 3_000;

/** Keeps portal slugs, client tickets, and in-app notifications in sync for admins. */
export function DesignTicketBootstrap() {
  const companies = useCompanyStore((s) => s.companies);
  const hydrateAccess = useCompanyPortalStore((s) => s.hydrateAccess);
  const hydrateTickets = useDesignTicketStore((s) => s.hydrateTickets);
  const hydrateNotifications = useNotificationStore((s) => s.hydrateNotifications);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;

    async function sync() {
      if (inFlight) return;
      inFlight = true;
      try {
        const [tickets, notifications] = await Promise.all([
          listDesignTickets({ data: {} }),
          listNotifications({ data: { limit: 80 } }).catch(() => []),
        ]);
        if (cancelled) return;
        hydrateTickets(tickets);
        hydrateNotifications(notifications);
      } catch (e) {
        console.warn("[design tickets bootstrap]", e);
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
  }, [hydrateTickets, hydrateNotifications]);

  useEffect(() => {
    if (companies.length === 0) return;
    void ensureCompanyPortals()
      .then(hydrateAccess)
      .catch((e) => console.warn("[portal bootstrap]", e));
  }, [companies.length, hydrateAccess]);

  return null;
}
