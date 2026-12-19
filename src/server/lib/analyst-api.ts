import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";

import { ANALYST_API_SCOPES, type AnalystApiScope } from "@/lib/analyst-api";
import { ApiError, newId, nowIso } from "@/server/auth/session";
import { getDb, getSqlite } from "@/server/db/client";
import { analystApiKeys, analystApiUsage } from "@/server/db/schema";
import { requirePlatformOwner, writeAdminAudit } from "@/server/lib/command-center";
import {
  getCompanyPaymentsSnapshot,
  getProjectPaymentsSnapshot,
  listErpCompanyPaymentSummaries,
} from "@/server/lib/company-payments";
import {
  listAccountInstallmentsWithStatus,
  listAccountPaymentTransactions,
  queryPaymentListItems,
  summarizePaymentList,
} from "@/server/lib/crm-payments";

export type { AnalystApiScope };

export type AnalystApiKeyPublic = {
  id: string;
  name: string;
  analystName: string;
  analystEmail: string;
  keyPrefix: string;
  scopes: AnalystApiScope[];
  active: boolean;
  expiresAt?: string;
  lastUsedAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type AnalystApiUsageRow = {
  id: string;
  method: string;
  path: string;
  status: number;
  createdAt: string;
};

const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();
let schemaReady = false;

export function ensureAnalystApiSchema() {
  if (schemaReady) return;
  const sqlite = getSqlite();
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS analyst_api_keys (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      analyst_name TEXT NOT NULL,
      analyst_email TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      scopes_json TEXT NOT NULL DEFAULT '[]',
      active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      last_used_at TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS analyst_api_keys_hash_idx ON analyst_api_keys(key_hash);
    CREATE INDEX IF NOT EXISTS analyst_api_keys_prefix_idx ON analyst_api_keys(key_prefix);
    CREATE TABLE IF NOT EXISTS analyst_api_usage (
      id TEXT PRIMARY KEY NOT NULL,
      key_id TEXT NOT NULL REFERENCES analyst_api_keys(id) ON DELETE CASCADE,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      status INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS analyst_api_usage_key_idx ON analyst_api_usage(key_id);
    CREATE INDEX IF NOT EXISTS analyst_api_usage_created_idx ON analyst_api_usage(created_at);
  `);
  schemaReady = true;
}

function hashKey(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

function parseScopes(raw: string): AnalystApiScope[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((scope): scope is AnalystApiScope =>
      ANALYST_API_SCOPES.includes(scope as AnalystApiScope),
    );
  } catch {
    return [];
  }
}

function toPublic(row: typeof analystApiKeys.$inferSelect): AnalystApiKeyPublic {
  return {
    id: row.id,
    name: row.name,
    analystName: row.analystName,
    analystEmail: row.analystEmail,
    keyPrefix: row.keyPrefix,
    scopes: parseScopes(row.scopesJson),
    active: Boolean(row.active),
    expiresAt: row.expiresAt ?? undefined,
    lastUsedAt: row.lastUsedAt ?? undefined,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeScopes(scopes: string[]): AnalystApiScope[] {
  const next = ANALYST_API_SCOPES.filter((scope) => scopes.includes(scope));
  if (next.length === 0) throw new ApiError(400, "Choose CRM payments, ERP payments, or both");
  return next;
}

export function listAnalystApiKeys() {
  requirePlatformOwner();
  ensureAnalystApiSchema();
  return getDb()
    .select()
    .from(analystApiKeys)
    .all()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toPublic);
}

export function getAnalystApiKey(id: string) {
  requirePlatformOwner();
  ensureAnalystApiSchema();
  const row = getDb().select().from(analystApiKeys).where(eq(analystApiKeys.id, id)).get();
  if (!row) throw new ApiError(404, "API key not found");
  const usage = getDb()
    .select()
    .from(analystApiUsage)
    .where(eq(analystApiUsage.keyId, id))
    .orderBy(desc(analystApiUsage.createdAt))
    .all()
    .slice(0, 40)
    .map((item) => ({
      id: item.id,
      method: item.method,
      path: item.path,
      status: item.status,
      createdAt: item.createdAt,
    }));
  return { key: toPublic(row), usage };
}

export function createAnalystApiKey(input: {
  name: string;
  analystName: string;
  analystEmail: string;
  scopes: string[];
  expiresAt?: string;
}) {
  const actor = requirePlatformOwner();
  ensureAnalystApiSchema();
  const name = input.name.trim();
  const analystName = input.analystName.trim();
  const analystEmail = input.analystEmail.trim().toLowerCase();
  if (name.length < 2) throw new ApiError(400, "Key name is required");
  if (analystName.length < 2) throw new ApiError(400, "Analyst name is required");
  if (!analystEmail.includes("@")) throw new ApiError(400, "Analyst email is required");
  const scopes = normalizeScopes(input.scopes);
  const secret = `bd_live_${randomBytes(24).toString("hex")}`;
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(analystApiKeys)
    .values({
      id,
      name,
      analystName,
      analystEmail,
      keyPrefix: secret.slice(0, 16),
      keyHash: hashKey(secret),
      scopesJson: JSON.stringify(scopes),
      active: true,
      expiresAt: input.expiresAt?.trim() || null,
      createdBy: actor.name,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  writeAdminAudit(actor, "api-key.create", "analyst-api-key", id, { name, analystEmail, scopes });
  const row = getDb().select().from(analystApiKeys).where(eq(analystApiKeys.id, id)).get()!;
  return { key: toPublic(row), secret };
}

export function updateAnalystApiKey(
  id: string,
  input: { name?: string; analystName?: string; analystEmail?: string; scopes?: string[]; active?: boolean; expiresAt?: string | null },
) {
  const actor = requirePlatformOwner();
  ensureAnalystApiSchema();
  const row = getDb().select().from(analystApiKeys).where(eq(analystApiKeys.id, id)).get();
  if (!row) throw new ApiError(404, "API key not found");
  const now = nowIso();
  getDb()
    .update(analystApiKeys)
    .set({
      name: input.name?.trim() || row.name,
      analystName: input.analystName?.trim() || row.analystName,
      analystEmail: input.analystEmail?.trim().toLowerCase() || row.analystEmail,
      scopesJson: input.scopes ? JSON.stringify(normalizeScopes(input.scopes)) : row.scopesJson,
      active: input.active ?? row.active,
      expiresAt: input.expiresAt === undefined ? row.expiresAt : input.expiresAt?.trim() || null,
      updatedAt: now,
    })
    .where(eq(analystApiKeys.id, id))
    .run();
  writeAdminAudit(actor, "api-key.update", "analyst-api-key", id, { active: input.active });
  return toPublic(getDb().select().from(analystApiKeys).where(eq(analystApiKeys.id, id)).get()!);
}

export function rotateAnalystApiKey(id: string) {
  const actor = requirePlatformOwner();
  ensureAnalystApiSchema();
  const row = getDb().select().from(analystApiKeys).where(eq(analystApiKeys.id, id)).get();
  if (!row) throw new ApiError(404, "API key not found");
  const secret = `bd_live_${randomBytes(24).toString("hex")}`;
  const now = nowIso();
  getDb()
    .update(analystApiKeys)
    .set({
      keyPrefix: secret.slice(0, 16),
      keyHash: hashKey(secret),
      active: true,
      updatedAt: now,
    })
    .where(eq(analystApiKeys.id, id))
    .run();
  writeAdminAudit(actor, "api-key.rotate", "analyst-api-key", id, { name: row.name });
  return {
    key: toPublic(getDb().select().from(analystApiKeys).where(eq(analystApiKeys.id, id)).get()!),
    secret,
  };
}

export function deleteAnalystApiKey(id: string) {
  const actor = requirePlatformOwner();
  ensureAnalystApiSchema();
  const row = getDb().select().from(analystApiKeys).where(eq(analystApiKeys.id, id)).get();
  if (!row) throw new ApiError(404, "API key not found");
  getDb().delete(analystApiKeys).where(eq(analystApiKeys.id, id)).run();
  writeAdminAudit(actor, "api-key.delete", "analyst-api-key", id, { name: row.name });
  return { ok: true };
}

function readPresentedKey(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return request.headers.get("x-api-key")?.trim() ?? "";
}

function allowRequest(keyId: string) {
  const now = Date.now();
  const recent = (hits.get(keyId) ?? []).filter((stamp) => now - stamp < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) return false;
  recent.push(now);
  hits.set(keyId, recent);
  return true;
}

function recordUsage(keyId: string, method: string, path: string, status: number) {
  const db = getDb();
  db.insert(analystApiUsage)
    .values({ id: newId(), keyId, method, path, status, createdAt: nowIso() })
    .run();
  db.update(analystApiKeys).set({ lastUsedAt: nowIso() }).where(eq(analystApiKeys.id, keyId)).run();
  const old = db
    .select({ id: analystApiUsage.id })
    .from(analystApiUsage)
    .where(eq(analystApiUsage.keyId, keyId))
    .orderBy(desc(analystApiUsage.createdAt))
    .all()
    .slice(200);
  for (const row of old) {
    db.delete(analystApiUsage).where(eq(analystApiUsage.id, row.id)).run();
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, x-api-key, content-type",
      "access-control-allow-methods": "GET, OPTIONS",
    },
  });
}

function requireScope(scopes: AnalystApiScope[], scope: AnalystApiScope) {
  if (!scopes.includes(scope)) throw new ApiError(403, `This key cannot read ${scope.replace("_", " ")}`);
}

function crmPaymentsPayload() {
  const db = getDb();
  const { rows, total } = queryPaymentListItems(db, { unpaged: true }, null);
  const summary = summarizePaymentList(db, {}, null);
  return { generatedAt: nowIso(), product: "crm", total, summary, rows };
}

function erpPaymentsPayload() {
  const data = listErpCompanyPaymentSummaries();
  return { generatedAt: nowIso(), product: "erp", total: data.rows.length, summary: data.summary, rows: data.rows };
}

function crmAccountPayload(accountId: string) {
  const db = getDb();
  const { rows } = queryPaymentListItems(db, { unpaged: true }, null);
  const account = rows.find((row) => row.id === accountId);
  if (!account) throw new ApiError(404, "CRM account not found");
  const transactions = listAccountPaymentTransactions(db, accountId).map(({ image: _image, ...row }) => row);
  return {
    generatedAt: nowIso(),
    product: "crm",
    account,
    installments: listAccountInstallmentsWithStatus(db, accountId) ?? [],
    transactions,
  };
}

export async function handleAnalystPaymentsRequest(request: Request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return json({ ok: true });
  if (request.method !== "GET") return json({ error: "Use GET" }, 405);

  ensureAnalystApiSchema();
  const secret = readPresentedKey(request);
  if (!secret) return json({ error: "Send the API key as Authorization: Bearer <key> or X-Api-Key" }, 401);

  const row = getDb().select().from(analystApiKeys).where(eq(analystApiKeys.keyHash, hashKey(secret))).get();
  if (!row || !row.active) return json({ error: "API key is invalid or revoked" }, 401);
  if (row.expiresAt && row.expiresAt < nowIso()) return json({ error: "API key has expired" }, 401);
  if (!allowRequest(row.id)) return json({ error: "Rate limit is 60 requests per minute" }, 429);

  const scopes = parseScopes(row.scopesJson);
  try {
    let payload: unknown;
    const path = url.pathname.replace(/\/+$/, "");
    if (path === "/api/v1/payments") {
      payload = {
        generatedAt: nowIso(),
        crm: scopes.includes("crm_payments") ? crmPaymentsPayload() : null,
        erp: scopes.includes("erp_payments") ? erpPaymentsPayload() : null,
      };
    } else if (path === "/api/v1/payments/crm") {
      requireScope(scopes, "crm_payments");
      payload = crmPaymentsPayload();
    } else if (path.startsWith("/api/v1/payments/crm/")) {
      requireScope(scopes, "crm_payments");
      payload = crmAccountPayload(decodeURIComponent(path.slice("/api/v1/payments/crm/".length)));
    } else if (path === "/api/v1/payments/erp") {
      requireScope(scopes, "erp_payments");
      payload = erpPaymentsPayload();
    } else if (path.startsWith("/api/v1/payments/erp/companies/")) {
      requireScope(scopes, "erp_payments");
      const companyId = decodeURIComponent(path.slice("/api/v1/payments/erp/companies/".length));
      payload = { generatedAt: nowIso(), product: "erp", ...getCompanyPaymentsSnapshot(companyId) };
    } else if (path.startsWith("/api/v1/payments/erp/projects/")) {
      requireScope(scopes, "erp_payments");
      const projectId = decodeURIComponent(path.slice("/api/v1/payments/erp/projects/".length));
      payload = { generatedAt: nowIso(), product: "erp", ...getProjectPaymentsSnapshot(projectId) };
    } else {
      recordUsage(row.id, request.method, url.pathname, 404);
      return json({ error: "Unknown payments endpoint" }, 404);
    }
    recordUsage(row.id, request.method, url.pathname, 200);
    return json(payload);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const message = error instanceof ApiError ? error.message : "Could not load payment data";
    recordUsage(row.id, request.method, url.pathname, status);
    return json({ error: message }, status);
  }
}
