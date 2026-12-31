import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, ne, or } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import type { AstroCookies } from 'astro';
import { db, ensureDatabase } from './db';
import { emailTokens, sessions, users, type User } from './db/schema';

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

export class AuthError extends Error {
  constructor(public code: 'email' | 'username' | 'name' | 'invalid') {
    super(code);
  }
}

export function normalizeUsername(value: string): string | null {
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return null;
  return username;
}

function normalizePersonName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length > 40) return null;
  if (name && !/^[\p{L}\p{M}'. -]+$/u.test(name)) return null;
  return name;
}

export async function registerUser(
  email: string,
  password: string,
  displayName: string,
  usernameInput: string,
): Promise<User> {
  await ensureDatabase();
  const normalizedEmail = email.trim().toLowerCase();
  const username = normalizeUsername(usernameInput);
  if (!normalizedEmail.includes('@') || password.length < 8 || !username) {
    throw new AuthError('invalid');
  }

  const existing = await db
    .select({ email: users.email, username: users.username })
    .from(users)
    .where(or(eq(users.email, normalizedEmail), eq(users.username, username)))
    .limit(1);
  if (existing[0]?.email === normalizedEmail) throw new AuthError('email');
  if (existing[0]) throw new AuthError('username');

  const id = nanoid();
  const now = new Date();
  await db.insert(users).values({
    id,
    email: normalizedEmail,
    username,
    passwordHash: hashPassword(password),
    displayName: displayName.trim() || username,
    emailVerifiedAt: now,
    createdAt: now,
  });

  const created = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return created[0];
}

export async function updateProfile(
  userId: string,
  input: { firstName: string; lastName: string; username: string },
): Promise<User> {
  await ensureDatabase();
  const firstName = normalizePersonName(input.firstName);
  const lastName = normalizePersonName(input.lastName);
  const username = normalizeUsername(input.username);
  if (firstName === null || lastName === null) throw new AuthError('name');
  if (!username) throw new AuthError('invalid');

  const current = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = current[0];
  if (!user) throw new AuthError('invalid');

  if (username !== user.username) {
    const taken = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.username, username), ne(users.id, userId)))
      .limit(1);
    if (taken[0]) throw new AuthError('username');
  }

  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  const displayName = fullName || user.displayName;

  try {
    await db
      .update(users)
      .set({ firstName, lastName, username, displayName })
      .where(eq(users.id, userId));
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('UNIQUE')) throw new AuthError('username');
    throw error;
  }

  return { ...user, firstName, lastName, username, displayName };
}

export async function updateUserImage(userId: string, image: string | null): Promise<boolean> {
  await ensureDatabase();
  const current = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!current[0]) return false;
  await db.update(users).set({ image }).where(eq(users.id, userId));
  return true;
}

export async function loginUser(login: string, password: string): Promise<User | null> {
  await ensureDatabase();
  const value = login.trim().toLowerCase();
  if (!value) return null;
  const rows = await db
    .select()
    .from(users)
    .where(value.includes('@') ? eq(users.email, value) : eq(users.username, value))
    .limit(1);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.passwordHash)) return null;
  return user;
}

function hashEmailToken(token: string): string {
  return scryptSync(token, 'tpl-email-token-salt', 32).toString('hex');
}

export async function createEmailToken(userId: string, purpose: 'verify' | 'reset'): Promise<string> {
  await ensureDatabase();
  const token = randomBytes(32).toString('hex');
  const hours = purpose === 'verify' ? 24 : 1;
  const now = new Date();
  await db.delete(emailTokens).where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)));
  await db.insert(emailTokens).values({
    id: hashEmailToken(token),
    userId,
    purpose,
    expiresAt: new Date(now.getTime() + hours * 60 * 60 * 1000),
    createdAt: now,
  });
  return token;
}

export async function consumeEmailToken(
  token: string,
  purpose: 'verify' | 'reset',
): Promise<string | null> {
  await ensureDatabase();
  if (!token) return null;
  const id = hashEmailToken(token);
  const now = new Date();
  const rows = await db
    .select()
    .from(emailTokens)
    .where(and(eq(emailTokens.id, id), eq(emailTokens.purpose, purpose), gt(emailTokens.expiresAt, now)))
    .limit(1);
  const match = rows[0];
  if (!match) return null;
  await db.delete(emailTokens).where(eq(emailTokens.id, id));
  return match.userId;
}

export async function markEmailVerified(userId: string): Promise<void> {
  await ensureDatabase();
  await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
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
