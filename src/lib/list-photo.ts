import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDataDir } from './db/data-dir';

const kinds = ['jpg', 'png', 'webp'] as const;

function photoDir(): string {
  return join(getDataDir(), 'list-photos');
}

function legacyPhotoDirs(): string[] {
  return [join(dirname(fileURLToPath(import.meta.url)), '../../data/list-photos')];
}

function photoName(listId: string, kind: string): string {
  return `${listId}.${kind}`;
}

async function existingPhotoPath(listId: string, kind: string): Promise<string | null> {
  const name = photoName(listId, kind);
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

export type ListImageKind = 'jpg' | 'png' | 'webp';

export function sniffListImage(bytes: Buffer): ListImageKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function listImageType(kind: string): string {
  if (kind === 'png') return 'image/png';
  if (kind === 'webp') return 'image/webp';
  return 'image/jpeg';
}

export async function hasListPhoto(listId: string, kind: string | null | undefined): Promise<boolean> {
  if (!kind) return false;
  return (await existingPhotoPath(listId, kind)) !== null;
}

export async function saveListPhoto(listId: string, bytes: Buffer, kind: ListImageKind): Promise<void> {
  const dir = photoDir();
  await mkdir(dir, { recursive: true });
  await deleteListPhoto(listId);
  await writeFile(join(dir, photoName(listId, kind)), bytes);
}

export async function readListPhoto(listId: string, kind: string): Promise<Buffer> {
  const path = await existingPhotoPath(listId, kind);
  if (!path) throw new Error('List photo missing');
  const bytes = await readFile(path);
  const primary = join(photoDir(), photoName(listId, kind));
  if (path !== primary) {
    await mkdir(photoDir(), { recursive: true });
    await writeFile(primary, bytes);
  }
  return bytes;
}

export async function deleteListPhoto(listId: string): Promise<void> {
  const dirs = [photoDir(), ...legacyPhotoDirs()];
  await Promise.all(
    dirs.flatMap((dir) => kinds.map((kind) => rm(join(dir, photoName(listId, kind)), { force: true }))),
  );
}
