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

export function createPrismaClient(connectionString: string): {
  prisma: PrismaClient;
  pool: Pool;
} {
  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  return { prisma, pool };
}
