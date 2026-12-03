export function sameOriginPath(request: Request, fallback: string): string {
  const referer = request.headers.get('referer');
  if (!referer) return fallback;
  try {
    const from = new URL(referer);
    const here = new URL(request.url);
    if (from.origin === here.origin) return `${from.pathname}${from.search}`;
  } catch {
    return fallback;
  }
  return fallback;
}
