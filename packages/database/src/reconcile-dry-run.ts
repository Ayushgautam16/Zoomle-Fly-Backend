/**
 * Zoomlefly V3.0 — Read-Only Data Integrity & Counter Reconciliation Report (DRY RUN)
 *
 * Strictly read-only: NEVER executes UPDATE or DELETE.
 * Verify target DATABASE_URL is an isolated local database before running.
 */
import { createPrismaClient } from './index.js';

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? '';
  if (!dbUrl) {
    throw new Error('DATABASE_URL is required');
  }
  const { prisma, pool } = createPrismaClient(dbUrl);

  try {
    const [
      duplicateHandles,
      selfFollows,
      followerDrift,
      followingDrift,
      postCountDrift,
      orphanPostMedia,
      expiredActiveSubs,
      duplicateAdEventKeys,
      ledgerByCurrency,
      orphanComments,
    ] = await Promise.all([
      prisma.$queryRaw<Array<{ handle: string; cnt: bigint }>>`
        SELECT lower(handle) AS handle, count(*) AS cnt
        FROM user_profiles GROUP BY lower(handle) HAVING count(*) > 1
      `,
      prisma.$queryRaw<Array<{ cnt: bigint }>>`
        SELECT count(*) AS cnt FROM follows WHERE follower_id = following_id
      `,
      prisma.$queryRaw<Array<{ user_id: string; stored: number; actual: bigint }>>`
        SELECT p.user_id, p.followers_count AS stored, count(f.follower_id) AS actual
        FROM user_profiles p
        LEFT JOIN follows f ON f.following_id = p.user_id AND f.status = 'accepted'
        GROUP BY p.user_id, p.followers_count
        HAVING p.followers_count <> count(f.follower_id)
        LIMIT 25
      `,
      prisma.$queryRaw<Array<{ user_id: string; stored: number; actual: bigint }>>`
        SELECT p.user_id, p.following_count AS stored, count(f.following_id) AS actual
        FROM user_profiles p
        LEFT JOIN follows f ON f.follower_id = p.user_id AND f.status = 'accepted'
        GROUP BY p.user_id, p.following_count
        HAVING p.following_count <> count(f.following_id)
        LIMIT 25
      `,
      prisma.$queryRaw<Array<{ user_id: string; stored: number; actual: bigint }>>`
        SELECT p.user_id, p.posts_count AS stored, count(po.id) AS actual
        FROM user_profiles p
        LEFT JOIN posts po ON po.author_id = p.user_id AND po.deleted_at IS NULL AND po.status = 'published' AND po.thread_order = 0
        GROUP BY p.user_id, p.posts_count
        HAVING p.posts_count <> count(po.id)
        LIMIT 25
      `,
      prisma.$queryRaw<Array<{ cnt: bigint }>>`
        SELECT count(*) AS cnt FROM media_assets m
        WHERE m.status = 'ready'
          AND NOT EXISTS (SELECT 1 FROM post_media pm WHERE pm.media_asset_id = m.id)
          AND NOT EXISTS (SELECT 1 FROM stories s WHERE s.media_asset_id = m.id)
          AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.media_asset_id = m.id AND v.status <> 'removed')
          AND NOT EXISTS (SELECT 1 FROM user_profiles u WHERE u.avatar_asset_id = m.id)
          AND NOT EXISTS (SELECT 1 FROM messages msg WHERE msg.media_asset_id = m.id)
          AND NOT EXISTS (SELECT 1 FROM ad_campaigns ac WHERE ac.media_asset_id = m.id)
      `,
      prisma.$queryRaw<Array<{ cnt: bigint }>>`
        SELECT count(*) AS cnt FROM subscription_entitlements
        WHERE status = 'active' AND expires_at <= now()
      `,
      prisma.$queryRaw<Array<{ event_key: string; cnt: bigint }>>`
        SELECT event_key, count(*) AS cnt FROM ad_events
        GROUP BY event_key HAVING count(*) > 1 LIMIT 20
      `,
      prisma.$queryRaw<Array<{ currency: string; entry_type: string; total_minor: bigint; cnt: bigint }>>`
        SELECT currency, entry_type, COALESCE(sum(amount_minor), 0) AS total_minor, count(*) AS cnt
        FROM financial_transactions GROUP BY currency, entry_type ORDER BY currency, entry_type
      `,
      prisma.$queryRaw<Array<{ cnt: bigint }>>`
        SELECT count(*) AS cnt FROM post_comments c
        WHERE NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = c.post_id)
      `,
    ]);

    const ser = (v: unknown): unknown =>
      JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x)));

    console.log(
      JSON.stringify(
        ser({
          mode: 'dry_run_read_only',
          checkedAt: new Date().toISOString(),
          duplicateHandles,
          selfFollows: selfFollows[0]?.cnt ?? 0,
          followerDriftCount: followerDrift.length,
          followingDriftCount: followingDrift.length,
          postCountDriftCount: postCountDrift.length,
          orphanPostMediaCount: orphanPostMedia[0]?.cnt ?? 0,
          expiredActiveSubsCount: expiredActiveSubs[0]?.cnt ?? 0,
          duplicateAdEventKeys,
          orphanCommentsCount: orphanComments[0]?.cnt ?? 0,
          ledgerByCurrency,
        }),
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
