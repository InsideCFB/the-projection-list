import { and, eq } from 'drizzle-orm';
import rewatchables from './db/rewatchables.json';
import { db, ensureDatabase } from './db';
import { userSiteListFollows } from './db/schema';
import { getBestPictureYearSummaries } from './lists';
import { getMovieStatusesForUser } from './movie-status';

export type SiteListSlug = 'best-picture' | 'rewatchables';

export type RewatchableEpisode = {
  date: string;
  guests: string[];
};

export type RewatchableMovie = {
  movieId: number;
  title: string;
  year: number;
  posterPath: string | null;
  episodes: RewatchableEpisode[];
};

export const REWATCHABLES = rewatchables as RewatchableMovie[];

export const SITE_LISTS: {
  slug: SiteListSlug;
  name: string;
  description: string;
  href: string;
  image: string;
}[] = [
  {
    slug: 'best-picture',
    name: 'Best Picture nominees',
    description: 'Every Best Picture nominee, grouped by ceremony year.',
    href: '/lists/best-picture',
    image: '/site-lists/best-picture.png',
  },
  {
    slug: 'rewatchables',
    name: 'The Rewatchables',
    description: 'Movies discussed on The Ringer’s Rewatchables podcast.',
    href: '/lists/rewatchables',
    image: '/site-lists/rewatchables.jpg',
  },
];

export function isSiteListSlug(value: string): value is SiteListSlug {
  return SITE_LISTS.some((list) => list.slug === value);
}

export function getSiteList(slug: string) {
  return SITE_LISTS.find((list) => list.slug === slug) ?? null;
}

export async function getFollowedSiteListSlugs(userId: string): Promise<Set<SiteListSlug>> {
  await ensureDatabase();
  const rows = await db
    .select({ slug: userSiteListFollows.slug })
    .from(userSiteListFollows)
    .where(eq(userSiteListFollows.userId, userId));
  return new Set(rows.map((row) => row.slug).filter(isSiteListSlug));
}

export async function isFollowingSiteList(userId: string, slug: SiteListSlug): Promise<boolean> {
  await ensureDatabase();
  const rows = await db
    .select({ slug: userSiteListFollows.slug })
    .from(userSiteListFollows)
    .where(and(eq(userSiteListFollows.userId, userId), eq(userSiteListFollows.slug, slug)))
    .limit(1);
  return rows.length > 0;
}

export async function followSiteList(userId: string, slug: SiteListSlug): Promise<void> {
  await ensureDatabase();
  await db
    .insert(userSiteListFollows)
    .values({ userId, slug, createdAt: new Date() })
    .onConflictDoNothing();
}

export async function unfollowSiteList(userId: string, slug: SiteListSlug): Promise<void> {
  await ensureDatabase();
  await db
    .delete(userSiteListFollows)
    .where(and(eq(userSiteListFollows.userId, userId), eq(userSiteListFollows.slug, slug)));
}

export async function getFollowedSiteListCards(userId: string): Promise<
  { slug: SiteListSlug; name: string; href: string; image: string; meta: string }[]
> {
  const followed = await getFollowedSiteListSlugs(userId);
  const cards = [];

  for (const list of SITE_LISTS) {
    if (!followed.has(list.slug)) continue;
    let meta = 'Following';
    if (list.slug === 'best-picture') {
      const years = await getBestPictureYearSummaries(userId);
      const seen = years.reduce((total, year) => total + year.seen, 0);
      const count = years.reduce((total, year) => total + year.total, 0);
      meta = `${seen} / ${count} seen`;
    }
    if (list.slug === 'rewatchables') {
      const statuses = await getMovieStatusesForUser(
        userId,
        REWATCHABLES.map((movie) => movie.movieId),
      );
      const seen = REWATCHABLES.filter((movie) => statuses.get(movie.movieId) === 'seen').length;
      meta = `${seen} / ${REWATCHABLES.length} seen`;
    }
    cards.push({ slug: list.slug, name: list.name, href: list.href, image: list.image, meta });
  }

  return cards;
}
