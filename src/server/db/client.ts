import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

import * as schema from "./schema";
import { getProjectRoot, loadAppDotEnv, resolveDbPath } from "./resolve-db-path";

loadAppDotEnv();

let _db: ReturnType<typeof drizzle<typeof schema>> | null = null;
let _sqlite: Database.Database | null = null;
let _loggedDbPath = false;

export { getProjectRoot, resolveDbPath };

export function getSqlite() {
  if (_sqlite) return _sqlite;
  const dbPath = resolveDbPath();
  if (!_loggedDbPath) {
    console.log(`[buildesk] SQLite database: ${dbPath}`);
    _loggedDbPath = true;
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  _sqlite = new Database(dbPath);
  _sqlite.pragma("journal_mode = WAL");
  _sqlite.pragma("foreign_keys = ON");
  const userTable = _sqlite
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='users'`)
    .get() as { name: string } | undefined;
  if (userTable) {
    const columns = _sqlite.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
    if (!columns.some((column) => column.name === "tech_desk")) {
      _sqlite.exec(`ALTER TABLE users ADD COLUMN tech_desk INTEGER NOT NULL DEFAULT 0`);
    }
    if (!columns.some((column) => column.name === "tech_admin")) {
      _sqlite.exec(`ALTER TABLE users ADD COLUMN tech_admin INTEGER NOT NULL DEFAULT 0`);
    }
  }
  const ticketTable = _sqlite
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='tickets'`)
    .get() as { name: string } | undefined;
  if (ticketTable) {
    const columns = _sqlite.prepare(`PRAGMA table_info(tickets)`).all() as { name: string }[];
    if (!columns.some((column) => column.name === "assigned_user_ids_json")) {
      _sqlite.exec(`ALTER TABLE tickets ADD COLUMN assigned_user_ids_json TEXT NOT NULL DEFAULT '[]'`);
    }
    _sqlite.exec(`
      UPDATE tickets
      SET assigned_user_ids_json = json_array(assigned_user_id)
      WHERE assigned_user_id IS NOT NULL
        AND assigned_user_id != ''
        AND (assigned_user_ids_json IS NULL OR assigned_user_ids_json = '' OR assigned_user_ids_json = '[]')
    `);
  }
  const designTable = _sqlite
    .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='design_tickets'`)
    .get() as { name: string } | undefined;
  if (designTable) {
    const columns = _sqlite.prepare(`PRAGMA table_info(design_tickets)`).all() as { name: string }[];
    if (!columns.some((column) => column.name === "assignee_ids_json")) {
      _sqlite.exec(`ALTER TABLE design_tickets ADD COLUMN assignee_ids_json TEXT NOT NULL DEFAULT '[]'`);
    }
    _sqlite.exec(`
      UPDATE design_tickets
      SET assignee_ids_json = json_array(assignee_id)
      WHERE assignee_id IS NOT NULL
        AND assignee_id != ''
        AND (assignee_ids_json IS NULL OR assignee_ids_json = '' OR assignee_ids_json = '[]')
    `);
  }
  return _sqlite;
}

/** Close the live connection so the DB file can be replaced safely. */
export function closeSqliteConnection() {
  if (_sqlite) {
    try {
      _sqlite.close();
    } catch {
      /* already closed */
    }
  }
  _sqlite = null;
  _db = null;
}

export function getDb() {
  if (_db) return _db;
  _db = drizzle(getSqlite(), { schema });
  return _db;
}

export type Db = ReturnType<typeof getDb>;
