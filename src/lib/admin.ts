import { db, ensureDatabase } from './db';
import { users } from './db/schema';

export type AdminUser = {
  id: string;
  username: string;
  displayName: string;
  email: string;
  isAdmin: boolean;
  createdAt: Date;
};

export async function listUsersForAdmin(): Promise<AdminUser[]> {
  await ensureDatabase();
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      email: users.email,
      isAdmin: users.isAdmin,
      createdAt: users.createdAt,
    })
    .from(users);

  return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}
