import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// This file lives in src/lib/db, so three levels up is the project root in source
// and in the production bundle under dist/server/chunks.
const rootDir = join(dirname(fileURLToPath(import.meta.url)), '../../..');

export function getDatabasePath(): string {
  return process.env.DATABASE_PATH ?? join(rootDir, 'data', 'projection-list.db');
}

export function getDataDir(): string {
  return dirname(getDatabasePath());
}
