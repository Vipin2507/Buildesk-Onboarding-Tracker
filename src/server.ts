import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { applyPortalIframeHeaders } from "./lib/portal-iframe-headers";
import { handleCrmQueryFileRequest } from "./server/lib/crm-query-file-storage";
import {
  handlePaymentRemarkFileRequest,
  handlePaymentTransactionFileRequest,
} from "./server/lib/crm-payment-remark-storage";
import { handleDbBackupRequest } from "./server/lib/db-backup-storage";
import { handleCrmAccountDocumentRequest } from "./server/lib/crm-account-document-storage";
import { handleProjectFileRequest } from "./server/lib/project-file-storage";
import { handleAnalystPaymentsRequest } from "./server/lib/analyst-api";
import { startCrmReminderScheduler } from "./server/crm-reminder-scheduler";
import { startCrmUsageScheduler } from "./server/crm-usage-scheduler";
import { startDbBackupScheduler } from "./server/db-backup-scheduler";

startCrmReminderScheduler();
startCrmUsageScheduler();
startDbBackupScheduler();

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/** Stop browsers from pinning an old HTML shell that points at stale JS after deploy. */
function applyHtmlNoCacheHeaders(response: Response): Response {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return response;
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
  headers.set("Pragma", "no-cache");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/crm-query-files/")) {
        return handleCrmQueryFileRequest(request);
      }
      if (url.pathname.startsWith("/api/crm-payment-remark-files/")) {
        return handlePaymentRemarkFileRequest(request);
      }
      if (url.pathname.startsWith("/api/crm-payment-transaction-files/")) {
        return handlePaymentTransactionFileRequest(request);
      }
      if (url.pathname.startsWith("/api/project-files/")) {
        return handleProjectFileRequest(request);
      }
      if (url.pathname.startsWith("/api/crm-account-documents/")) {
        return handleCrmAccountDocumentRequest(request);
      }
      if (url.pathname.startsWith("/api/db-backups/")) {
        return handleDbBackupRequest(request);
      }
      if (url.pathname === "/api/v1/payments" || url.pathname.startsWith("/api/v1/payments/")) {
        return handleAnalystPaymentsRequest(request);
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      const withPortal = applyPortalIframeHeaders(normalized, url.pathname);
      return applyHtmlNoCacheHeaders(withPortal);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
