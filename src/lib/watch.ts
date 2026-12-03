import { and, eq } from 'drizzle-orm';
import { db, ensureDatabase } from './db';
import { movieWatchOffers } from './db/schema';
import { getMovieWatchProviders, type WatchOffer, type WatchOffers } from './tmdb';

const REGION = 'US';
const FRESH_FOR_MS = 24 * 60 * 60 * 1000;

type StoredOffers = {
  theaters?: string | null;
  stream: WatchOffer[];
  rent: WatchOffer[];
  buy: WatchOffer[];
};

function fromRow(link: string | null, offersJson: string): WatchOffers | null {
  const offers = JSON.parse(offersJson) as StoredOffers;
  if (!('theaters' in offers)) return null;
  return {
    region: REGION,
    link,
    theaters: offers.theaters ?? null,
    stream: offers.stream ?? [],
    rent: offers.rent ?? [],
    buy: offers.buy ?? [],
  };
}

/** US watch options for one movie. Uses a saved copy from the last day, then asks TMDB again. */
export async function getWatchOffers(movieId: number): Promise<WatchOffers | null> {
  await ensureDatabase();
  const rows = await db
    .select()
    .from(movieWatchOffers)
    .where(and(eq(movieWatchOffers.movieId, movieId), eq(movieWatchOffers.region, REGION)))
    .limit(1);
  const cached = rows[0];
  const cachedOffers = cached ? fromRow(cached.link, cached.offersJson) : null;
  const fresh = cached && cachedOffers ? Date.now() - cached.fetchedAt.getTime() < FRESH_FOR_MS : false;
  if (cachedOffers && fresh) return cachedOffers;

  try {
    const offers = await getMovieWatchProviders(movieId, REGION);
    const payload = JSON.stringify({
      theaters: offers.theaters,
      stream: offers.stream,
      rent: offers.rent,
      buy: offers.buy,
    });
    const now = new Date();
    await db
      .insert(movieWatchOffers)
      .values({
        movieId,
        region: REGION,
        link: offers.link,
        offersJson: payload,
        fetchedAt: now,
      })
      .onConflictDoUpdate({
        target: [movieWatchOffers.movieId, movieWatchOffers.region],
        set: {
          link: offers.link,
          offersJson: payload,
          fetchedAt: now,
        },
      });
    return offers;
  } catch {
    if (cachedOffers) return cachedOffers;
    return null;
  }
}
