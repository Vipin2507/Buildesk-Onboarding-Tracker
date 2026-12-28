import { useEffect, useState, type ReactNode } from "react";

import { AppLoadingScreen } from "@/components/app-loading-screen";
import { mergeMissingChecklistSections } from "@/data/master-seed";
import type { MasterChecklistItemDef } from "@/types";

import {
  getIntegrationsBundle,
  getLaborBundle,
  getVendorBundle,
  listActivity,
  listAllAttachments,
  listAllChecklist,
  listAllNotes,
  listAllOtherCharges,
  listAllProgress,
  listAllUploads,
  listAllCustomerAppConfigs,
  listCompanies,
  listDocuments,
  listEmployees,
  listProjects,
  listPostSalesProjects,
  listTickets,
  listTicketActivities,
  listTraining,
  listUsers,
  listNotifications,
  getAppConfig,
  setAppConfig,
  getAutomationLogs,
  listFollowUpTasks,
  listErpFollowUpTasks,
  listClientVisits,
  listErpMeetings,
  listModuleSubscriptions,
  listModuleSubscriptionEvents,
  listCrmEvents,
  ensureCompanyPortals,
  listCrmAccounts,
  listCrmOnboardingRecords,
  upsertCrmOnboardingRecord,
  listDesignTickets,
  listChatSessions,
  listBookingAppointments,
  listBookingEventTypes,
  listBookingAvailability,
  listBookingBlocks,
} from "@/lib/api";
import {
  flushAutomationConfigPersistence,
  isMasterConfigPersistReady,
  markAutomationConfigPersistReady,
  markMasterConfigPersistReady,
  persistMasterConfigNow,
  resetAutomationConfigPersistReady,
  resetMasterConfigPersistReady,
  wireConfigPersistence,
} from "@/lib/config-persistence";
import { isAdminRoleKey } from "@/lib/permissions";
import { isCrmUser } from "@/lib/product-scope";
import { mapTicket, mapTicketActivity } from "@/lib/tickets";
import {
  useActivityStore,
  useAuthStore,
  useCompanyStore,
  useDocumentStore,
  useEmployeeStore,
  useIntegrationStore,
  useLaborStore,
  useNotesAttachmentsStore,
  useNotificationStore,
  useOnboardingStore,
  usePostSalesStore,
  useProjectProgressStore,
  useProjectStore,
  useTicketStore,
  useTrainingStore,
  useUserStore,
  useVendorStore,
  useMasterStore,
  useSettingsStore,
  useCrmTaskStore,
  useErpTaskStore,
  useClientVisitStore,
  useErpMeetingStore,
  useCrmEventStore,
  useCrmAccountStore,
  useCrmOnboardingStore,
} from "@/stores";
import { useCompanyPortalStore } from "@/stores/useCompanyPortalStore";
import { useDesignTicketStore } from "@/stores/useDesignTicketStore";
import { useChatStore } from "@/stores/useChatStore";
import { useBookingStore } from "@/stores/useBookingStore";
import { hydrateAutomationFromServer, useAutomationStore } from "@/stores/useAutomationStore";
import {
  hydrateCrmAutomationFromServer,
  useCrmAutomationStore,
} from "@/stores/useCrmAutomationStore";
import { hydrateCrmSettingsFromServer } from "@/stores/useCrmSettingsStore";
import { hydrateCrmMasterFromServer, useCrmMasterStore } from "@/stores/useCrmMasterStore";
import type { CrmOnboardingRecord } from "@/types/crm-onboarding";
import type { AutomationLogWire } from "@/types/automation";
import { wireToAutomationLogs } from "@/lib/automation-log-sync";
import { rehydrateAllStores } from "@/stores/rehydrate";

function readLegacyCrmOnboarding(): CrmOnboardingRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("buildesk-crm-onboarding-v1");
    if (!raw) return [];
    const parsed = JSON.parse(raw) as {
      state?: { records?: CrmOnboardingRecord[] };
      records?: CrmOnboardingRecord[];
    };
    const records = parsed.state?.records ?? parsed.records;
    return Array.isArray(records) ? records : [];
  } catch {
    return [];
  }
}

async function hydrateErpMasterFromServer(master: unknown, role: string) {
  if (master && typeof master === "object" && Object.keys(master).length) {
    const record = master as {
      checklistItems?: MasterChecklistItemDef[];
      templates?: unknown;
    };
    const incoming = Array.isArray(record.checklistItems) ? record.checklistItems : null;
    const merged = incoming ? mergeMissingChecklistSections(incoming) : null;
    const next: Record<string, unknown> = merged ? { ...record, checklistItems: merged } : { ...record };
    const serverHasTemplates = Array.isArray(record.templates);
    if (!serverHasTemplates) {
      next.templates = useMasterStore.getState().templates;
    }
    useMasterStore.setState((s) => ({ ...s, ...next }));
    markMasterConfigPersistReady();
    const checklistGrew = Boolean(merged && incoming && merged.length !== incoming.length);
    if ((checklistGrew || !serverHasTemplates) && isAdminRoleKey(role)) {
      await persistMasterConfigNow().catch((err) => {
        console.warn("[bootstrap] persist merged master catalog failed", err);
      });
    }
    return;
  }
  if (master && typeof master === "object" && isAdminRoleKey(role)) {
    markMasterConfigPersistReady();
    await persistMasterConfigNow().catch((err) => {
      console.warn("[bootstrap] seed master config failed", err);
    });
    return;
  }
  console.warn("[bootstrap] ERP master catalog unavailable; keeping local catalog until reload");
  markMasterConfigPersistReady();
}

/**
 * After session hydrate, pull authoritative data from SQLite into Zustand caches
 * so existing screens work against the server-backed dataset.
 */
export function ServerDataBootstrap({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const [ready, setReady] = useState(!user);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    wireConfigPersistence();
  }, []);

  useEffect(() => {
    if (!user) {
      resetAutomationConfigPersistReady();
      resetMasterConfigPersistReady();
      setReady(true);
      return;
    }
    let cancelled = false;
    setReady(false);
    setError(null);
    // Block automation/master config writes until SQLite hydrate/seed finishes.
    resetAutomationConfigPersistReady();
    resetMasterConfigPersistReady();

    (async () => {
      let shown = false;
      const showApp = () => {
        if (cancelled || shown) return;
        shown = true;
        setReady(true);
      };
      try {
        await rehydrateAllStores();
        if (cancelled) return;
        const crmUser = isCrmUser(user);
        const loaded = await (async () => {
          if (crmUser) {
            const [
              users,
              notifications,
              followUpTasks,
              crmAccounts,
              crmOnboarding,
              crmSettings,
              crmMaster,
              crmAutomation,
            ] = await Promise.all([
              listUsers()
                .then((u) => ({ ok: true as const, users: u }))
                .catch(() => ({ ok: false as const, users: [] as Awaited<ReturnType<typeof listUsers>> })),
              listNotifications({ data: { limit: 80 } }).catch(() => []),
              listFollowUpTasks({ data: {} }).catch(() => []),
              listCrmAccounts().catch((err) => {
                console.warn("[bootstrap] listCrmAccounts failed", err);
                return null;
              }),
              listCrmOnboardingRecords().catch((err) => {
                console.warn("[bootstrap] listCrmOnboardingRecords failed", err);
                return null;
              }),
              getAppConfig({ data: { key: "crm-settings" } }).catch(() => ({})),
              getAppConfig({ data: { key: "crm-master" } }).catch(() => ({})),
              getAppConfig({ data: { key: "crm-automation" } }).catch((err) => {
                console.warn("[bootstrap] getAppConfig(crm-automation) failed", err);
                return null;
              }),
            ]);
            if (cancelled) return null;
            if (users.ok) useUserStore.setState({ users: users.users });
            useNotificationStore.setState({ notifications });
            useCrmTaskStore.setState({ tasks: followUpTasks });
            if (crmAccounts) useCrmAccountStore.getState().hydrateAccounts(crmAccounts);
            if (crmOnboarding) useCrmOnboardingStore.getState().hydrateRecords(crmOnboarding);
            showApp();
            const [
              companies,
              projects,
              employees,
              tickets,
              ticketActivities,
              training,
              activity,
              vendors,
              labor,
              documents,
              integrations,
              postSales,
              master,
              settings,
              automation,
              notes,
              attachments,
              checklist,
              charges,
              uploads,
              progressRows,
              customerApps,
              erpFollowUpTasks,
              clientVisits,
              erpMeetings,
              moduleSubscriptions,
              subscriptionEvents,
              crmEvents,
              portalAccess,
              designTickets,
              chatSessions,
              bookingEventTypes,
              bookingAppointments,
              bookingAvailability,
              bookingBlocks,
            ] = await Promise.all([
              listCompanies().catch((err) => {
                console.warn("[bootstrap] listCompanies failed", err);
                return [];
              }),
              listProjects({ data: {} }).catch((err) => {
                console.warn("[bootstrap] listProjects failed", err);
                return [];
              }),
              listEmployees().catch((err) => {
                console.warn("[bootstrap] listEmployees failed", err);
                return [];
              }),
              listTickets().catch((err) => {
                console.warn("[bootstrap] listTickets failed", err);
                return [];
              }),
              listTicketActivities({ data: {} }).catch(() => []),
              listTraining().catch(() => []),
              listActivity({ data: { limit: 100 } }).catch(() => []),
              getVendorBundle().catch(() => ({
                materials: [],
                suppliers: [],
                contractors: [],
                purchaseOrders: [],
                workOrders: [],
                boqs: [],
                approvalFlows: [],
              })),
              getLaborBundle().catch(() => ({ labor: [], attendance: [] })),
              listDocuments().catch(() => []),
              getIntegrationsBundle().catch(() => ({ integrations: [], triggers: [] })),
              listPostSalesProjects({ data: {} }).catch(() => []),
              getAppConfig({ data: { key: "master" } }).catch((err) => {
                console.warn("[bootstrap] getAppConfig(master) failed", err);
                return null;
              }),
              getAppConfig({ data: { key: "settings" } }).catch(() => ({})),
              getAppConfig({ data: { key: "automation" } }).catch((err) => {
                console.warn("[bootstrap] getAppConfig(automation) failed", err);
                return null;
              }),
              listAllNotes().catch(() => []),
              listAllAttachments().catch(() => []),
              listAllChecklist().catch(() => []),
              listAllOtherCharges().catch(() => []),
              listAllUploads().catch(() => []),
              listAllProgress().catch(() => []),
              listAllCustomerAppConfigs().catch(() => []),
              listErpFollowUpTasks({ data: {} }).catch(() => []),
              listClientVisits({ data: {} }).catch(() => []),
              listErpMeetings({ data: {} }).catch(() => []),
              listModuleSubscriptions({ data: {} }).catch(() => []),
              listModuleSubscriptionEvents({ data: {} }).catch(() => []),
              listCrmEvents({ data: { limit: 200 } }).catch(() => []),
              ensureCompanyPortals().catch(() => []),
              listDesignTickets({ data: {} }).catch((err) => {
                console.warn("[bootstrap] listDesignTickets failed", err);
                return null;
              }),
              listChatSessions().catch((err) => {
                console.warn("[bootstrap] listChatSessions failed", err);
                return null;
              }),
              listBookingEventTypes({ data: {} }).catch((err) => {
                console.warn("[bootstrap] listBookingEventTypes failed", err);
                return null;
              }),
              listBookingAppointments({ data: {} }).catch((err) => {
                console.warn("[bootstrap] listBookingAppointments failed", err);
                return null;
              }),
              listBookingAvailability({ data: {} }).catch((err) => {
                console.warn("[bootstrap] listBookingAvailability failed", err);
                return null;
              }),
              listBookingBlocks({ data: {} }).catch((err) => {
                console.warn("[bootstrap] listBookingBlocks failed", err);
                return null;
              }),
            ]);
            if (cancelled) return null;
            return {
              companies,
              projects,
              employees,
              users,
              tickets,
              ticketActivities,
              training,
              activity,
              notifications,
              vendors,
              labor,
              documents,
              integrations,
              postSales,
              master,
              settings,
              automation,
              crmAutomation,
              crmSettings,
              crmMaster,
              notes,
              attachments,
              checklist,
              charges,
              uploads,
              progressRows,
              customerApps,
              followUpTasks,
              erpFollowUpTasks,
              clientVisits,
              erpMeetings,
              moduleSubscriptions,
              subscriptionEvents,
              crmEvents,
              portalAccess,
              crmAccounts,
              crmOnboarding,
              designTickets,
              chatSessions,
              bookingEventTypes,
              bookingAppointments,
              bookingAvailability,
              bookingBlocks,
            };
          }

          const [
            companies,
            projects,
            employees,
            users,
            tickets,
            activity,
            notifications,
            master,
            settings,
          ] = await Promise.all([
            listCompanies(),
            listProjects({ data: {} }),
            listEmployees(),
            listUsers()
              .then((u) => ({ ok: true as const, users: u }))
              .catch(() => ({ ok: false as const, users: [] as Awaited<ReturnType<typeof listUsers>> })),
            listTickets(),
            listActivity({ data: { limit: 100 } }),
            listNotifications({ data: { limit: 80 } }).catch(() => []),
            getAppConfig({ data: { key: "master" } }).catch((err) => {
              console.warn("[bootstrap] getAppConfig(master) failed", err);
              return null;
            }),
            getAppConfig({ data: { key: "settings" } }).catch(() => ({})),
          ]);
          if (cancelled) return null;
          useCompanyStore.setState({ companies });
          useProjectStore.setState({ projects });
          useEmployeeStore.setState({ employees });
          if (users.ok) useUserStore.setState({ users: users.users });
          useTicketStore.setState({
            tickets: tickets.map((t) => mapTicket(t as Record<string, unknown>)),
            activities: [],
          });
          useActivityStore.setState({ activities: activity });
          useNotificationStore.setState({ notifications });
          await hydrateErpMasterFromServer(master, user.role);
          if (cancelled) return null;
          showApp();
          const [
            ticketActivities,
            training,
            vendors,
            labor,
            documents,
            integrations,
            postSales,
            automation,
            crmAutomation,
            crmSettings,
            crmMaster,
            notes,
            attachments,
            checklist,
            charges,
            uploads,
            progressRows,
            customerApps,
            followUpTasks,
            erpFollowUpTasks,
            clientVisits,
            erpMeetings,
            moduleSubscriptions,
            subscriptionEvents,
            crmEvents,
            portalAccess,
            crmAccounts,
            crmOnboarding,
            designTickets,
            chatSessions,
            bookingEventTypes,
            bookingAppointments,
            bookingAvailability,
            bookingBlocks,
          ] = await Promise.all([
            listTicketActivities({ data: {} }).catch(() => []),
            listTraining().catch(() => []),
            getVendorBundle(),
            getLaborBundle(),
            listDocuments(),
            getIntegrationsBundle(),
            listPostSalesProjects({ data: {} }),
            getAppConfig({ data: { key: "automation" } }).catch((err) => {
              console.warn("[bootstrap] getAppConfig(automation) failed", err);
              return null;
            }),
            getAppConfig({ data: { key: "crm-automation" } }).catch((err) => {
              console.warn("[bootstrap] getAppConfig(crm-automation) failed", err);
              return null;
            }),
            getAppConfig({ data: { key: "crm-settings" } }).catch(() => ({})),
            getAppConfig({ data: { key: "crm-master" } }).catch(() => ({})),
            listAllNotes().catch(() => []),
            listAllAttachments().catch(() => []),
            listAllChecklist().catch(() => []),
            listAllOtherCharges().catch(() => []),
            listAllUploads().catch(() => []),
            listAllProgress().catch(() => []),
            listAllCustomerAppConfigs().catch(() => []),
            listFollowUpTasks({ data: {} }).catch(() => []),
            listErpFollowUpTasks({ data: {} }).catch(() => []),
            listClientVisits({ data: {} }).catch(() => []),
            listErpMeetings({ data: {} }).catch(() => []),
            listModuleSubscriptions({ data: {} }).catch(() => []),
            listModuleSubscriptionEvents({ data: {} }).catch(() => []),
            listCrmEvents({ data: { limit: 200 } }).catch(() => []),
            ensureCompanyPortals().catch(() => []),
            listCrmAccounts().catch((err) => {
              console.warn("[bootstrap] listCrmAccounts failed", err);
              return null;
            }),
            listCrmOnboardingRecords().catch((err) => {
              console.warn("[bootstrap] listCrmOnboardingRecords failed", err);
              return null;
            }),
            listDesignTickets({ data: {} }).catch((err) => {
              console.warn("[bootstrap] listDesignTickets failed", err);
              return null;
            }),
            listChatSessions().catch((err) => {
              console.warn("[bootstrap] listChatSessions failed", err);
              return null;
            }),
            listBookingEventTypes({ data: {} }).catch((err) => {
              console.warn("[bootstrap] listBookingEventTypes failed", err);
              return null;
            }),
            listBookingAppointments({ data: {} }).catch((err) => {
              console.warn("[bootstrap] listBookingAppointments failed", err);
              return null;
            }),
            listBookingAvailability({ data: {} }).catch((err) => {
              console.warn("[bootstrap] listBookingAvailability failed", err);
              return null;
            }),
            listBookingBlocks({ data: {} }).catch((err) => {
              console.warn("[bootstrap] listBookingBlocks failed", err);
              return null;
            }),
          ]);
          if (cancelled) return null;
          return {
            companies,
            projects,
            employees,
            users,
            tickets,
            ticketActivities,
            training,
            activity,
            notifications,
            vendors,
            labor,
            documents,
            integrations,
            postSales,
            master,
            settings,
            automation,
            crmAutomation,
            crmSettings,
            crmMaster,
            notes,
            attachments,
            checklist,
            charges,
            uploads,
            progressRows,
            customerApps,
            followUpTasks,
            erpFollowUpTasks,
            clientVisits,
            erpMeetings,
            moduleSubscriptions,
            subscriptionEvents,
            crmEvents,
            portalAccess,
            crmAccounts,
            crmOnboarding,
            designTickets,
            chatSessions,
            bookingEventTypes,
            bookingAppointments,
            bookingAvailability,
            bookingBlocks,
          };
        })();
        if (!loaded) return;
        const {
          companies,
          projects,
          employees,
          users,
          tickets,
          ticketActivities,
          training,
          activity,
          notifications,
          vendors,
          labor,
          documents,
          integrations,
          postSales,
          master,
          settings,
          automation,
          crmAutomation,
          crmSettings,
          crmMaster,
          notes,
          attachments,
          checklist,
          charges,
          uploads,
          progressRows,
          customerApps,
          followUpTasks,
          erpFollowUpTasks,
          clientVisits,
          erpMeetings,
          moduleSubscriptions,
          subscriptionEvents,
          crmEvents,
          portalAccess,
          crmAccounts,
          crmOnboarding,
          designTickets,
          chatSessions,
          bookingEventTypes,
          bookingAppointments,
          bookingAvailability,
          bookingBlocks,
        } = loaded;

        if (cancelled) return;

        useCompanyStore.setState({ companies });
        useProjectStore.setState({ projects });
        useEmployeeStore.setState({ employees });
        // Always apply server users (including empty) so deletes stay deleted — never fall back to seed.
        if (users.ok) useUserStore.setState({ users: users.users });
        useTicketStore.setState({
          tickets: tickets.map((t) => mapTicket(t as Record<string, unknown>)),
          activities: ticketActivities.map((a) =>
            mapTicketActivity(a as Record<string, unknown>),
          ),
        });
        useTrainingStore.setState({ sessions: training as never });
        useActivityStore.setState({ activities: activity });
        useNotificationStore.setState({ notifications });
        usePostSalesStore.setState({ projects: postSales });

        useNotesAttachmentsStore.setState({ notes, attachments });
        useOnboardingStore.setState({
          checklistItems: checklist.map((c) => ({
            ...c,
            notApplicable: c.notApplicable ?? false,
            source: c.source ?? "default",
            assigneeUserId: c.assigneeUserId ?? undefined,
            dueDate: c.dueDate ?? undefined,
          })),
          otherCharges: charges,
          uploads: uploads as never,
          customerAppConfigs: customerApps as never,
        });
        useProjectProgressStore.setState({
          byProjectId: Object.fromEntries(
            progressRows.map((p) => [
              p.projectId,
              {
                ...p,
                notApplicable: p.notApplicable ?? {},
              },
            ]),
          ),
        });

        try {
          const { recovered, enabled } = (
            await import("@/lib/migrate-post-sales-checklist-link")
          ).migratePostSalesChecklistLink();
          if (recovered > 0 || enabled > 0) {
            console.info(
              `[bootstrap] Post Sales checklist link: ${recovered} recovered, ${enabled} modules enabled`,
            );
          }
        } catch (err) {
          console.warn("[bootstrap] Post Sales checklist migration failed", err);
        }
        useCrmTaskStore.setState({ tasks: followUpTasks });
        useErpTaskStore.setState({ tasks: erpFollowUpTasks });
        useClientVisitStore.setState({ visits: clientVisits });
        useErpMeetingStore.setState({ meetings: erpMeetings });
        useCrmEventStore.setState({
          subscriptions: moduleSubscriptions,
          subscriptionEvents,
          events: crmEvents,
        });
        useCompanyPortalStore.getState().hydrateAccess(portalAccess);
        if (crmAccounts) {
          useCrmAccountStore.getState().hydrateAccounts(crmAccounts);
        }
        if (crmOnboarding) {
          if (crmOnboarding.length === 0) {
            // One-time: lift browser-local onboarding into SQLite so progress isn't lost.
            const local = readLegacyCrmOnboarding();
            if (local.length > 0) {
              useCrmOnboardingStore.getState().hydrateRecords(local);
              for (const record of local) {
                void upsertCrmOnboardingRecord({ data: record }).catch((err) => {
                  console.warn("[bootstrap] migrate crm onboarding failed", record.companyId, err);
                });
              }
              try {
                localStorage.removeItem("buildesk-crm-onboarding-v1");
              } catch {
                /* ignore */
              }
            } else {
              useCrmOnboardingStore.getState().hydrateRecords([]);
            }
          } else {
            useCrmOnboardingStore.getState().hydrateRecords(crmOnboarding);
            try {
              localStorage.removeItem("buildesk-crm-onboarding-v1");
            } catch {
              /* ignore */
            }
          }
          const repaired = useCrmOnboardingStore.getState().repairResetStagesFromAccountStatus();
          if (repaired > 0) {
            console.info(`[bootstrap] Restored go-live stage on ${repaired} CRM account(s)`);
          }
        } else {
          // Fetch failed — do not mark hydrated; blank ensure() must not wipe SQLite.
          console.warn(
            "[bootstrap] CRM onboarding records unavailable; progress sync paused until reload",
          );
        }
        if (designTickets) {
          useDesignTicketStore.getState().hydrateTickets(designTickets);
        }
        if (chatSessions) {
          useChatStore.getState().syncSessionsFromServer(chatSessions);
        }
        if (bookingEventTypes) {
          useBookingStore.getState().hydrateEventTypes(bookingEventTypes);
        }
        if (bookingAppointments) {
          useBookingStore.getState().hydrateAppointments(bookingAppointments);
        }
        if (bookingAvailability) {
          useBookingStore.getState().hydrateAvailability(bookingAvailability);
        }
        if (bookingBlocks) {
          useBookingStore.getState().hydrateBlocks(bookingBlocks);
        }
        useVendorStore.setState({
          materials: vendors.materials,
          suppliers: vendors.suppliers,
          contractors: vendors.contractors,
          purchaseOrders: vendors.purchaseOrders as never,
          workOrders: vendors.workOrders as never,
          boqs: vendors.boqs as never,
          approvalFlows: vendors.approvalFlows.map(
            (f: { id: string; name: string; stages: string[]; createdAt: string; updatedAt: string }) => ({
              id: f.id,
              name: f.name,
              stages: f.stages,
              createdAt: f.createdAt,
              updatedAt: f.updatedAt,
            }),
          ),
        });
        useLaborStore.setState({ labor: labor.labor, attendance: labor.attendance });
        useDocumentStore.setState({ templates: documents as never });
        useIntegrationStore.setState({
          integrations: integrations.integrations as never,
          triggers: integrations.triggers as never,
        });

        if (!isMasterConfigPersistReady()) {
          await hydrateErpMasterFromServer(master, user.role);
        }
        if (settings && typeof settings === "object" && Object.keys(settings).length > 1) {
          const { hydrateSettingsFromServer } = await import("@/stores/useSettingsStore");
          hydrateSettingsFromServer(settings as Record<string, unknown>);
        }
        if (crmSettings && typeof crmSettings === "object" && Object.keys(crmSettings).length > 0) {
          hydrateCrmSettingsFromServer(crmSettings as Record<string, unknown>);
        }
        if (crmMaster && typeof crmMaster === "object" && Object.keys(crmMaster).length > 0) {
          hydrateCrmMasterFromServer(crmMaster as Record<string, unknown>);
        } else if (isAdminRoleKey(user.role)) {
          // First-time setup: seed server from this admin's local master config.
          const { crmMasterSnapshot } = await import("@/stores/useCrmMasterStore");
          await setAppConfig({
            data: { key: "crm-master", value: crmMasterSnapshot() },
          }).catch(() => {});
        }
        if (isAdminRoleKey(user.role)) {
          const { syncMasterModuleLabelsToCompanies } = await import(
            "@/lib/sync-master-module-labels"
          );
          void syncMasterModuleLabelsToCompanies();
        }
        let automationConfigAuthoritative = false;
        if (automation === null) {
          // Fetch failed — do not overwrite durable server toggles with local defaults.
          console.warn("[bootstrap] ERP automation config unavailable; keeping local store only");
        } else if (automation && typeof automation === "object" && Object.keys(automation).length > 0) {
          hydrateAutomationFromServer(automation as Record<string, unknown>);
          useAutomationStore.getState().ensureDefaults();
          automationConfigAuthoritative = true;
          // If server was missing seed rules (e.g. company-created rules), sync merged rules to SQLite now
          const serverRules = (automation as { rules?: { id?: string }[] }).rules;
          const serverRuleIds = new Set(Array.isArray(serverRules) ? serverRules.map((r) => r?.id) : []);
          const needsSeedBackfill =
            !serverRuleIds.has("rule-company-created-email") ||
            !serverRuleIds.has("rule-company-created-whatsapp");
          if (needsSeedBackfill && isAdminRoleKey(user.role)) {
            const current = useAutomationStore.getState();
            await setAppConfig({
              data: {
                key: "automation",
                value: {
                  settings: current.settings,
                  endpoints: current.endpoints,
                  waha: current.waha,
                  healthCheck: current.healthCheck,
                  rules: current.rules,
                },
              },
            }).catch(() => {});
          }
        } else if (isAdminRoleKey(user.role)) {
          useAutomationStore.getState().ensureDefaults();
          const localAutomation = useAutomationStore.getState();
          await setAppConfig({
            data: {
              key: "automation",
              value: {
                settings: localAutomation.settings,
                endpoints: localAutomation.endpoints,
                waha: localAutomation.waha,
                healthCheck: localAutomation.healthCheck,
                rules: localAutomation.rules,
              },
            },
          }).catch(() => {});
          automationConfigAuthoritative = true;
        }

        let crmAutomationConfigAuthoritative = false;
        if (crmAutomation === null) {
          console.warn("[bootstrap] CRM automation config unavailable; keeping local store only");
        } else if (
          crmAutomation &&
          typeof crmAutomation === "object" &&
          Object.keys(crmAutomation).length > 0
        ) {
          hydrateCrmAutomationFromServer(crmAutomation as Record<string, unknown>);
          useCrmAutomationStore.getState().ensureDefaults();
          crmAutomationConfigAuthoritative = true;
        } else if (isAdminRoleKey(user.role)) {
          // Empty server only — seed from local after ensureDefaults so missing seed
          // rules exist, but never overwrite a non-empty SQLite row (handled above).
          useCrmAutomationStore.getState().ensureDefaults();
          const localCrmAutomation = useCrmAutomationStore.getState();
          await setAppConfig({
            data: {
              key: "crm-automation",
              value: {
                settings: localCrmAutomation.settings,
                endpoints: localCrmAutomation.endpoints,
                waha: localCrmAutomation.waha,
                healthCheck: localCrmAutomation.healthCheck,
                rules: localCrmAutomation.rules,
              },
            },
          }).catch(() => {});
          crmAutomationConfigAuthoritative = true;
        }

        // Allow toggle/settings writes only after authoritative hydrate (or empty seed).
        // Never mark a side ready on fetch failure — that lets stale local defaults clobber SQLite.
        if (!cancelled) {
          if (automationConfigAuthoritative || crmAutomationConfigAuthoritative) {
            markAutomationConfigPersistReady({
              erp: automationConfigAuthoritative,
              crm: crmAutomationConfigAuthoritative,
            });
            // Do not write-back after hydrate. Empty DB was already seeded with await
            // setAppConfig above; flushing here can push stale localStorage over SQLite
            // after deploy and reset toggles / edited rules.
            flushAutomationConfigPersistence({
              erp: false,
              crm: false,
            });
          } else {
            console.warn(
              "[bootstrap] automation config not authoritative; toggle persistence stays blocked",
            );
          }
        }

        if (isAdminRoleKey(user.role)) {
          const emptyLogs: AutomationLogWire[] = [];
          const [erpLogs, crmLogs] = await Promise.all([
            getAutomationLogs({ data: { key: "automation" } }).catch(() => emptyLogs),
            getAutomationLogs({ data: { key: "crm-automation" } }).catch(() => emptyLogs),
          ]);
          if (erpLogs.length > 0) {
            useAutomationStore.setState({ logs: wireToAutomationLogs(erpLogs).slice(0, 500) });
          }
          if (crmLogs.length > 0) {
            useCrmAutomationStore.setState({ logs: wireToAutomationLogs(crmLogs).slice(0, 500) });
          }
          const localErpLogs = useAutomationStore.getState().logs.length;
          const localCrmLogs = useCrmAutomationStore.getState().logs.length;
          if (
            (erpLogs.length === 0 && localErpLogs > 0) ||
            (crmLogs.length === 0 && localCrmLogs > 0)
          ) {
            const { migrateAutomationLogsToServer } = await import("@/lib/config-persistence");
            migrateAutomationLogsToServer();
          }
        }

        setReady(true);
        } catch (e) {
        if (!cancelled && !shown) {
          console.error(e);
          setError(e instanceof Error ? e.message : "Failed to load server data");
          setReady(false);
        } else if (!cancelled) {
          console.warn("[bootstrap] background load failed", e);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-medium text-destructive">Could not load workspace data</p>
        <p className="max-w-sm text-xs text-muted-foreground">{error}</p>
        <button
          type="button"
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
          onClick={() => {
            setError(null);
            setReady(false);
            // Trigger effect by forcing remount via state flip of user dependency —
            // re-run by briefly clearing ready and reloading.
            window.location.reload();
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!ready) {
    return (
      <AppLoadingScreen
        messages={
          isCrmUser(user)
            ? ["Opening CRM…", "Loading accounts…"]
            : ["Opening workspace…", "Loading companies…"]
        }
      />
    );
  }

  return <>{children}</>;
}
