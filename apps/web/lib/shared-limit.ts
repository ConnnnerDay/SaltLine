import { createHash } from 'node:crypto'
import { databaseConfigured, dbPool } from './db-pool'
import { FixedWindow } from './fixed-window'

/**
 * "At most `max` per `windowMs` per key", counted in Postgres so every
 * server instance shares one count and a restart doesn't wipe it. On a
 * host that runs many short-lived instances (Vercel), in-memory counters
 * gave an attacker a fresh allowance on every instance; these don't.
 *
 * - Atomic: one upsert counts the hit and returns the new total, so a
 *   burst of parallel requests can't all slip under the limit.
 * - Private: keys (emails, IP addresses) are stored only as SHA-256
 *   hashes.
 * - Never fails open: with no database configured (a single-process home
 *   install) or if a query fails, it counts in this process's memory
 *   instead.
 *
 * Table: auth.request_limit (scripts/migrate-auth-db.mts; created here
 * too if missing).
 */

const TABLE = 'auth.request_limit'
const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS ${TABLE} (
  key text PRIMARY KEY,
  reset_at bigint NOT NULL,
  count integer NOT NULL
)`
const HIT = `INSERT INTO ${TABLE} AS r (key, reset_at, count) VALUES ($1, $2, 1)
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN r.reset_at <= $3 THEN 1 ELSE r.count + 1 END,
  reset_at = CASE WHEN r.reset_at <= $3 THEN EXCLUDED.reset_at ELSE r.reset_at END
RETURNING count, reset_at`
const PEEK = `SELECT count, reset_at FROM ${TABLE} WHERE key = $1 AND reset_at > $2`
const RESET = `DELETE FROM ${TABLE} WHERE key = $1`
// Expired rows, a batch at a time, now and then.
const SWEEP = `DELETE FROM ${TABLE} WHERE key IN (SELECT key FROM ${TABLE} WHERE reset_at <= $1 LIMIT 500)`

let ready: Promise<void> | null = null
function ensureTable(): Promise<void> {
  ready ??= dbPool()
    .query(CREATE_TABLE)
    .then(() => undefined)
    .catch((error: unknown) => {
      ready = null
      throw error
    })
  return ready
}

let warned = false
function fellBack(error: unknown) {
  if (warned) return
  warned = true
  console.error('Request limits: database unavailable, counting in memory for now:', error)
}

const waitSeconds = (resetAt: number, now: number) => Math.max(1, Math.ceil((resetAt - now) / 1000))

export class SharedWindow {
  private local: FixedWindow

  constructor(
    /** Names this limit's keys apart from other limits'. */
    readonly name: string,
    readonly max: number,
    readonly windowMs: number,
    private readonly useDatabase = databaseConfigured,
  ) {
    this.local = new FixedWindow(max, windowMs)
  }

  private dbKey(key: string) {
    return createHash('sha256').update(`${this.name}\0${key}`).digest('base64url')
  }

  /** Counts a hit; returns how many seconds to wait when over the limit. */
  async hit(key: string, now = Date.now()): Promise<number | null> {
    if (!this.useDatabase) return this.local.hit(key, now)
    try {
      await ensureTable()
      const pool = dbPool()
      const { rows } = await pool.query<{ count: number; reset_at: string }>(HIT, [
        this.dbKey(key),
        now + this.windowMs,
        now,
      ])
      if (Math.random() < 0.01) void pool.query(SWEEP, [now]).catch(() => {})
      const row = rows[0]
      return row && row.count > this.max ? waitSeconds(Number(row.reset_at), now) : null
    } catch (error) {
      fellBack(error)
      return this.local.hit(key, now)
    }
  }

  /** Seconds left while `key` is at the limit, without counting a hit. */
  async blocked(key: string, now = Date.now()): Promise<number | null> {
    if (!this.useDatabase) return this.local.blocked(key, now)
    try {
      await ensureTable()
      const { rows } = await dbPool().query<{ count: number; reset_at: string }>(PEEK, [this.dbKey(key), now])
      const row = rows[0]
      return row && row.count >= this.max ? waitSeconds(Number(row.reset_at), now) : null
    } catch (error) {
      fellBack(error)
      return this.local.blocked(key, now)
    }
  }

  async reset(key: string): Promise<void> {
    this.local.reset(key)
    if (!this.useDatabase) return
    try {
      await ensureTable()
      await dbPool().query(RESET, [this.dbKey(key)])
    } catch (error) {
      fellBack(error)
    }
  }
}

export const REQUEST_LIMIT_TABLE_SQL = CREATE_TABLE
