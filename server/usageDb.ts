import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { DatabaseSync } from "node:sqlite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DAILY_AI_LIMIT = 15;
export const DEFAULT_TIMEZONE = "America/Los_Angeles";

export interface UsageEventRecord {
  id: number;
  eventType: string;
  creditsDelta: number;
  remainingAfter: number;
  detail: string;
  createdAtMs: number;
}

export interface UsageStatusPayload {
  uid: string;
  email: string;
  displayName: string;
  dailyLimit: number;
  usedCredits: number;
  remainingCredits: number;
  dateKey: string;
  timezone: string;
  lastResetAtMs: number;
  nextResetAtMs: number;
  serverNowMs: number;
  recentEvents: UsageEventRecord[];
}

export class DailyLimitExceededError extends Error {
  public readonly usage: UsageStatusPayload;
  constructor(message: string, usage: UsageStatusPayload) {
    super(message);
    this.name = "DailyLimitExceededError";
    this.usage = usage;
  }
}

interface UserUsageRow {
  uid: string;
  email: string;
  display_name: string;
  daily_limit: number;
  used_credits: number;
  date_key: string;
  timezone: string;
  last_reset_at_ms: number;
  next_reset_at_ms: number;
  updated_at_ms: number;
}

interface UsageEventRow {
  id: number;
  uid: string;
  event_type: string;
  credits_delta: number;
  remaining_after: number;
  detail: string;
  created_at_ms: number;
}

const dataDir = path.resolve(__dirname, "..", ".data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, "cadence-usage.db");
const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS user_usage (
    uid TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    display_name TEXT NOT NULL,
    daily_limit INTEGER NOT NULL,
    used_credits INTEGER NOT NULL,
    date_key TEXT NOT NULL,
    timezone TEXT NOT NULL,
    last_reset_at_ms INTEGER NOT NULL,
    next_reset_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS usage_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL,
    event_type TEXT NOT NULL,
    credits_delta INTEGER NOT NULL,
    remaining_after INTEGER NOT NULL,
    detail TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_usage_events_uid_created
    ON usage_events (uid, created_at_ms DESC, id DESC);
`);

export function isValidTimezone(tz?: string): tz is string {
  if (!tz || typeof tz !== "string") return false;
  const trimmed = tz.trim();
  if (trimmed.length < 2 || trimmed.length > 64) return false;
  if (!/^[a-zA-Z0-9_/+\-]+$/.test(trimmed)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(tz?: string): string {
  return isValidTimezone(tz) ? tz.trim() : DEFAULT_TIMEZONE;
}

export function getLocalDateKey(nowMs: number, timeZone: string): string {
  const safeTz = normalizeTimezone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

function getWallClockInZone(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));

  const num = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");

  let hour = num("hour");
  if (hour === 24) hour = 0;

  return Date.UTC(
    num("year"),
    num("month") - 1,
    num("day"),
    hour,
    num("minute"),
    num("second")
  );
}

/**
 * Computes the exact UTC epoch milliseconds of the next 12:00:00 AM
 * in the caller's configured IANA timezone (DST-safe).
 */
export function getNextMidnightUtcMs(nowMs: number, timeZone: string): number {
  const safeTz = normalizeTimezone(timeZone);
  const currentKey = getLocalDateKey(nowMs, safeTz);
  const [yStr, mStr, dStr] = currentKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);

  // Tomorrow at 00:00:00 wall-clock
  const tomorrowMidnightWall = Date.UTC(y, m - 1, d + 1, 0, 0, 0);
  let guessUtc = tomorrowMidnightWall;

  for (let i = 0; i < 3; i++) {
    const observedWall = getWallClockInZone(guessUtc, safeTz);
    const diff = observedWall - tomorrowMidnightWall;
    if (diff === 0) break;
    guessUtc -= diff;
  }

  if (guessUtc <= nowMs) {
    return nowMs + 24 * 60 * 60 * 1000;
  }
  return guessUtc;
}

function listRecentEvents(uid: string, limit = 18): UsageEventRecord[] {
  const stmt = db.prepare(
    `SELECT id, uid, event_type, credits_delta, remaining_after, detail, created_at_ms
     FROM usage_events
     WHERE uid = ?
     ORDER BY created_at_ms DESC, id DESC
     LIMIT ?`
  );
  const rows = stmt.all(uid, limit) as unknown as UsageEventRow[];
  return rows.map((r) => ({
    id: r.id,
    eventType: r.event_type,
    creditsDelta: r.credits_delta,
    remainingAfter: r.remaining_after,
    detail: r.detail,
    createdAtMs: r.created_at_ms,
  }));
}

function toPayload(row: UserUsageRow, nowMs: number): UsageStatusPayload {
  const remainingCredits = Math.max(0, row.daily_limit - row.used_credits);
  return {
    uid: row.uid,
    email: row.email,
    displayName: row.display_name,
    dailyLimit: row.daily_limit,
    usedCredits: row.used_credits,
    remainingCredits,
    dateKey: row.date_key,
    timezone: row.timezone,
    lastResetAtMs: row.last_reset_at_ms,
    nextResetAtMs: row.next_reset_at_ms,
    serverNowMs: nowMs,
    recentEvents: listRecentEvents(row.uid),
  };
}

function ensureAndRolloverInsideTx(params: {
  uid: string;
  email: string;
  displayName: string;
  preferredTimezone?: string;
  nowMs: number;
}): UserUsageRow {
  const selectStmt = db.prepare(`SELECT * FROM user_usage WHERE uid = ?`);
  const existing = selectStmt.get(params.uid) as unknown as
    | UserUsageRow
    | undefined;

  if (!existing) {
    const tz = normalizeTimezone(params.preferredTimezone);
    const dateKey = getLocalDateKey(params.nowMs, tz);
    const nextResetAtMs = getNextMidnightUtcMs(params.nowMs, tz);

    const row: UserUsageRow = {
      uid: params.uid,
      email: params.email.slice(0, 254),
      display_name: params.displayName.slice(0, 120) || "Studio User",
      daily_limit: DAILY_AI_LIMIT,
      used_credits: 0,
      date_key: dateKey,
      timezone: tz,
      last_reset_at_ms: params.nowMs,
      next_reset_at_ms: nextResetAtMs,
      updated_at_ms: params.nowMs,
    };

    db.prepare(
      `INSERT INTO user_usage
       (uid, email, display_name, daily_limit, used_credits, date_key, timezone, last_reset_at_ms, next_reset_at_ms, updated_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      row.uid,
      row.email,
      row.display_name,
      row.daily_limit,
      row.used_credits,
      row.date_key,
      row.timezone,
      row.last_reset_at_ms,
      row.next_reset_at_ms,
      row.updated_at_ms
    );

    db.prepare(
      `INSERT INTO usage_events (uid, event_type, credits_delta, remaining_after, detail, created_at_ms)
       VALUES (?, 'allowance_init', ?, ?, ?, ?)`
    ).run(
      row.uid,
      DAILY_AI_LIMIT,
      DAILY_AI_LIMIT,
      `Initialized daily allowance (${DAILY_AI_LIMIT} credits · ${tz})`,
      params.nowMs
    );

    return row;
  }

  // Keep email & display name fresh if updated on Google profile
  const cleanEmail = params.email.slice(0, 254) || existing.email;
  const cleanName = params.displayName.slice(0, 120) || existing.display_name;
  const activeKey = getLocalDateKey(params.nowMs, existing.timezone);

  // Automatic 12:00 AM reset check (handles exact midnight crossing & offline catch-up)
  if (
    params.nowMs >= existing.next_reset_at_ms ||
    activeKey > existing.date_key
  ) {
    const nextResetAtMs = getNextMidnightUtcMs(params.nowMs, existing.timezone);
    const updated: UserUsageRow = {
      ...existing,
      email: cleanEmail,
      display_name: cleanName,
      used_credits: 0,
      date_key: activeKey,
      last_reset_at_ms: params.nowMs,
      next_reset_at_ms: nextResetAtMs,
      updated_at_ms: params.nowMs,
    };

    db.prepare(
      `UPDATE user_usage
       SET email = ?, display_name = ?, used_credits = 0, date_key = ?, last_reset_at_ms = ?, next_reset_at_ms = ?, updated_at_ms = ?
       WHERE uid = ?`
    ).run(
      updated.email,
      updated.display_name,
      updated.date_key,
      updated.last_reset_at_ms,
      updated.next_reset_at_ms,
      updated.updated_at_ms,
      updated.uid
    );

    db.prepare(
      `INSERT INTO usage_events (uid, event_type, credits_delta, remaining_after, detail, created_at_ms)
       VALUES (?, 'midnight_reset', 0, ?, ?, ?)`
    ).run(
      updated.uid,
      updated.daily_limit,
      `Automatic 12:00 AM daily reset restored ${updated.daily_limit}/${updated.daily_limit} credits (${updated.timezone})`,
      params.nowMs
    );

    return updated;
  }

  if (cleanEmail !== existing.email || cleanName !== existing.display_name) {
    db.prepare(
      `UPDATE user_usage SET email = ?, display_name = ?, updated_at_ms = ? WHERE uid = ?`
    ).run(cleanEmail, cleanName, params.nowMs, existing.uid);
    return {
      ...existing,
      email: cleanEmail,
      display_name: cleanName,
      updated_at_ms: params.nowMs,
    };
  }

  return existing;
}

export function getUserUsageStatus(params: {
  uid: string;
  email: string;
  displayName: string;
  preferredTimezone?: string;
}): UsageStatusPayload {
  const nowMs = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = ensureAndRolloverInsideTx({ ...params, nowMs });
    db.exec("COMMIT");
    return toPayload(row, nowMs);
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function consumeDailyCredit(params: {
  uid: string;
  email: string;
  displayName: string;
  eventType: string;
  detail: string;
  preferredTimezone?: string;
}): UsageStatusPayload {
  const nowMs = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = ensureAndRolloverInsideTx({
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      preferredTimezone: params.preferredTimezone,
      nowMs,
    });

    if (row.used_credits >= row.daily_limit) {
      db.exec("COMMIT");
      const usage = toPayload(row, nowMs);
      const resetFormatted = new Intl.DateTimeFormat("en-US", {
        timeZone: usage.timezone,
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(usage.nextResetAtMs));
      throw new DailyLimitExceededError(
        `Daily limit of ${usage.dailyLimit} AI generations reached. Your full credits automatically reset at 12:00 AM (${usage.timezone} · ${resetFormatted}).`,
        usage
      );
    }

    const nextUsed = row.used_credits + 1;
    const remainingAfter = Math.max(0, row.daily_limit - nextUsed);

    db.prepare(
      `UPDATE user_usage SET used_credits = ?, updated_at_ms = ? WHERE uid = ?`
    ).run(nextUsed, nowMs, row.uid);

    db.prepare(
      `INSERT INTO usage_events (uid, event_type, credits_delta, remaining_after, detail, created_at_ms)
       VALUES (?, ?, -1, ?, ?, ?)`
    ).run(
      row.uid,
      params.eventType.slice(0, 32),
      remainingAfter,
      params.detail.slice(0, 160),
      nowMs
    );

    const updatedRow: UserUsageRow = {
      ...row,
      used_credits: nextUsed,
      updated_at_ms: nowMs,
    };

    db.exec("COMMIT");
    return toPayload(updatedRow, nowMs);
  } catch (err) {
    if (err instanceof DailyLimitExceededError) {
      throw err;
    }
    try {
      db.exec("ROLLBACK");
    } catch {
      // Already committed or rolled back
    }
    throw err;
  }
}

export function refundDailyCredit(uid: string, reasonDetail: string): void {
  const nowMs = Date.now();
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = db
      .prepare(`SELECT * FROM user_usage WHERE uid = ?`)
      .get(uid) as unknown as UserUsageRow | undefined;

    if (!existing || existing.used_credits <= 0) {
      db.exec("COMMIT");
      return;
    }

    const nextUsed = existing.used_credits - 1;
    const remainingAfter = Math.max(0, existing.daily_limit - nextUsed);

    db.prepare(
      `UPDATE user_usage SET used_credits = ?, updated_at_ms = ? WHERE uid = ?`
    ).run(nextUsed, nowMs, uid);

    db.prepare(
      `INSERT INTO usage_events (uid, event_type, credits_delta, remaining_after, detail, created_at_ms)
       VALUES (?, 'credit_refund', 1, ?, ?, ?)`
    ).run(uid, remainingAfter, reasonDetail.slice(0, 160), nowMs);

    db.exec("COMMIT");
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore
    }
  }
}

export function updateUserTimezone(params: {
  uid: string;
  email: string;
  displayName: string;
  timezone: string;
}): UsageStatusPayload {
  if (!isValidTimezone(params.timezone)) {
    throw new Error("Invalid IANA timezone identifier.");
  }
  const cleanTz = params.timezone.trim();
  const nowMs = Date.now();

  db.exec("BEGIN IMMEDIATE");
  try {
    // First apply any overdue midnight reset under the previous timezone
    const row = ensureAndRolloverInsideTx({
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      nowMs,
    });

    // Recompute upcoming midnight in new timezone WITHOUT resetting used_credits
    // to prevent timezone-switching bypasses.
    const nextResetAtMs = getNextMidnightUtcMs(nowMs, cleanTz);
    const localKey = getLocalDateKey(nowMs, cleanTz);
    const safeDateKey = localKey > row.date_key ? localKey : row.date_key;

    db.prepare(
      `UPDATE user_usage
       SET timezone = ?, date_key = ?, next_reset_at_ms = ?, updated_at_ms = ?
       WHERE uid = ?`
    ).run(cleanTz, safeDateKey, nextResetAtMs, nowMs, row.uid);

    const updated: UserUsageRow = {
      ...row,
      timezone: cleanTz,
      date_key: safeDateKey,
      next_reset_at_ms: nextResetAtMs,
      updated_at_ms: nowMs,
    };

    db.exec("COMMIT");
    return toPayload(updated, nowMs);
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore
    }
    throw err;
  }
}

/**
 * Background midnight reset sweeper: automatically resets every user whose
 * configured 12:00 AM timestamp has arrived, even when they are offline.
 */
export function runScheduledMidnightResets(): number {
  const nowMs = Date.now();
  const dueRows = db
    .prepare(
      `SELECT * FROM user_usage WHERE next_reset_at_ms <= ? AND (used_credits > 0 OR next_reset_at_ms <= ?)`
    )
    .all(nowMs, nowMs) as unknown as UserUsageRow[];

  if (dueRows.length === 0) return 0;

  let resetCount = 0;
  db.exec("BEGIN IMMEDIATE");
  try {
    const updateStmt = db.prepare(
      `UPDATE user_usage
       SET used_credits = 0, date_key = ?, last_reset_at_ms = ?, next_reset_at_ms = ?, updated_at_ms = ?
       WHERE uid = ?`
    );
    const eventStmt = db.prepare(
      `INSERT INTO usage_events (uid, event_type, credits_delta, remaining_after, detail, created_at_ms)
       VALUES (?, 'midnight_reset', 0, ?, ?, ?)`
    );

    for (const row of dueRows) {
      const currentKey = getLocalDateKey(nowMs, row.timezone);
      const nextResetAtMs = getNextMidnightUtcMs(nowMs, row.timezone);
      updateStmt.run(currentKey, nowMs, nextResetAtMs, nowMs, row.uid);
      eventStmt.run(
        row.uid,
        row.daily_limit,
        `Automatic 12:00 AM daily reset restored ${row.daily_limit}/${row.daily_limit} credits (${row.timezone})`,
        nowMs
      );
      resetCount++;
    }
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Ignore
    }
    throw err;
  }

  return resetCount;
}
