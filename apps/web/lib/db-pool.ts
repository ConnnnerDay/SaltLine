import { Pool } from 'pg'

/**
 * The app's one Postgres pool (DATABASE_URL), shared by Better Auth
 * (lib/auth.ts) and the request limits (lib/shared-limit.ts). Created on
 * first use, so `next build` never opens a connection.
 */
let pool: Pool | null = null

export function dbPool(): Pool {
  pool ??= new Pool({ connectionString: process.env.DATABASE_URL })
  return pool
}

export const databaseConfigured = Boolean(process.env.DATABASE_URL)
