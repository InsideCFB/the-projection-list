import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDataDir } from './db/data-dir';
import type { ListImageKind } from './list-photo';

const kinds = ['jpg', 'png', 'webp'] as const;

function photoDir(): string {
  return join(getDataDir(), 'profile-photos');
}

function legacyPhotoDirs(): string[] {
  // Older production builds resolved this next to the bundled server files.
  return [join(dirname(fileURLToPath(import.meta.url)), '../../data/profile-photos')];
}

function photoName(userId: string, kind: string): string {
  return `${userId}.${kind}`;
}

async function existingPhotoPath(userId: string, kind: string): Promise<string | null> {
  const name = photoName(userId, kind);
  const candidates = [join(photoDir(), name), ...legacyPhotoDirs().map((dir) => join(dir, name))];
  for (const path of candidates) {
    try {
      await access(path);
      return path;
    } catch {
      // Try the next location.
    }
  }
  return null;
}

export async function hasProfilePhoto(userId: string, kind: string | null | undefined): Promise<boolean> {
  if (!kind) return false;
  return (await existingPhotoPath(userId, kind)) !== null;
}

export async function saveProfilePhoto(userId: string, bytes: Buffer, kind: ListImageKind): Promise<void> {
  const dir = photoDir();
  await mkdir(dir, { recursive: true });
  await deleteProfilePhoto(userId);
  await writeFile(join(dir, photoName(userId, kind)), bytes);
}

export async function readProfilePhoto(userId: string, kind: string): Promise<Buffer> {
  const path = await existingPhotoPath(userId, kind);
  if (!path) throw new Error('Profile photo missing');
  const bytes = await readFile(path);
  const primary = join(photoDir(), photoName(userId, kind));
  if (path !== primary) {
    await mkdir(photoDir(), { recursive: true });
    await writeFile(primary, bytes);
  }
  return bytes;
}

export async function deleteProfilePhoto(userId: string): Promise<void> {
  const dirs = [photoDir(), ...legacyPhotoDirs()];
  await Promise.all(
    dirs.flatMap((dir) => kinds.map((kind) => rm(join(dir, photoName(userId, kind)), { force: true }))),
  );
}
