import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db, ensureDatabase } from './db';
import { getMovieStatusesForUser } from './movie-status';
import {
  bestPictureNominees,
  listMembers,
  listMovies,
  lists,
  userMovieStates,
  userPinnedActors,
  userPinnedDirectors,
  users,
} from './db/schema';

export async function getUserLists(userId: string) {
  await ensureDatabase();
  return db.select().from(lists).where(eq(lists.userId, userId)).orderBy(desc(lists.createdAt));
}

export async function getEditableLists(userId: string) {
  await ensureDatabase();
  const [owned, shared] = await Promise.all([
    getUserLists(userId),
    db
      .select({ list: lists })
      .from(listMembers)
      .innerJoin(lists, eq(listMembers.listId, lists.id))
      .where(and(eq(listMembers.userId, userId), eq(listMembers.status, 'active'))),
  ]);

  const byId = new Map<string, (typeof owned)[number]>();
  for (const list of [...owned, ...shared.map((row) => row.list)]) {
    byId.set(list.id, list);
  }

  return [...byId.values()].sort(
    (left, right) => (right.createdAt?.getTime() ?? 0) - (left.createdAt?.getTime() ?? 0),
  );
}

async function summarizeListCards(
  viewerId: string,
  editable: Awaited<ReturnType<typeof getUserLists>>,
  omitNames: string[] = [],
) {
  if (editable.length === 0) return [];

  const listIds = editable.map((list) => list.id);
  const ownerIds = [...new Set(editable.map((list) => list.userId))];
  const hiddenNames = new Set(omitNames);
  const [movies, seenRows, members, owners] = await Promise.all([
    db
      .select({ listId: listMovies.listId, movieId: listMovies.movieId })
      .from(listMovies)
      .where(inArray(listMovies.listId, listIds)),
    db
      .select({ movieId: userMovieStates.movieId })
      .from(userMovieStates)
      .where(and(eq(userMovieStates.userId, viewerId), eq(userMovieStates.status, 'seen'))),
    db
      .select({
        listId: listMembers.listId,
        userId: listMembers.userId,
        status: listMembers.status,
        displayName: users.displayName,
      })
      .from(listMembers)
      .innerJoin(users, eq(listMembers.userId, users.id))
      .where(inArray(listMembers.listId, listIds)),
    db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(inArray(users.id, ownerIds)),
  ]);

  const seenIds = new Set(seenRows.map((row) => row.movieId));
  const counts = new Map<string, { seen: number; total: number }>();
  for (const movie of movies) {
    const summary = counts.get(movie.listId) ?? { seen: 0, total: 0 };
    summary.total += 1;
    if (seenIds.has(movie.movieId)) summary.seen += 1;
    counts.set(movie.listId, summary);
  }

  const ownerNames = new Map(owners.map((owner) => [owner.id, owner.displayName]));

  return editable.map((list) => {
    const collaborators = new Set<string>();
    if (list.userId !== viewerId) {
      const ownerName = ownerNames.get(list.userId);
      if (ownerName && !hiddenNames.has(ownerName)) collaborators.add(ownerName);
    }
    for (const member of members) {
      if (member.listId !== list.id || member.status !== 'active' || member.userId === viewerId) continue;
      if (!hiddenNames.has(member.displayName)) collaborators.add(member.displayName);
    }

    return {
      ...list,
      seen: counts.get(list.id)?.seen ?? 0,
      total: counts.get(list.id)?.total ?? 0,
      collaborators: [...collaborators],
    };
  });
}

export async function getCustomListSummaries(userId: string) {
  await ensureDatabase();
  return summarizeListCards(userId, await getEditableLists(userId));
}

export async function getProfileLists(profileUserId: string, viewerId: string, profileName: string) {
  await ensureDatabase();
  const editable = await getEditableLists(profileUserId);
  if (profileUserId === viewerId) return summarizeListCards(viewerId, editable);

  const memberships = await db
    .select({ listId: listMembers.listId })
    .from(listMembers)
    .where(and(eq(listMembers.userId, viewerId), eq(listMembers.status, 'active')));
  const included = new Set(memberships.map((membership) => membership.listId));
  const visible = editable.filter(
    (list) => list.visibility === 'public' || list.userId === viewerId || included.has(list.id),
  );
  return summarizeListCards(viewerId, visible, [profileName]);
}

export async function createUserList(userId: string, name: string) {
  await ensureDatabase();
  const id = nanoid();
  const now = new Date();
  await db.insert(lists).values({
    id,
    userId,
    name: name.trim(),
    description: '',
    visibility: 'private',
    createdAt: now,
  });
  const rows = await db.select().from(lists).where(eq(lists.id, id)).limit(1);
  return rows[0];
}

export type ListRole = 'owner' | 'member' | 'invited' | 'viewer';

export function canEditList(role: ListRole): boolean {
  return role === 'owner' || role === 'member';
}

export async function getAccessibleList(userId: string, listId: string) {
  await ensureDatabase();
  const listsForId = await db.select().from(lists).where(eq(lists.id, listId)).limit(1);
  const list = listsForId[0];
  if (!list) return null;
  if (list.userId === userId) return { list, role: 'owner' as const };

  const members = await db
    .select({ status: listMembers.status })
    .from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId)))
    .limit(1);
  if (members[0]?.status === 'active') return { list, role: 'member' as const };
  if (members[0]?.status === 'invited') return { list, role: 'invited' as const };
  if (list.visibility === 'public') return { list, role: 'viewer' as const };
  return null;
}

export async function setListVisibility(
  ownerId: string,
  listId: string,
  visibility: 'private' | 'public',
): Promise<boolean> {
  await ensureDatabase();
  const list = await getUserList(ownerId, listId);
  if (!list) return false;
  await db.update(lists).set({ visibility }).where(eq(lists.id, listId));
  return true;
}

export async function updateListDescription(ownerId: string, listId: string, description: string): Promise<boolean> {
  await ensureDatabase();
  const list = await getUserList(ownerId, listId);
  if (!list) return false;
  await db
    .update(lists)
    .set({ description: description.trim().slice(0, 500) })
    .where(eq(lists.id, listId));
  return true;
}

export type ListParticipant = {
  userId: string;
  username: string;
  displayName: string;
  role: 'owner' | 'member';
  status: 'active' | 'invited';
};

export async function getListParticipants(listId: string, ownerId: string): Promise<ListParticipant[]> {
  await ensureDatabase();
  const [ownerRows, memberRows] = await Promise.all([
    db
      .select({ id: users.id, username: users.username, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, ownerId))
      .limit(1),
    db
      .select({
        userId: listMembers.userId,
        username: users.username,
        status: listMembers.status,
        displayName: users.displayName,
      })
      .from(listMembers)
      .innerJoin(users, eq(listMembers.userId, users.id))
      .where(eq(listMembers.listId, listId))
      .orderBy(asc(users.displayName)),
  ]);

  const owner = ownerRows[0];
  const participants: ListParticipant[] = [];
  if (owner) {
    participants.push({
      userId: owner.id,
      username: owner.username,
      displayName: owner.displayName,
      role: 'owner',
      status: 'active',
    });
  }

  for (const member of memberRows) {
    participants.push({
      userId: member.userId,
      username: member.username,
      displayName: member.displayName,
      role: 'member',
      status: member.status,
    });
  }

  return participants;
}

export async function getPendingInvites(userId: string) {
  await ensureDatabase();
  return db
    .select({
      listId: lists.id,
      listName: lists.name,
      ownerName: users.displayName,
    })
    .from(listMembers)
    .innerJoin(lists, eq(listMembers.listId, lists.id))
    .innerJoin(users, eq(lists.userId, users.id))
    .where(and(eq(listMembers.userId, userId), eq(listMembers.status, 'invited')))
    .orderBy(asc(lists.name));
}

export async function inviteToList(ownerId: string, listId: string, inviteeId: string): Promise<boolean> {
  await ensureDatabase();
  const list = await getUserList(ownerId, listId);
  if (!list || !inviteeId || inviteeId === ownerId) return false;

  const invitee = await db.select({ id: users.id }).from(users).where(eq(users.id, inviteeId)).limit(1);
  if (!invitee[0]) return false;

  await db
    .insert(listMembers)
    .values({ listId, userId: inviteeId, status: 'invited', createdAt: new Date() })
    .onConflictDoNothing();
  return true;
}

export async function respondToInvite(userId: string, listId: string, accept: boolean): Promise<boolean> {
  await ensureDatabase();
  const rows = await db
    .select({ userId: listMembers.userId })
    .from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId), eq(listMembers.status, 'invited')))
    .limit(1);
  if (!rows[0]) return false;

  if (!accept) {
    await db
      .delete(listMembers)
      .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId)));
    return true;
  }

  await db
    .update(listMembers)
    .set({ status: 'active' })
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId)));
  return true;
}

export async function removeListMember(actorId: string, listId: string, memberId: string): Promise<boolean> {
  await ensureDatabase();
  if (!memberId) return false;

  if (memberId === actorId) {
    const owned = await getUserList(actorId, listId);
    if (owned) return false;
    await db
      .delete(listMembers)
      .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, actorId)));
    return true;
  }

  const owned = await getUserList(actorId, listId);
  if (!owned || memberId === owned.userId) return false;
  await db
    .delete(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, memberId)));
  return true;
}

export async function getUserList(userId: string, listId: string) {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(lists)
    .where(and(eq(lists.id, listId), eq(lists.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteUserList(userId: string, listId: string): Promise<boolean> {
  await ensureDatabase();
  const list = await getUserList(userId, listId);
  if (!list) return false;
  await db.delete(lists).where(eq(lists.id, listId));
  return true;
}

/** Unseen movies the user wants to watch, or has saved on any list. */
export async function getWatchlistMovieIds(userId: string): Promise<number[]> {
  await ensureDatabase();
  const [wanted, saved, seen] = await Promise.all([
    db
      .select({ movieId: userMovieStates.movieId, updatedAt: userMovieStates.updatedAt })
      .from(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'want'))),
    db
      .select({ movieId: listMovies.movieId, addedAt: listMovies.addedAt })
      .from(listMovies)
      .innerJoin(lists, eq(listMovies.listId, lists.id))
      .leftJoin(
        listMembers,
        and(
          eq(listMembers.listId, lists.id),
          eq(listMembers.userId, userId),
          eq(listMembers.status, 'active'),
        ),
      )
      .where(or(eq(lists.userId, userId), eq(listMembers.status, 'active'))),
    db
      .select({ movieId: userMovieStates.movieId })
      .from(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'seen'))),
  ]);

  const seenIds = new Set(seen.map((row) => row.movieId));
  const latest = new Map<number, number>();
  for (const row of wanted) {
    if (seenIds.has(row.movieId)) continue;
    latest.set(row.movieId, row.updatedAt?.getTime() ?? 0);
  }
  for (const row of saved) {
    if (seenIds.has(row.movieId)) continue;
    const addedAt = row.addedAt?.getTime() ?? 0;
    latest.set(row.movieId, Math.max(latest.get(row.movieId) ?? 0, addedAt));
  }

  return [...latest.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([movieId]) => movieId);
}

export async function getListMovieIds(listId: string): Promise<number[]> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(listMovies)
    .where(eq(listMovies.listId, listId))
    .orderBy(listMovies.sortOrder);
  return rows.map((row) => row.movieId);
}

export async function addMovieToList(listId: string, movieId: number): Promise<void> {
  await ensureDatabase();
  const now = new Date();
  await db
    .insert(listMovies)
    .values({ listId, movieId, addedAt: now, sortOrder: 0 })
    .onConflictDoNothing();
}

export async function removeMovieFromList(listId: string, movieId: number): Promise<void> {
  await ensureDatabase();
  await db.delete(listMovies).where(and(eq(listMovies.listId, listId), eq(listMovies.movieId, movieId)));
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

export async function getPinnedActors(userId: string) {
  await ensureDatabase();
  return db
    .select()
    .from(userPinnedActors)
    .where(eq(userPinnedActors.userId, userId))
    .orderBy(userPinnedActors.personName);
}

export async function pinActor(userId: string, personId: number, personName: string): Promise<void> {
  await ensureDatabase();
  await db
    .insert(userPinnedActors)
    .values({ userId, personId, personName, pinnedAt: new Date() })
    .onConflictDoNothing();
}

export async function unpinActor(userId: string, personId: number): Promise<void> {
  await ensureDatabase();
  await db
    .delete(userPinnedActors)
    .where(and(eq(userPinnedActors.userId, userId), eq(userPinnedActors.personId, personId)));
}

export async function seenCountsForPinned(
  userId: string,
  people: { personId: number }[],
  loadMovies: (personId: number) => Promise<{ id: number }[]>,
): Promise<Map<number, { seen: number; total: number } | null>> {
  const counts = new Map<number, { seen: number; total: number } | null>();
  await Promise.all(
    people.map(async (person) => {
      try {
        const movies = await loadMovies(person.personId);
        const statuses = await getMovieStatusesForUser(
          userId,
          movies.map((movie) => movie.id),
        );
        counts.set(person.personId, {
          seen: movies.filter((movie) => statuses.get(movie.id) === 'seen').length,
          total: movies.length,
        });
      } catch {
        counts.set(person.personId, null);
      }
    }),
  );
  return counts;
}

export async function getBestPictureYears(): Promise<number[]> {
  await ensureDatabase();
  const rows = await db
    .selectDistinct({ year: bestPictureNominees.year })
    .from(bestPictureNominees)
    .orderBy(desc(bestPictureNominees.year));
  return rows.map((row) => row.year);
}

export async function getBestPictureYearSummaries(
  userId: string,
): Promise<{ year: number; seen: number; total: number }[]> {
  await ensureDatabase();
  const [nominees, seenRows] = await Promise.all([
    db
      .select({ year: bestPictureNominees.year, movieId: bestPictureNominees.movieId })
      .from(bestPictureNominees),
    db
      .select({ movieId: userMovieStates.movieId })
      .from(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'seen'))),
  ]);
  const seenIds = new Set(seenRows.map((row) => row.movieId));
  const byYear = new Map<number, { seen: number; total: number }>();
  for (const nominee of nominees) {
    const summary = byYear.get(nominee.year) ?? { seen: 0, total: 0 };
    summary.total += 1;
    if (seenIds.has(nominee.movieId)) summary.seen += 1;
    byYear.set(nominee.year, summary);
  }
  return [...byYear.entries()]
    .sort((left, right) => right[0] - left[0])
    .map(([year, summary]) => ({ year, seen: summary.seen, total: summary.total }));
}

export async function getBestPictureNomineesForYear(year: number) {
  await ensureDatabase();
  return db
    .select()
    .from(bestPictureNominees)
    .where(eq(bestPictureNominees.year, year))
    .orderBy(desc(bestPictureNominees.won), asc(bestPictureNominees.sortOrder));
}

/** Starter directors users can pin quickly. */
export const FEATURED_DIRECTORS = [
  { id: 525, name: 'Christopher Nolan' },
  { id: 7467, name: 'David Fincher' },
  { id: 137427, name: 'Denis Villeneuve' },
  { id: 5655, name: 'Wes Anderson' },
] as const;
