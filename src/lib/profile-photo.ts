import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ListImageKind } from './list-photo';

const photoDir = join(dirname(fileURLToPath(import.meta.url)), '../../data/profile-photos');

export async function saveProfilePhoto(userId: string, bytes: Buffer, kind: ListImageKind): Promise<void> {
  await mkdir(photoDir, { recursive: true });
  await deleteProfilePhoto(userId);
  await writeFile(join(photoDir, `${userId}.${kind}`), bytes);
}

export async function readProfilePhoto(userId: string, kind: string): Promise<Buffer> {
  return readFile(join(photoDir, `${userId}.${kind}`));
}

export async function deleteProfilePhoto(userId: string): Promise<void> {
  await Promise.all(
    ['jpg', 'png', 'webp'].map((kind) => rm(join(photoDir, `${userId}.${kind}`), { force: true })),
  );
}
