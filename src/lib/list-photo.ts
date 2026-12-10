import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const photoDir = join(dirname(fileURLToPath(import.meta.url)), '../../data/list-photos');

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

export async function saveListPhoto(listId: string, bytes: Buffer, kind: ListImageKind): Promise<void> {
  await mkdir(photoDir, { recursive: true });
  await deleteListPhoto(listId);
  await writeFile(join(photoDir, `${listId}.${kind}`), bytes);
}

export async function readListPhoto(listId: string, kind: string): Promise<Buffer> {
  return readFile(join(photoDir, `${listId}.${kind}`));
}

export async function deleteListPhoto(listId: string): Promise<void> {
  await Promise.all(
    ['jpg', 'png', 'webp'].map((kind) => rm(join(photoDir, `${listId}.${kind}`), { force: true })),
  );
}
