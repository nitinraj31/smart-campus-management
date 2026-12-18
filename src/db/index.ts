import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_DISCONNECT_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  '57P01',
  '57P02',
  '57P03',
  '08000',
  '08003',
  '08006',
]);

export function isTransientDbDisconnectError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  if (typeof e.code === 'string' && TRANSIENT_DISCONNECT_CODES.has(e.code)) {
    return true;
  }
  const msg = typeof e.message === 'string' ? e.message : '';
  return (
    msg.includes('Connection terminated unexpectedly') ||
    msg.includes('Connection terminated') ||
    msg.includes('Client has encountered a connection error') ||
    msg.includes('terminating connection due to administrator command')
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    const pool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      min: 0,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    pool.on('connect', (client) => {
      client.on('error', (err) => {
        if (!isTransientDbDisconnectError(err)) {
          console.warn('SQL client error:', err.message);
        }
      });
    });

    pool.on('error', (err) => {
      if (isTransientDbDisconnectError(err)) {
        // Cloud SQL Developer / proxy can close idle sockets when scaling to zero;
        // pg.Pool automatically evicts the dead client and allocates a fresh one on next query.
        return;
      }
      console.error('Unexpected error on idle SQL pool client:', err);
    });

    const rawQuery = pool.query.bind(pool) as (...args: unknown[]) => unknown;
    pool.query = ((...args: unknown[]) => {
      // Preserve callback-style calls verbatim if ever used
      if (typeof args[args.length - 1] === 'function') {
        return rawQuery(...args);
      }
      const run = () => rawQuery(...args) as Promise<unknown>;
      return run().catch(async (err: unknown) => {
        if (!isTransientDbDisconnectError(err)) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
        return run();
      });
    }) as typeof pool.query;

    global._postgresPool = pool;
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

