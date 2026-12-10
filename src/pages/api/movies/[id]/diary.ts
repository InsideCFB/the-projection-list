import type { APIRoute } from 'astro';
import { addMovieLog, deleteMovieLog, parseRating, parseWatchDate, updateMovieLog } from '../../../../lib/diary';
import { clearStatusImport, getMovieStatus, setMovieStatus } from '../../../../lib/movie-status';

export const POST: APIRoute = async ({ params, locals, request, redirect }) => {
  if (!locals.user) return redirect('/login');

  const movieId = Number(params.id);
  const fallback = Number.isFinite(movieId) ? `/movie/${movieId}` : '/';
  const logPage = Number.isFinite(movieId) ? `/movie/${movieId}?tab=log` : '/';
  if (!Number.isFinite(movieId)) return redirect(fallback);

  const form = await request.formData();
  const action = String(form.get('action') ?? 'save');

  if (action === 'delete') {
    const entryId = String(form.get('entryId') ?? '');
    if (entryId) await deleteMovieLog(locals.user.id, movieId, entryId);
    return redirect(logPage);
  }

  const watchedRaw = String(form.get('watchedOn') ?? '').trim();
  const ratingRaw = String(form.get('rating') ?? '').trim();
  const body = String(form.get('body') ?? '');
  const rewatch = form.get('rewatch') === 'on';
  const watchedOn = watchedRaw ? parseWatchDate(watchedRaw) : null;
  const rating = ratingRaw ? parseRating(ratingRaw) : null;
  const entryId = String(form.get('entryId') ?? '');
  const problemPage =
    action === 'update' && entryId ? `${logPage}&entry=${encodeURIComponent(entryId)}` : logPage;

  if (watchedRaw && !watchedOn) return redirect(`${problemPage}&diary=date`);
  if (ratingRaw && rating === null) return redirect(`${problemPage}&diary=rating`);
  if (!watchedOn && rating === null && !body.trim()) return redirect(`${problemPage}&diary=empty`);

  if (action === 'update' && entryId) {
    await updateMovieLog(locals.user.id, movieId, entryId, { watchedOn, rating, body, rewatch });
    return redirect(logPage);
  }

  await addMovieLog(locals.user.id, movieId, { watchedOn, rating, body, rewatch });
  const status = await getMovieStatus(locals.user.id, movieId);
  if (status?.status !== 'seen') await setMovieStatus(locals.user.id, movieId, 'seen');
  else await clearStatusImport(locals.user.id, movieId);
  return redirect(logPage);
};
