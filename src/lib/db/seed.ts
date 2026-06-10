import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { bestPictureNominees } from './schema';
import type * as schema from './schema';

/** Academy Award Best Picture nominees (TMDB movie IDs). */
const NOMINEES: Record<number, { id: number; title: string }[]> = {
  2024: [
    { id: 872585, title: 'Oppenheimer' },
    { id: 792307, title: 'Poor Things' },
    { id: 466420, title: 'Killers of the Flower Moon' },
    { id: 346698, title: 'Barbie' },
    { id: 840430, title: 'The Holdovers' },
    { id: 666277, title: 'Past Lives' },
    { id: 1022796, title: 'American Fiction' },
    { id: 915935, title: 'Anatomy of a Fall' },
    { id: 467244, title: 'The Zone of Interest' },
    { id: 822466, title: 'Maestro' },
  ],
  2023: [
    { id: 545611, title: 'Everything Everywhere All at Once' },
    { id: 49046, title: 'All Quiet on the Western Front' },
    { id: 76600, title: 'Avatar: The Way of Water' },
    { id: 674324, title: 'The Banshees of Inisherin' },
    { id: 614934, title: 'Elvis' },
    { id: 804095, title: 'The Fabelmans' },
    { id: 817758, title: 'Tár' },
    { id: 361743, title: 'Top Gun: Maverick' },
    { id: 497698, title: 'Triangle of Sadness' },
    { id: 777245, title: 'Women Talking' },
  ],
  2022: [
    { id: 776503, title: 'CODA' },
    { id: 581032, title: "Don't Look Up" },
    { id: 438631, title: 'Dune' },
    { id: 615656, title: 'Drive My Car' },
    { id: 653851, title: 'King Richard' },
    { id: 615777, title: 'Licorice Pizza' },
    { id: 615904, title: 'Nightmare Alley' },
    { id: 615658, title: 'The Power of the Dog' },
    { id: 511322, title: 'West Side Story' },
  ],
  2021: [
    { id: 581734, title: 'Nomadland' },
    { id: 500840, title: 'Promising Young Woman' },
    { id: 496243, title: 'Minari' },
    { id: 520763, title: 'The Trial of the Chicago 7' },
    { id: 581032, title: 'Mank' },
    { id: 502356, title: 'The Father' },
    { id: 582014, title: 'Judas and the Black Messiah' },
    { id: 502033, title: 'Sound of Metal' },
  ],
};

export async function seedBestPictureNominees(
  database: BetterSQLite3Database<typeof schema>,
): Promise<void> {
  const existing = await database.select().from(bestPictureNominees).limit(1);
  if (existing.length > 0) return;

  const rows = Object.entries(NOMINEES).flatMap(([year, movies]) =>
    movies.map((movie, index) => ({
      year: Number(year),
      movieId: movie.id,
      title: movie.title,
      sortOrder: index,
    })),
  );

  await database.insert(bestPictureNominees).values(rows);
}
