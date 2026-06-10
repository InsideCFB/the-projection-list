import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import type { AstroCookies } from 'astro';
import { db, ensureDatabase } from './db';
import { sessions, users, type User } from './db/schema';

const SESSION_COOKIE = 'tpl_session';
const SESSION_DAYS = 30;

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const attempt = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (attempt.length !== expected.length) return false;
  return timingSafeEqual(attempt, expected);
}

function hashSessionToken(token: string): string {
  return scryptSync(token, 'tpl-session-salt', 32).toString('hex');
}

export async function registerUser(email: string, password: string, displayName: string): Promise<User> {
  await ensureDatabase();
  const normalizedEmail = email.trim().toLowerCase();
  const id = nanoid();
  const now = new Date();

  await db.insert(users).values({
    id,
    email: normalizedEmail,
    passwordHash: hashPassword(password),
    displayName: displayName.trim() || normalizedEmail.split('@')[0],
    createdAt: now,
  });

  const created = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return created[0];
}

export async function loginUser(email: string, password: string): Promise<User | null> {
  await ensureDatabase();
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash)) return null;
  return user;
}

export async function createSession(userId: string): Promise<string> {
  await ensureDatabase();
  const token = randomBytes(32).toString('hex');
  const sessionId = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(sessions).values({ id: sessionId, userId, expiresAt });
  return token;
}

export function setSessionCookie(cookies: AstroCookies, token: string): void {
  cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function destroySession(cookies: AstroCookies): Promise<void> {
  await ensureDatabase();
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    const sessionId = hashSessionToken(token);
    await db.delete(sessions).where(eq(sessions.id, sessionId));
  }
  cookies.delete(SESSION_COOKIE, { path: '/' });
}

export async function getSessionUser(cookies: AstroCookies): Promise<User | null> {
  await ensureDatabase();
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const sessionId = hashSessionToken(token);
  const now = new Date();
  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, now)))
    .limit(1);

  return rows[0]?.user ?? null;
}
