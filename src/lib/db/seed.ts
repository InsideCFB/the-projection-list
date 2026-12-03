import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import nominees from './best-picture.json';
import { bestPictureNominees } from './schema';
import type * as schema from './schema';

/**
 * Best Picture nominees for every ceremony, 1929 through 2026.
 * `year` is the ceremony year (2024 is Oppenheimer). 1933 is absent
 * because the Academy held no ceremony that year. 1930 includes both
 * ceremonies: April (The Broadway Melody) and November (All Quiet on the Western Front).
 * 1929–2024 come from delventhalz/json-nominations; 2025 and 2026 are added by hand.
 */
const ROWS = nominees;

export async function seedBestPictureNominees(
  database: BetterSQLite3Database<typeof schema>,
): Promise<void> {
  await database.delete(bestPictureNominees);
  const chunkSize = 80;
  for (let index = 0; index < ROWS.length; index += chunkSize) {
    await database.insert(bestPictureNominees).values(ROWS.slice(index, index + chunkSize));
  }
}
