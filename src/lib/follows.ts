import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { userFollows, users } from './db/schema';

export type PublicUser = {
  id: string;
  username: string;
  displayName: string;
  firstName: string;
  lastName: string;
};

function searchNeedle(query: string): string {
  return query.trim().toLowerCase().replace(/[%_]/g, '');
}

export async function searchUsers(currentUserId: string, query: string): Promise<PublicUser[]> {
  await ensureDatabase();
  const needle = searchNeedle(query);
  if (!needle) return [];

  return db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(users)
    .where(
      and(
        ne(users.id, currentUserId),
        sql`(lower(${users.displayName}) like ${`%${needle}%`} or lower(${users.username}) like ${`%${needle}%`} or lower(${users.firstName}) like ${`%${needle}%`} or lower(${users.lastName}) like ${`%${needle}%`})`,
      ),
    )
    .orderBy(asc(users.username))
    .limit(8);
}

export async function getUserByUsername(username: string): Promise<PublicUser | null> {
  await ensureDatabase();
  const normalized = username.trim().toLowerCase();
  if (!normalized) return null;
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(users)
    .where(eq(users.username, normalized))
    .limit(1);
  return rows[0] ?? null;
}

export async function getFollowers(userId: string): Promise<PublicUser[]> {
  await ensureDatabase();
  return db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(userFollows)
    .innerJoin(users, eq(userFollows.followerId, users.id))
    .where(eq(userFollows.followingId, userId))
    .orderBy(asc(users.displayName));
}

export async function getFollowCounts(userId: string): Promise<{ following: number; followers: number }> {
  await ensureDatabase();
  const [followingRow] = await db
    .select({ total: sql<number>`count(*)` })
    .from(userFollows)
    .where(eq(userFollows.followerId, userId));
  const [followersRow] = await db
    .select({ total: sql<number>`count(*)` })
    .from(userFollows)
    .where(eq(userFollows.followingId, userId));
  return {
    following: Number(followingRow?.total ?? 0),
    followers: Number(followersRow?.total ?? 0),
  };
}

export async function getFollowing(userId: string): Promise<PublicUser[]> {
  await ensureDatabase();
  return db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(userFollows)
    .innerJoin(users, eq(userFollows.followingId, users.id))
    .where(eq(userFollows.followerId, userId))
    .orderBy(asc(users.displayName));
}

export async function isFollowing(followerId: string, followingId: string): Promise<boolean> {
  await ensureDatabase();
  const rows = await db
    .select({ followingId: userFollows.followingId })
    .from(userFollows)
    .where(and(eq(userFollows.followerId, followerId), eq(userFollows.followingId, followingId)))
    .limit(1);
  return rows.length > 0;
}

export async function followUser(followerId: string, followingId: string): Promise<boolean> {
  await ensureDatabase();
  if (!followingId || followerId === followingId) return false;

  const people = await db.select({ id: users.id }).from(users).where(eq(users.id, followingId)).limit(1);
  if (!people[0]) return false;

  await db
    .insert(userFollows)
    .values({ followerId, followingId, createdAt: new Date() })
    .onConflictDoNothing();
  return true;
}

export async function unfollowUser(followerId: string, followingId: string): Promise<void> {
  await ensureDatabase();
  await db
    .delete(userFollows)
    .where(and(eq(userFollows.followerId, followerId), eq(userFollows.followingId, followingId)));
}
