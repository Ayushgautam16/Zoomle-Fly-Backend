import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';

export { Prisma, PrismaClient } from '@prisma/client';
export type { Pool } from 'pg';
export type {
  AdminAuditLog,
  AdminUser,
  AdvertiserAccount,
  OutboxEvent,
  SystemSetting,
  User,
  UserProfile,
  UserSession,
} from '@prisma/client';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
let cachedSupabaseCa: string | null = null;

function getSupabaseRootCa(): string {
  if (!cachedSupabaseCa) {
    cachedSupabaseCa = readFileSync(join(MODULE_DIR, '../certs/supabase-root-2021.crt'), 'utf8');
  }
  return cachedSupabaseCa;
}

export function createPrismaClient(connectionString: string): {
  prisma: PrismaClient;
  pool: Pool;
} {
  let effectiveUrl = connectionString;
  let sslConfig: { ca: string; rejectUnauthorized: true } | undefined;

  try {
    const parsed = new URL(connectionString);
    if (
      parsed.hostname.endsWith('.pooler.supabase.com') ||
      parsed.hostname.endsWith('.supabase.co')
    ) {
      // Remove sslmode so pg-connection-string does not override our pinned CA ssl object
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('sslrootcert');
      effectiveUrl = parsed.toString();
      sslConfig = { ca: getSupabaseRootCa(), rejectUnauthorized: true };
    }
  } catch {
    // Non-URL connection strings fall through unchanged
  }

  const pool = new Pool({
    connectionString: effectiveUrl,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(sslConfig ? { ssl: sslConfig } : {}),
  });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  return { prisma, pool };
}
