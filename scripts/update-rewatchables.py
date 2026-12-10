#!/usr/bin/env python3
"""Refresh The Rewatchables movie list from the show's podcast feed.

Episode titles and air dates come from the public RSS feed. New movie titles
are matched to TMDB. Movies already in the saved list are reused.
"""

from __future__ import annotations

import html
import json
import os
import re
import time
import urllib.parse
import urllib.request
from datetime import timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from zoneinfo import ZoneInfo

FEED_URL = "https://feeds.megaphone.fm/the-rewatchables"
# The feed stamps pubDate in UTC. A Monday-night episode is often already
# Tuesday there. Spotify shows the US date, so keep the Eastern calendar day.
AIR_TZ = ZoneInfo("America/New_York")
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "lib" / "db" / "rewatchables.json"
SKIP = re.compile(
    r"mailbag|selection show|welcome to the rewatchables|^intro:|most rewatchable movies",
    re.I,
)
# Episode nicknames that should use a specific TMDB movie.
OVERRIDES = {
    "ocean s 11": 161,
    "oceans 11": 161,
    "ocean s eleven": 161,
    "9 to 5": 19494,
    "nine to five": 19494,
    "borat": 496,
    "ocean s 12": 163,
    "oceans 12": 163,
}


def norm(value: str) -> str:
    value = value.lower().replace("&", " and ")
    value = value.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    value = re.sub(r"[^a-z0-9]+", " ", value)
    return " ".join(value.split())


def split_title(title: str) -> tuple[str, str]:
    # "With" inside a quoted title, as in Die Hard With a Vengeance, is part of the movie.
    quoted = re.search(r"[’'\"]\s+(?:with|wth)\s+", title, flags=re.I)
    if quoted:
        return title[: quoted.start() + 1], title[quoted.end() :]
    parts = re.split(r"\s+(?:with|wth)\s+", title, maxsplit=1, flags=re.I)
    return parts[0], parts[1] if len(parts) > 1 else ""


def movie_name(title: str) -> str | None:
    if SKIP.search(title):
        return None
    head, _tail = split_title(title)
    head = re.sub(r"\s+LIVE$", "", head, flags=re.I).strip()
    if len(head) >= 2 and head[0] in "‘'“\"" and head[-1] in "’'”\"":
        head = head[1:-1].strip()
    elif "‘" in head or "'" in head:
        quoted = re.search(r"[‘']([^’']+)[’']", head)
        if quoted:
            head = quoted.group(1).strip()
    head = re.sub(r"\(re\)", "", head, flags=re.I)
    head = re.sub(r"^(the\s+)?re-", "", head, flags=re.I).strip(" -")
    head = re.sub(r"\s+\(\d{4}\)$", "", head).strip()
    return head or None


def guests_from(title: str) -> list[str]:
    _head, tail = split_title(title)
    tail = re.sub(r"\s*\|\s*The Rewatchables\s*$", "", tail, flags=re.I)
    tail = re.sub(r"\s+LIVE$", "", tail, flags=re.I).strip(" -")
    tail = re.sub(r",\s+and\s+", ", ", tail, flags=re.I)
    tail = re.sub(r"\s+and\s+", ", ", tail, flags=re.I)
    names = []
    for part in tail.split(","):
        name = part.strip(" .")
        if not name or re.search(r"rewatchables|mailbag", name, re.I):
            continue
        names.append(name)
    return names


def load_token() -> str:
    token = os.environ.get("TMDB_READ_ACCESS_TOKEN", "").strip()
    if token:
        return token
    env_path = ROOT / ".env"
    if env_path.exists():
        for line in env_path.read_text().splitlines():
            if not line.strip() or line.strip().startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            if key.strip() == "TMDB_READ_ACCESS_TOKEN":
                return value.strip().strip('"').strip("'")
    raise SystemExit("TMDB_READ_ACCESS_TOKEN is not set.")


def fetch_feed() -> str:
    request = urllib.request.Request(FEED_URL, headers={"User-Agent": "film-stax"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read().decode("utf-8", "replace")


def air_date(pub: str) -> str:
    aired = parsedate_to_datetime(pub.strip())
    # "-0000" means UTC, but Python leaves that timezone off the datetime.
    if aired.tzinfo is None:
        aired = aired.replace(tzinfo=timezone.utc)
    return aired.astimezone(AIR_TZ).date().isoformat()


def parse_episodes(feed: str) -> list[tuple[str, str, list[str]]]:
    episodes = []
    for item in re.findall(r"<item>(.*?)</item>", feed, re.S):
        title = re.search(r"<title>(.*?)</title>", item, re.S)
        published = re.search(r"<pubDate>(.*?)</pubDate>", item)
        if not title or not published:
            continue
        raw = html.unescape(re.sub(r"\s+", " ", title.group(1))).strip()
        name = movie_name(raw)
        if not name:
            continue
        aired = air_date(published.group(1))
        episodes.append((name, aired, guests_from(raw)))
    return episodes


def add_episode(movie: dict, aired: str, guests: list[str]) -> None:
    for episode in movie["episodes"]:
        if episode["date"] != aired:
            continue
        for guest in guests:
            if guest not in episode["guests"]:
                episode["guests"].append(guest)
        return
    movie["episodes"].append({"date": aired, "guests": guests})


def tmdb_get(token: str, path: str, params: dict[str, str] | None = None) -> dict:
    url = f"https://api.themoviedb.org/3{path}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode())


def search_movie(token: str, title: str) -> dict | None:
    results = tmdb_get(token, "/search/movie", {"query": title, "include_adult": "false"}).get("results", [])
    target = norm(title)
    for result in results:
        if norm(result.get("title") or "") == target or norm(result.get("original_title") or "") == target:
            return result
    if len(target) < 8:
        return None
    for result in results:
        candidate = norm(result.get("title") or "")
        if candidate.startswith(target) or target.startswith(candidate):
            return result
    return None


def movie_record(details: dict) -> dict:
    year = int((details.get("release_date") or "0000")[:4] or 0)
    return {
        "movieId": details["id"],
        "title": details["title"],
        "year": year,
        "posterPath": details.get("poster_path"),
        "episodes": [],
    }


def main() -> None:
    token = load_token()
    existing = json.loads(OUT.read_text()) if OUT.exists() else []
    by_id = {movie["movieId"]: {**movie, "episodes": []} for movie in existing}
    by_name = {}
    for movie in by_id.values():
        by_name[norm(movie["title"])] = movie["movieId"]
        stripped = re.sub(r"^the ", "", norm(movie["title"]))
        by_name.setdefault(stripped, movie["movieId"])

    unmatched = []
    for name, aired, guests in parse_episodes(fetch_feed()):
        key = norm(name)
        movie_id = OVERRIDES.get(key) or by_name.get(key) or by_name.get(re.sub(r"^the ", "", key))
        if movie_id is None:
            found = search_movie(token, name)
            time.sleep(0.05)
            if not found:
                unmatched.append(name)
                continue
            movie_id = found["id"]
            if movie_id not in by_id:
                by_id[movie_id] = movie_record(found)
            by_name[key] = movie_id
            by_name[norm(found.get("title") or name)] = movie_id
        if movie_id not in by_id:
            by_id[movie_id] = movie_record(tmdb_get(token, f"/movie/{movie_id}"))
            time.sleep(0.05)
        add_episode(by_id[movie_id], aired, guests)

    movies = [movie for movie in by_id.values() if movie["episodes"]]
    for movie in movies:
        movie["episodes"] = sorted(movie["episodes"], key=lambda episode: episode["date"], reverse=True)
    movies.sort(key=lambda movie: movie["title"].lower())
    OUT.write_text(json.dumps(movies, indent=2) + "\n")
    print(f"saved {len(movies)} movies")
    if unmatched:
        print(f"unmatched {len(unmatched)}")
        for name in sorted(set(unmatched)):
            print("MISS", name)


if __name__ == "__main__":
    main()
