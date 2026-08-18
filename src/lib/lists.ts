import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db, ensureDatabase } from './db';
import {
  bestPictureNominees,
  listMembers,
  listMovies,
  lists,
  users,
  userPinnedDirectors,
  type ListRole,
} from './db/schema';
import { getMovie } from './movie-cache';

export type ListWithMeta = {
  id: string;
  userId: string;
  name: string;
  createdAt: Date;
  role: ListRole;
  memberCount: number;
};

export type ListMember = {
  userId: string;
  displayName: string;
  email: string;
  role: ListRole;
};

export type ListMovieEntry = {
  movieId: number;
  addedAt: Date;
  addedByUserId: string | null;
  addedByName: string | null;
};

export async function getUserLists(userId: string): Promise<ListWithMeta[]> {
  await ensureDatabase();

  const memberships = await db
    .select({
      id: lists.id,
      userId: lists.userId,
      name: lists.name,
      createdAt: lists.createdAt,
      role: listMembers.role,
    })
    .from(listMembers)
    .innerJoin(lists, eq(lists.id, listMembers.listId))
    .where(eq(listMembers.userId, userId))
    .orderBy(desc(lists.createdAt));

  if (memberships.length === 0) return [];

  const listIds = memberships.map((row) => row.id);
  const memberRows = await db
    .select({ listId: listMembers.listId })
    .from(listMembers)
    .where(inArray(listMembers.listId, listIds));

  const countByList = new Map<string, number>();
  for (const row of memberRows) {
    countByList.set(row.listId, (countByList.get(row.listId) ?? 0) + 1);
  }

  return memberships.map((row) => ({
    ...row,
    memberCount: countByList.get(row.id) ?? 1,
  }));
}

export async function createUserList(userId: string, name: string) {
  await ensureDatabase();
  const id = nanoid();
  const now = new Date();
  await db.insert(lists).values({ id, userId, name: name.trim(), createdAt: now });
  await db.insert(listMembers).values({ listId: id, userId, role: 'owner', joinedAt: now });
  const rows = await db.select().from(lists).where(eq(lists.id, id)).limit(1);
  return rows[0];
}

export async function getAccessibleList(userId: string, listId: string) {
  await ensureDatabase();
  const rows = await db
    .select({
      id: lists.id,
      userId: lists.userId,
      name: lists.name,
      createdAt: lists.createdAt,
      role: listMembers.role,
    })
    .from(lists)
    .innerJoin(listMembers, eq(listMembers.listId, lists.id))
    .where(and(eq(lists.id, listId), eq(listMembers.userId, userId)))
    .limit(1);

  return rows[0] ?? null;
}

/** @deprecated Use getAccessibleList — kept as an alias for older call sites. */
export async function getUserList(userId: string, listId: string) {
  return getAccessibleList(userId, listId);
}

export async function deleteUserList(userId: string, listId: string): Promise<boolean> {
  await ensureDatabase();
  const list = await getAccessibleList(userId, listId);
  if (!list || list.role !== 'owner') return false;
  await db.delete(lists).where(eq(lists.id, listId));
  return true;
}

export async function getListMembers(listId: string): Promise<ListMember[]> {
  await ensureDatabase();
  const rows = await db
    .select({
      userId: listMembers.userId,
      role: listMembers.role,
      displayName: users.displayName,
      email: users.email,
    })
    .from(listMembers)
    .innerJoin(users, eq(users.id, listMembers.userId))
    .where(eq(listMembers.listId, listId));

  const ownersFirst = [...rows].sort((a, b) => {
    if (a.role === b.role) return a.displayName.localeCompare(b.displayName);
    return a.role === 'owner' ? -1 : 1;
  });

  return ownersFirst;
}

export type InviteResult = 'ok' | 'notfound' | 'already' | 'self' | 'forbidden';

export async function inviteListMember(
  actorId: string,
  listId: string,
  email: string,
): Promise<InviteResult> {
  await ensureDatabase();
  const list = await getAccessibleList(actorId, listId);
  if (!list || list.role !== 'owner') return 'forbidden';

  const normalized = email.trim().toLowerCase();
  const matches = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  const invitee = matches[0];
  if (!invitee) return 'notfound';
  if (invitee.id === actorId) return 'self';

  const existing = await db
    .select()
    .from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, invitee.id)))
    .limit(1);
  if (existing[0]) return 'already';

  await db.insert(listMembers).values({
    listId,
    userId: invitee.id,
    role: 'collaborator',
    joinedAt: new Date(),
  });
  return 'ok';
}

export async function removeListMember(
  actorId: string,
  listId: string,
  targetUserId: string,
): Promise<boolean> {
  await ensureDatabase();
  const list = await getAccessibleList(actorId, listId);
  if (!list) return false;

  const target = await db
    .select()
    .from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, targetUserId)))
    .limit(1);
  if (!target[0] || target[0].role === 'owner') return false;

  const isOwner = list.role === 'owner';
  const isSelf = actorId === targetUserId;
  if (!isOwner && !isSelf) return false;

  await db
    .delete(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, targetUserId)));
  return true;
}

export async function getListMovieIds(listId: string): Promise<number[]> {
  const entries = await getListMovieEntries(listId);
  return entries.map((row) => row.movieId);
}

export async function getListMovieEntries(listId: string): Promise<ListMovieEntry[]> {
  await ensureDatabase();
  const rows = await db
    .select({
      movieId: listMovies.movieId,
      addedAt: listMovies.addedAt,
      addedByUserId: listMovies.addedByUserId,
      addedByName: users.displayName,
    })
    .from(listMovies)
    .leftJoin(users, eq(users.id, listMovies.addedByUserId))
    .where(eq(listMovies.listId, listId))
    .orderBy(asc(listMovies.sortOrder), asc(listMovies.addedAt));

  return rows.map((row) => ({
    movieId: row.movieId,
    addedAt: row.addedAt,
    addedByUserId: row.addedByUserId,
    addedByName: row.addedByName,
  }));
}

export async function addMovieToList(
  listId: string,
  movieId: number,
  addedByUserId?: string,
): Promise<void> {
  await ensureDatabase();
  try {
    await getMovie(movieId);
  } catch {
    /* List still stores the TMDB id even if details fail. */
  }

  const now = new Date();
  await db
    .insert(listMovies)
    .values({
      listId,
      movieId,
      addedAt: now,
      sortOrder: 0,
      addedByUserId: addedByUserId ?? null,
    })
    .onConflictDoNothing();
}

export async function removeMovieFromList(listId: string, movieId: number): Promise<void> {
  await ensureDatabase();
  await db.delete(listMovies).where(and(eq(listMovies.listId, listId), eq(listMovies.movieId, movieId)));
}

export async function getWatchlistMovieIds(userId: string): Promise<number[]> {
  await ensureDatabase();
  const memberships = await db
    .select({ listId: listMembers.listId })
    .from(listMembers)
    .where(eq(listMembers.userId, userId));

  if (memberships.length === 0) return [];

  const rows = await db
    .selectDistinct({ movieId: listMovies.movieId })
    .from(listMovies)
    .where(
      inArray(
        listMovies.listId,
        memberships.map((row) => row.listId),
      ),
    );

  return rows.map((row) => row.movieId);
}

export async function getPinnedDirectors(userId: string) {
  await ensureDatabase();
  return db
    .select()
    .from(userPinnedDirectors)
    .where(eq(userPinnedDirectors.userId, userId))
    .orderBy(userPinnedDirectors.personName);
}

export async function pinDirector(userId: string, personId: number, personName: string): Promise<void> {
  await ensureDatabase();
  await db
    .insert(userPinnedDirectors)
    .values({ userId, personId, personName, pinnedAt: new Date() })
    .onConflictDoNothing();
}

export async function unpinDirector(userId: string, personId: number): Promise<void> {
  await ensureDatabase();
  await db
    .delete(userPinnedDirectors)
    .where(and(eq(userPinnedDirectors.userId, userId), eq(userPinnedDirectors.personId, personId)));
}

export async function getBestPictureYears(): Promise<number[]> {
  await ensureDatabase();
  const rows = await db
    .selectDistinct({ year: bestPictureNominees.year })
    .from(bestPictureNominees)
    .orderBy(desc(bestPictureNominees.year));
  return rows.map((row) => row.year);
}

export async function getBestPictureNomineesForYear(year: number) {
  await ensureDatabase();
  return db
    .select()
    .from(bestPictureNominees)
    .where(eq(bestPictureNominees.year, year))
    .orderBy(bestPictureNominees.sortOrder);
}

/** Starter directors users can pin quickly. */
export const FEATURED_DIRECTORS = [
  { id: 525, name: 'Christopher Nolan' },
  { id: 7467, name: 'David Fincher' },
  { id: 137427, name: 'Denis Villeneuve' },
  { id: 5655, name: 'Wes Anderson' },
] as const;
