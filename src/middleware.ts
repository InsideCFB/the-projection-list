import { defineMiddleware } from 'astro:middleware';
import { getSessionUser } from './lib/auth';
import { maybeSyncTmdbInBackground } from './lib/tmdb-sync';

export const onRequest = defineMiddleware(async (context, next) => {
  context.locals.user = await getSessionUser(context.cookies);
  maybeSyncTmdbInBackground();
  return next();
});
