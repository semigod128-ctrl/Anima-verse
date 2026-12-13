"""Live AniList GraphQL client with thread-safe in-memory TTL caching."""

from __future__ import annotations

import html
import json
import re
import threading
import time
import urllib.error
import urllib.request
from typing import Any

ANILIST_ENDPOINT = "https://graphql.anilist.co"

ANILIST_GENRES = [
    "Action",
    "Adventure",
    "Comedy",
    "Drama",
    "Ecchi",
    "Fantasy",
    "Horror",
    "Mahou Shoujo",
    "Mecha",
    "Music",
    "Mystery",
    "Psychological",
    "Romance",
    "Sci-Fi",
    "Slice of Life",
    "Sports",
    "Supernatural",
    "Thriller",
]

POPULAR_STUDIOS = [
    "MAPPA",
    "ufotable",
    "Kyoto Animation",
    "MADHOUSE",
    "Wit Studio",
    "Bones",
    "A-1 Pictures",
    "CloverWorks",
    "Production I.G",
    "Studio Ghibli",
    "Sunrise",
    "Toei Animation",
    "Shaft",
    "TRIGGER",
    "Science SARU",
    "Studio Pierrot",
    "White Fox",
    "CoMix Wave Films",
]

ALLOWED_SORTS = {
    "TRENDING_DESC",
    "POPULARITY_DESC",
    "SCORE_DESC",
    "START_DATE_DESC",
    "UPDATED_AT_DESC",
    "FAVOURITES_DESC",
    "TITLE_ROMAJI",
}

ALLOWED_FORMATS = {
    "TV",
    "TV_SHORT",
    "MOVIE",
    "SPECIAL",
    "OVA",
    "ONA",
    "MANGA",
    "NOVEL",
    "ONE_SHOT",
}

ALLOWED_STATUSES = {
    "FINISHED",
    "RELEASING",
    "NOT_YET_RELEASED",
    "CANCELLED",
    "HIATUS",
}

_cache_lock = threading.Lock()
_cache: dict[str, tuple[float, Any]] = {}

MEDIA_CARD_FRAGMENT = """
fragment MediaCardFields on Media {
  id
  type
  title {
    romaji
    english
    native
    userPreferred
  }
  coverImage {
    extraLarge
    large
    color
  }
  bannerImage
  averageScore
  popularity
  favourites
  season
  seasonYear
  startDate {
    year
  }
  episodes
  chapters
  volumes
  duration
  format
  status
  genres
  description(asHtml: false)
  studios(isMain: true) {
    nodes {
      name
    }
  }
  nextAiringEpisode {
    episode
    airingAt
    timeUntilAiring
  }
}
"""


def strip_html_to_paragraphs(raw: str | None) -> list[str]:
    if not raw:
        return []
    text = re.sub(r"<br\s*/?>", "\n", raw, flags=re.IGNORECASE)
    text = re.sub(r"</p>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
    return paragraphs


def format_fuzzy_date(d: dict[str, Any] | None) -> str | None:
    if not d or not d.get("year"):
        return None
    months = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]
    year = int(d["year"])
    month = d.get("month")
    day = d.get("day")
    if month and day and 1 <= int(month) <= 12:
        return f"{months[int(month) - 1]} {int(day)}, {year}"
    if month and 1 <= int(month) <= 12:
        return f"{months[int(month) - 1]} {year}"
    return str(year)


def normalize_media_summary(raw: dict[str, Any]) -> dict[str, Any]:
    title_obj = raw.get("title") or {}
    preferred = (
        title_obj.get("english")
        or title_obj.get("romaji")
        or title_obj.get("userPreferred")
        or title_obj.get("native")
        or "Untitled"
    )
    paragraphs = strip_html_to_paragraphs(raw.get("description"))
    studio_nodes = (raw.get("studios") or {}).get("nodes") or []
    cover = raw.get("coverImage") or {}
    start_date = raw.get("startDate") or {}
    next_ep = raw.get("nextAiringEpisode")

    return {
        "id": int(raw["id"]),
        "type": "MANGA" if raw.get("type") == "MANGA" else "ANIME",
        "title": preferred,
        "englishTitle": title_obj.get("english"),
        "romajiTitle": title_obj.get("romaji"),
        "nativeTitle": title_obj.get("native"),
        "coverImage": cover.get("extraLarge") or cover.get("large") or "",
        "coverColor": cover.get("color"),
        "bannerImage": raw.get("bannerImage"),
        "averageScore": raw.get("averageScore") if isinstance(raw.get("averageScore"), int) else None,
        "popularity": raw.get("popularity") if isinstance(raw.get("popularity"), int) else 0,
        "favourites": raw.get("favourites") if isinstance(raw.get("favourites"), int) else 0,
        "releaseYear": raw.get("seasonYear") or start_date.get("year"),
        "season": raw.get("season"),
        "episodes": raw.get("episodes") if isinstance(raw.get("episodes"), int) else None,
        "chapters": raw.get("chapters") if isinstance(raw.get("chapters"), int) else None,
        "volumes": raw.get("volumes") if isinstance(raw.get("volumes"), int) else None,
        "duration": raw.get("duration") if isinstance(raw.get("duration"), int) else None,
        "format": raw.get("format"),
        "status": raw.get("status"),
        "genres": raw.get("genres") if isinstance(raw.get("genres"), list) else [],
        "studios": [s["name"] for s in studio_nodes if isinstance(s, dict) and s.get("name")],
        "description": " ".join(paragraphs)[:320],
        "nextAiringEpisode": (
            {
                "episode": next_ep.get("episode"),
                "airingAt": next_ep.get("airingAt"),
                "timeUntilAiring": next_ep.get("timeUntilAiring"),
            }
            if isinstance(next_ep, dict)
            else None
        ),
    }


def _get_cached(key: str) -> Any | None:
    with _cache_lock:
        entry = _cache.get(key)
        if not entry:
            return None
        expires_at, val = entry
        if time.time() > expires_at:
            _cache.pop(key, None)
            return None
        return val


def _set_cached(key: str, val: Any, ttl_seconds: float) -> None:
    with _cache_lock:
        if len(_cache) > 400:
            oldest = next(iter(_cache))
            _cache.pop(oldest, None)
        _cache[key] = (time.time() + ttl_seconds, val)


def query_anilist(query: str, variables: dict[str, Any], cache_key: str, ttl_seconds: float) -> dict[str, Any]:
    cached = _get_cached(cache_key)
    if cached is not None:
        return cached

    payload = json.dumps({"query": query, "variables": variables}).encode("utf-8")
    last_error: Exception | None = None

    for attempt in range(2):
        req = urllib.request.Request(
            ANILIST_ENDPOINT,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "AnimeVerse-Python/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                raw_json = json.loads(resp.read().decode("utf-8"))
                if raw_json.get("errors") and not raw_json.get("data"):
                    raise RuntimeError(raw_json["errors"][0].get("message", "AniList query failed"))
                data = raw_json.get("data")
                if not isinstance(data, dict):
                    raise RuntimeError("AniList returned an empty payload")
                _set_cached(cache_key, data, ttl_seconds)
                return data
        except urllib.error.HTTPError as err:
            last_error = RuntimeError(f"AniList API returned HTTP {err.code}")
            if err.code == 429 and attempt == 0:
                time.sleep(1.0)
                continue
            break
        except Exception as err:
            last_error = err
            if attempt == 0:
                time.sleep(0.5)
                continue
            break

    raise last_error or RuntimeError("Unable to reach AniList API")


def fetch_home_catalog() -> dict[str, Any]:
    query = f"""
    {MEDIA_CARD_FRAGMENT}
    query HomeCatalog {{
      trendingAnime: Page(page: 1, perPage: 12) {{
        media(type: ANIME, sort: TRENDING_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      popularAnime: Page(page: 1, perPage: 12) {{
        media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      airingAnime: Page(page: 1, perPage: 12) {{
        media(type: ANIME, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      upcomingAnime: Page(page: 1, perPage: 12) {{
        media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      topRatedAnime: Page(page: 1, perPage: 12) {{
        media(type: ANIME, sort: SCORE_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      popularManga: Page(page: 1, perPage: 12) {{
        media(type: MANGA, sort: POPULARITY_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      recentManga: Page(page: 1, perPage: 12) {{
        media(type: MANGA, status: RELEASING, sort: TRENDING_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      recommendedAnime: Page(page: 1, perPage: 12) {{
        media(type: ANIME, sort: FAVOURITES_DESC, averageScore_greater: 78, isAdult: false) {{ ...MediaCardFields }}
      }}
    }}
    """
    data = query_anilist(query, {}, "home:catalog:v1", 300)
    sections = [
        "trendingAnime",
        "popularAnime",
        "airingAnime",
        "upcomingAnime",
        "topRatedAnime",
        "popularManga",
        "recentManga",
        "recommendedAnime",
    ]
    result: dict[str, Any] = {
        key: [normalize_media_summary(m) for m in ((data.get(key) or {}).get("media") or [])]
        for key in sections
    }
    result["fetchedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    return result


def fetch_suggestions(search: str) -> list[dict[str, Any]]:
    clean = search.strip()
    if not clean:
        return []
    query = f"""
    {MEDIA_CARD_FRAGMENT}
    query InstantSuggest($search: String) {{
      Page(page: 1, perPage: 8) {{
        media(search: $search, sort: [SEARCH_MATCH, POPULARITY_DESC], isAdult: false) {{
          ...MediaCardFields
        }}
      }}
    }}
    """
    data = query_anilist(query, {"search": clean}, f"suggest:{clean.lower()}", 120)
    media = (data.get("Page") or {}).get("media") or []
    return [normalize_media_summary(m) for m in media]


def search_media(filters: dict[str, Any]) -> dict[str, Any]:
    page = max(1, int(filters.get("page") or 1))
    per_page = min(24, max(1, int(filters.get("perPage") or 20)))
    sort_raw = str(filters.get("sort") or "TRENDING_DESC")
    sort = sort_raw if sort_raw in ALLOWED_SORTS else "TRENDING_DESC"
    search_q = str(filters.get("search") or "").strip()

    variables: dict[str, Any] = {
        "page": page,
        "perPage": per_page,
        "sort": ["SEARCH_MATCH", sort] if search_q else [sort],
    }
    if search_q:
        variables["search"] = search_q
    media_type = str(filters.get("type") or "").upper()
    if media_type in {"ANIME", "MANGA"}:
        variables["type"] = media_type
    genre = str(filters.get("genre") or "").strip()
    if genre:
        variables["genre"] = genre
    year = filters.get("year")
    if year is not None and str(year).isdigit():
        year_int = int(year)
        if 1950 <= year_int <= 2030:
            variables["startDateGreater"] = year_int * 10000
            variables["startDateLesser"] = (year_int + 1) * 10000
    min_score = filters.get("minScore")
    if min_score is not None and str(min_score).isdigit():
        score_int = int(min_score)
        if 1 <= score_int <= 100:
            variables["averageScoreGreater"] = score_int - 1
    fmt = str(filters.get("format") or "").upper()
    if fmt in ALLOWED_FORMATS:
        variables["format"] = fmt
    status = str(filters.get("status") or "").upper()
    if status in ALLOWED_STATUSES:
        variables["status"] = status

    query = f"""
    {MEDIA_CARD_FRAGMENT}
    query SearchCatalog(
      $page: Int, $perPage: Int, $search: String, $type: MediaType,
      $genre: String, $format: MediaFormat, $status: MediaStatus,
      $startDateGreater: FuzzyDateInt, $startDateLesser: FuzzyDateInt,
      $averageScoreGreater: Int, $sort: [MediaSort]
    ) {{
      Page(page: $page, perPage: $perPage) {{
        pageInfo {{ total currentPage lastPage hasNextPage perPage }}
        media(
          search: $search, type: $type, genre: $genre, format: $format,
          status: $status, startDate_greater: $startDateGreater,
          startDate_lesser: $startDateLesser, averageScore_greater: $averageScoreGreater,
          sort: $sort, isAdult: false
        ) {{
          ...MediaCardFields
        }}
      }}
    }}
    """
    cache_key = "search:" + json.dumps(variables, sort_keys=True)
    data = query_anilist(query, variables, cache_key, 240)
    page_obj = data.get("Page") or {}
    items = [normalize_media_summary(m) for m in (page_obj.get("media") or [])]

    studio_filter = str(filters.get("studio") or "").strip().lower()
    if studio_filter:
        items = [m for m in items if any(studio_filter in s.lower() for s in m.get("studios", []))]

    return {
        "items": items,
        "pageInfo": page_obj.get("pageInfo")
        or {"total": len(items), "currentPage": page, "lastPage": 1, "hasNextPage": False, "perPage": per_page},
    }


def fetch_media_detail(media_id: int) -> dict[str, Any]:
    query = f"""
    {MEDIA_CARD_FRAGMENT}
    query MediaDetail($id: Int) {{
      Media(id: $id, isAdult: false) {{
        ...MediaCardFields
        synonyms
        meanScore
        source
        countryOfOrigin
        startDate {{ year month day }}
        endDate {{ year month day }}
        tags {{ id name rank isMediaSpoiler }}
        allStudios: studios {{
          edges {{ isMain node {{ id name }} }}
        }}
        characters(sort: [ROLE, RELEVANCE, ID], perPage: 16) {{
          edges {{
            role
            node {{ id name {{ full native }} image {{ large }} }}
            voiceActors(sort: [RELEVANCE, ID]) {{
              id name {{ full }} languageV2 image {{ large }}
            }}
          }}
        }}
        relations {{
          edges {{
            relationType(version: 2)
            node {{
              id type title {{ english romaji userPreferred }}
              coverImage {{ large }} format status averageScore seasonYear startDate {{ year }}
            }}
          }}
        }}
        recommendations(sort: RATING_DESC, perPage: 8) {{
          nodes {{ mediaRecommendation {{ ...MediaCardFields }} }}
        }}
        stats {{
          scoreDistribution {{ score amount }}
          statusDistribution {{ status amount }}
        }}
      }}
    }}
    """
    data = query_anilist(query, {"id": media_id}, f"detail:{media_id}", 600)
    raw = data.get("Media")
    if not raw:
        raise LookupError("Title not found on AniList")

    base = normalize_media_summary(raw)
    studio_details = [
        {
            "id": int((edge.get("node") or {}).get("id") or 0),
            "name": str((edge.get("node") or {}).get("name") or ""),
            "isMain": bool(edge.get("isMain")),
        }
        for edge in ((raw.get("allStudios") or {}).get("edges") or [])
    ]

    characters = []
    for edge in ((raw.get("characters") or {}).get("edges") or []):
        node = edge.get("node") or {}
        vas = [
            {
                "id": int(va.get("id") or 0),
                "name": str((va.get("name") or {}).get("full") or "Unknown"),
                "language": str(va.get("languageV2") or "Japanese"),
                "image": (va.get("image") or {}).get("large"),
            }
            for va in (edge.get("voiceActors") or [])
            if va.get("languageV2") in {"Japanese", "English"}
        ][:2]
        characters.append(
            {
                "id": int(node.get("id") or 0),
                "role": str(edge.get("role") or "SUPPORTING"),
                "name": str((node.get("name") or {}).get("full") or "Unknown"),
                "nativeName": (node.get("name") or {}).get("native"),
                "image": (node.get("image") or {}).get("large"),
                "voiceActors": vas,
            }
        )

    relations = []
    for edge in ((raw.get("relations") or {}).get("edges") or []):
        node = edge.get("node") or {}
        if not node.get("id"):
            continue
        t = node.get("title") or {}
        relations.append(
            {
                "relationType": str(edge.get("relationType") or "OTHER"),
                "id": int(node["id"]),
                "type": "MANGA" if node.get("type") == "MANGA" else "ANIME",
                "title": t.get("english") or t.get("romaji") or t.get("userPreferred") or "Untitled",
                "coverImage": (node.get("coverImage") or {}).get("large") or "",
                "format": node.get("format"),
                "status": node.get("status"),
                "averageScore": node.get("averageScore"),
                "releaseYear": node.get("seasonYear") or (node.get("startDate") or {}).get("year"),
            }
        )

    recommendations = [
        normalize_media_summary(node["mediaRecommendation"])
        for node in ((raw.get("recommendations") or {}).get("nodes") or [])
        if isinstance(node, dict) and node.get("mediaRecommendation")
    ]

    base.update(
        {
            "studios": [s["name"] for s in studio_details if s["isMain"]],
            "synonyms": [s for s in (raw.get("synonyms") or []) if s],
            "meanScore": raw.get("meanScore"),
            "source": raw.get("source"),
            "countryOfOrigin": raw.get("countryOfOrigin"),
            "startDate": format_fuzzy_date(raw.get("startDate")),
            "endDate": format_fuzzy_date(raw.get("endDate")),
            "synopsisParagraphs": strip_html_to_paragraphs(raw.get("description")),
            "tags": [
                {
                    "id": int(t.get("id") or 0),
                    "name": str(t.get("name") or ""),
                    "rank": int(t.get("rank") or 0),
                    "isMediaSpoiler": bool(t.get("isMediaSpoiler")),
                }
                for t in (raw.get("tags") or [])[:14]
            ],
            "studioDetails": studio_details,
            "characters": characters,
            "relations": relations,
            "recommendations": recommendations,
            "scoreDistribution": (raw.get("stats") or {}).get("scoreDistribution") or [],
            "statusDistribution": (raw.get("stats") or {}).get("statusDistribution") or [],
        }
    )
    return base


def fetch_daily_feed() -> dict[str, Any]:
    now_sec = int(time.time())
    day_sec = 86400
    start_today = now_sec - (now_sec % day_sec)
    window_start = start_today - day_sec
    window_end = start_today + 6 * day_sec - 1

    query = f"""
    {MEDIA_CARD_FRAGMENT}
    query DailyUpdatedFeed($start: Int, $end: Int) {{
      page1: Page(page: 1, perPage: 50) {{
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {{
          id episode airingAt timeUntilAiring
          media {{ isAdult ...MediaCardFields }}
        }}
      }}
      recentAnimeUpdates: Page(page: 1, perPage: 12) {{
        media(type: ANIME, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
      recentMangaUpdates: Page(page: 1, perPage: 12) {{
        media(type: MANGA, status: RELEASING, sort: UPDATED_AT_DESC, isAdult: false) {{ ...MediaCardFields }}
      }}
    }}
    """
    data = query_anilist(
        query,
        {"start": window_start, "end": window_end},
        f"daily:feed:{start_today}",
        300,
    )
    schedule = []
    for row in ((data.get("page1") or {}).get("airingSchedules") or []):
        media = row.get("media")
        if not row.get("id") or not media or media.get("isAdult"):
            continue
        airing_at = int(row.get("airingAt") or 0)
        schedule.append(
            {
                "scheduleId": int(row["id"]),
                "episode": int(row.get("episode") or 1),
                "airingAt": airing_at,
                "timeUntilAiring": airing_at - now_sec,
                "media": normalize_media_summary(media),
            }
        )
    return {
        "schedule": schedule,
        "recentAnimeUpdates": [
            normalize_media_summary(m) for m in ((data.get("recentAnimeUpdates") or {}).get("media") or [])
        ],
        "recentMangaUpdates": [
            normalize_media_summary(m) for m in ((data.get("recentMangaUpdates") or {}).get("media") or [])
        ],
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def get_meta() -> dict[str, Any]:
    return {
        "genres": ANILIST_GENRES,
        "studios": POPULAR_STUDIOS,
        "animeFormats": ["TV", "MOVIE", "OVA", "ONA", "SPECIAL", "TV_SHORT"],
        "mangaFormats": ["MANGA", "NOVEL", "ONE_SHOT"],
        "statuses": ["RELEASING", "FINISHED", "NOT_YET_RELEASED", "HIATUS", "CANCELLED"],
        "sorts": [
            {"value": "TRENDING_DESC", "label": "Trending Now"},
            {"value": "POPULARITY_DESC", "label": "Most Popular"},
            {"value": "SCORE_DESC", "label": "Highest Rated"},
            {"value": "FAVOURITES_DESC", "label": "Most Favourited"},
            {"value": "START_DATE_DESC", "label": "Newest Releases"},
            {"value": "UPDATED_AT_DESC", "label": "Recently Updated"},
        ],
    }
