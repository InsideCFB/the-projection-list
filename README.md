# Film Stax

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
  - **Directors** folder — pin Nolan, Fincher, etc.; filmography with seen/unseen
  - **Best Picture Nominees** by ceremony year (1929–2026; no ceremony in 1933)
- TMDB attribution in the footer

Local data is stored in `data/projection-list.db` (SQLite). Reset with `npm run db:reset`.

## TMDB

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Deploy (later)

The app uses Astro’s Node adapter (`output: 'server'`). Vercel, Railway, or any Node host works once you set `TMDB_READ_ACCESS_TOKEN` in production.
