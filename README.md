# The Projection List

A movie discovery website powered by [The Movie Database (TMDB)](https://www.themoviedb.org/) API.

Built with [Astro](https://astro.build/) — server-rendered pages so your TMDB token stays on the server.

## Local setup

1. Copy environment variables:

   ```bash
   cp .env.example .env
   ```

2. Add your TMDB read access token to `.env`:

   ```
   TMDB_READ_ACCESS_TOKEN=...
   ```

3. Install dependencies and start the dev server:

   ```bash
   npm install
   npm run dev
   ```

4. Open http://localhost:4321

## What’s included

- Home page with **Now playing** and **Popular** movie grids
- **Release calendar** (`/calendar`) with month grid + list toggle
- **Search** (`/search?q=...`)
- **Movie detail** pages (`/movie/{id}`)
- **Accounts** — register at `/register`, sign in at `/login`
- **Global seen tracking** — mark a movie once; it updates everywhere
- **Lists** (`/lists`)
  - Custom lists you create
  - **Shared lists** — invite a friend by email; both can add movies and see who has seen what
  - **Watchlist** (`/watchlist`) — every title across your lists, plus “want to watch”
  - **Directors** folder — pin Nolan, Fincher, etc.; filmography with seen/unseen
  - **Best Picture Nominees** by year (2021–2024 seeded)
- **TMDB cache** — movies are stored locally the first time you touch them; later list views read SQLite instead of TMDB
- Daily TMDB refresh for cached titles (`GET /api/cron/tmdb-sync`, or automatically about once a day while the app is in use)
- TMDB attribution in the footer

Local data is stored in `data/projection-list.db` (SQLite). Reset with `npm run db:reset`.

## TMDB

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Data model (cache + shared lists)

The app does **not** mirror the whole TMDB catalog. Search, home, and calendars still call TMDB live. When you open a title, add it to a list, or pull a director’s filmography, that record is written to a local `movies` table and reused.

A background job (and `/api/cron/tmdb-sync`) asks TMDB which IDs changed recently, intersects that with movies you already have, and refreshes only those rows.

Seen/want status is stored per **user + movie**, not per list — mark Oppenheimer seen once and it updates on every list it appears on. Shared lists add a members table so collaborators can add titles and see each other’s status on the same list.

Optional production cron (Bearer token must match `CRON_SECRET`):

```
curl -H "Authorization: Bearer $CRON_SECRET" https://your-host/api/cron/tmdb-sync
```

## Deploy (later)

The app uses Astro’s Node adapter (`output: 'server'`). Vercel, Railway, or any Node host works once you set `TMDB_READ_ACCESS_TOKEN` in production.
