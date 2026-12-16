import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db, ensureDatabase } from './db';
import { deleteListPhoto } from './list-photo';
import { getMovieStatusesForUser } from './movie-status';
import { getMovie, getPersonActingMovies, getPersonDirectedMovies, type MovieSummary } from './tmdb';
import {
  bestPictureNominees,
  listFollows,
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

export async function getCustomListSummaries(
  userId: string,
  viewerId = userId,
  omitNames: string[] = [],
) {
  await ensureDatabase();
  return summarizeListCards(viewerId, await getEditableLists(userId), omitNames);
}

export async function getFollowedListSummaries(userId: string) {
  await ensureDatabase();
  const [followed, editable] = await Promise.all([
    db
      .select({ list: lists })
      .from(listFollows)
      .innerJoin(lists, eq(listFollows.listId, lists.id))
      .where(and(eq(listFollows.userId, userId), eq(lists.visibility, 'public'))),
    getEditableLists(userId),
  ]);
  const editing = new Set(editable.map((list) => list.id));
  const visible = followed.map((row) => row.list).filter((list) => !editing.has(list.id));
  return summarizeListCards(userId, visible);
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

export type ListRole = 'owner' | 'co-owner' | 'member' | 'invited' | 'follower' | 'viewer';

export function canEditList(role: ListRole): boolean {
  return role === 'owner' || role === 'co-owner' || role === 'member';
}

export function canManageList(role: ListRole): boolean {
  return role === 'owner' || role === 'co-owner';
}

export async function getAccessibleList(userId: string, listId: string) {
  await ensureDatabase();
  const listsForId = await db.select().from(lists).where(eq(lists.id, listId)).limit(1);
  const list = listsForId[0];
  if (!list) return null;
  if (list.userId === userId) return { list, role: 'owner' as const };

  const members = await db
    .select({ status: listMembers.status, role: listMembers.role })
    .from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId)))
    .limit(1);
  if (members[0]?.status === 'active') {
    return { list, role: members[0].role === 'co-owner' ? ('co-owner' as const) : ('member' as const) };
  }
  if (members[0]?.status === 'invited') return { list, role: 'invited' as const };
  const followed = await db
    .select({ userId: listFollows.userId })
    .from(listFollows)
    .where(and(eq(listFollows.listId, listId), eq(listFollows.userId, userId)))
    .limit(1);
  if (followed[0] && list.visibility === 'public') return { list, role: 'follower' as const };
  return { list, role: 'viewer' as const };
}

export async function setListVisibility(
  userId: string,
  listId: string,
  visibility: 'private' | 'public',
): Promise<boolean> {
  await ensureDatabase();
  const access = await getAccessibleList(userId, listId);
  if (!access || !canManageList(access.role)) return false;
  await db.update(lists).set({ visibility }).where(eq(lists.id, listId));
  return true;
}

export async function updateListDetails(
  userId: string,
  listId: string,
  name: string,
  description: string,
): Promise<boolean> {
  await ensureDatabase();
  const access = await getAccessibleList(userId, listId);
  if (!access || !canManageList(access.role)) return false;
  const nextName = name.trim().slice(0, 80);
  if (!nextName) return false;
  await db
    .update(lists)
    .set({ name: nextName, description: description.trim().slice(0, 500) })
    .where(eq(lists.id, listId));
  return true;
}

export async function updateListImage(userId: string, listId: string, image: string | null): Promise<boolean> {
  await ensureDatabase();
  const access = await getAccessibleList(userId, listId);
  if (!access || !canManageList(access.role)) return false;
  await db.update(lists).set({ image }).where(eq(lists.id, listId));
  return true;
}

export type ListParticipant = {
  userId: string;
  username: string;
  displayName: string;
  role: 'owner' | 'co-owner' | 'member';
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
        role: listMembers.role,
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
      role: member.role === 'co-owner' ? 'co-owner' : 'member',
      status: member.status,
    });
  }

  return participants;
}

export async function countPendingInvites(userId: string): Promise<number> {
  await ensureDatabase();
  const [row] = await db
    .select({ total: sql<number>`count(*)` })
    .from(listMembers)
    .where(and(eq(listMembers.userId, userId), eq(listMembers.status, 'invited')));
  return Number(row?.total ?? 0);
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

export async function inviteToList(actorId: string, listId: string, inviteeId: string): Promise<boolean> {
  await ensureDatabase();
  const access = await getAccessibleList(actorId, listId);
  if (!access || !canManageList(access.role) || !inviteeId || inviteeId === access.list.userId) return false;

  const invitee = await db.select({ id: users.id }).from(users).where(eq(users.id, inviteeId)).limit(1);
  if (!invitee[0]) return false;

  await db
    .insert(listMembers)
    .values({ listId, userId: inviteeId, status: 'invited', role: 'member', createdAt: new Date() })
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

export async function leaveSharedList(userId: string, listId: string): Promise<boolean> {
  await ensureDatabase();
  const access = await getAccessibleList(userId, listId);
  if (!access || (access.role !== 'member' && access.role !== 'co-owner')) return false;
  await db
    .delete(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, userId)));
  return true;
}

export async function setListMemberRole(
  actorId: string,
  listId: string,
  memberId: string,
  role: 'member' | 'co-owner',
): Promise<boolean> {
  await ensureDatabase();
  const access = await getAccessibleList(actorId, listId);
  if (!access || !canManageList(access.role) || !memberId || memberId === actorId) return false;
  if (memberId === access.list.userId) return false;
  const rows = await db
    .select({ userId: listMembers.userId })
    .from(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, memberId), eq(listMembers.status, 'active')))
    .limit(1);
  if (!rows[0]) return false;
  await db
    .update(listMembers)
    .set({ role })
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, memberId)));
  return true;
}

export async function removeListMember(actorId: string, listId: string, memberId: string): Promise<boolean> {
  await ensureDatabase();
  if (!memberId) return false;
  const access = await getAccessibleList(actorId, listId);
  if (!access) return false;

  if (memberId === actorId) {
    if (access.role !== 'member' && access.role !== 'co-owner') return false;
    await db
      .delete(listMembers)
      .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, actorId)));
    return true;
  }

  if (memberId === access.list.userId || !canManageList(access.role)) return false;
  await db
    .delete(listMembers)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.userId, memberId)));
  return true;
}

export async function followList(userId: string, listId: string): Promise<boolean> {
  await ensureDatabase();
  const access = await getAccessibleList(userId, listId);
  if (!access || access.list.visibility !== 'public' || canEditList(access.role)) return false;
  await db
    .insert(listFollows)
    .values({ userId, listId, createdAt: new Date() })
    .onConflictDoNothing();
  return true;
}

export async function unfollowList(userId: string, listId: string): Promise<void> {
  await ensureDatabase();
  await db
    .delete(listFollows)
    .where(and(eq(listFollows.userId, userId), eq(listFollows.listId, listId)));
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
  const members = await db
    .select({ status: listMembers.status })
    .from(listMembers)
    .where(eq(listMembers.listId, listId));
  if (members.some((member) => member.status === 'active')) return false;
  await deleteListPhoto(listId);
  await db.delete(lists).where(eq(lists.id, listId));
  return true;
}

/** Movies the user specifically marked to watch. */
export async function getWatchlistMovieIds(userId: string): Promise<number[]> {
  await ensureDatabase();
  const rows = await db
    .select({ movieId: userMovieStates.movieId })
    .from(userMovieStates)
    .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'want')))
    .orderBy(desc(userMovieStates.updatedAt));
  return rows.map((row) => row.movieId);
}

/** Unseen movies from the watchlist, the user's lists, lists they follow, and people they follow. */
async function collectUnseenMovies(userId: string): Promise<{ ids: number[]; known: Map<number, MovieSummary> }> {
  await ensureDatabase();
  const [editable, followed, directors, actors, wanted, seen] = await Promise.all([
    getEditableLists(userId),
    db
      .select({ listId: listFollows.listId })
      .from(listFollows)
      .innerJoin(lists, eq(listFollows.listId, lists.id))
      .where(and(eq(listFollows.userId, userId), eq(lists.visibility, 'public'))),
    getPinnedDirectors(userId),
    getPinnedActors(userId),
    db
      .select({ movieId: userMovieStates.movieId })
      .from(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'want'))),
    db
      .select({ movieId: userMovieStates.movieId })
      .from(userMovieStates)
      .where(and(eq(userMovieStates.userId, userId), eq(userMovieStates.status, 'seen'))),
  ]);

  const listIds = [...new Set([...editable.map((list) => list.id), ...followed.map((row) => row.listId)])];
  const [saved, directed, acting] = await Promise.all([
    listIds.length
      ? db
          .select({ movieId: listMovies.movieId })
          .from(listMovies)
          .where(inArray(listMovies.listId, listIds))
      : Promise.resolve([]),
    Promise.all(directors.map((person) => getPersonDirectedMovies(person.personId).catch(() => []))),
    Promise.all(actors.map((person) => getPersonActingMovies(person.personId).catch(() => []))),
  ]);

  const seenIds = new Set(seen.map((row) => row.movieId));
  const ids = new Set<number>();
  const known = new Map<number, MovieSummary>();
  for (const row of [...wanted, ...saved]) {
    if (!seenIds.has(row.movieId)) ids.add(row.movieId);
  }
  for (const movies of [...directed, ...acting]) {
    for (const movie of movies) {
      if (seenIds.has(movie.id)) continue;
      ids.add(movie.id);
      known.set(movie.id, movie);
    }
  }
  return { ids: [...ids], known };
}

export async function getUnseenMovieIds(userId: string): Promise<number[]> {
  return (await collectUnseenMovies(userId)).ids;
}

export async function getUnseenMovies(userId: string): Promise<MovieSummary[]> {
  const { ids, known } = await collectUnseenMovies(userId);
  const missing = ids.filter((id) => !known.has(id));
  for (let index = 0; index < missing.length; index += 6) {
    const loaded = await Promise.all(missing.slice(index, index + 6).map((id) => getMovie(id).catch(() => null)));
    for (const movie of loaded) {
      if (movie) known.set(movie.id, movie);
    }
  }
  return ids
    .flatMap((id) => {
      const movie = known.get(id);
      return movie ? [movie] : [];
    })
    .sort((left, right) => (right.release_date || '').localeCompare(left.release_date || ''));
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

export async function getListMovieAddedBy(listId: string): Promise<Map<number, string | null>> {
  await ensureDatabase();
  const rows = await db
    .select({
      movieId: listMovies.movieId,
      displayName: users.displayName,
    })
    .from(listMovies)
    .leftJoin(users, eq(listMovies.addedBy, users.id))
    .where(eq(listMovies.listId, listId));
  return new Map(rows.map((row) => [row.movieId, row.displayName]));
}

export async function addMovieToList(listId: string, movieId: number, addedBy: string): Promise<void> {
  await ensureDatabase();
  const now = new Date();
  await db
    .insert(listMovies)
    .values({ listId, movieId, addedAt: now, addedBy, sortOrder: 0 })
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

export const LIST_SECTION_KEYS = ['watchlist', 'mine', 'directors', 'actors', 'site', 'followed'] as const;
export type ListSectionKey = (typeof LIST_SECTION_KEYS)[number];

const DEFAULT_LIST_ORDER: ListSectionKey[] = ['watchlist', 'mine', 'directors', 'actors', 'site', 'followed'];

export function parseListSectionOrder(value: string | null | undefined): ListSectionKey[] {
  const picked = String(value ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter((key): key is ListSectionKey => (LIST_SECTION_KEYS as readonly string[]).includes(key));
  const seen = new Set(picked);
  return [...picked, ...DEFAULT_LIST_ORDER.filter((key) => !seen.has(key))];
}

export async function getListSectionOrder(userId: string): Promise<ListSectionKey[]> {
  await ensureDatabase();
  const rows = await db
    .select({ listOrder: users.listOrder })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return parseListSectionOrder(rows[0]?.listOrder);
}

export async function moveListSection(
  userId: string,
  key: ListSectionKey,
  direction: 'up' | 'down',
): Promise<void> {
  const order = await getListSectionOrder(userId);
  const index = order.indexOf(key);
  const next = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || next < 0 || next >= order.length) return;
  const swapped = [...order];
  const current = swapped[index];
  swapped[index] = swapped[next];
  swapped[next] = current;
  await db.update(users).set({ listOrder: swapped.join(',') }).where(eq(users.id, userId));
}

/** Starter directors users can pin quickly. */
export const FEATURED_DIRECTORS = [
  { id: 525, name: 'Christopher Nolan' },
  { id: 7467, name: 'David Fincher' },
  { id: 137427, name: 'Denis Villeneuve' },
  { id: 5655, name: 'Wes Anderson' },
] as const;
