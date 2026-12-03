import { defineMiddleware } from 'astro:middleware';
import { getSessionUser } from './lib/auth';

const FORM_CONTENT_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];

function isFormPost(request: Request): boolean {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return false;
  const contentType = request.headers.get('content-type');
  if (!contentType) return true;
  const value = contentType.toLowerCase();
  return FORM_CONTENT_TYPES.some((type) => value.includes(type));
}

export const onRequest = defineMiddleware(async (context, next) => {
  if (isFormPost(context.request)) {
    const origin = context.request.headers.get('origin');
    const host = context.request.headers.get('host');
    if (origin && host) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        originHost = '';
      }
      if (originHost !== host) {
        return new Response('Cross-site POST form submissions are forbidden', { status: 403 });
      }
    }
  }

  context.locals.user = await getSessionUser(context.cookies);
  return next();
});
