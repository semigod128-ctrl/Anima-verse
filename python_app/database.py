"""SQLite persistence and PBKDF2 authentication for the standalone Python AnimeVerse app."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from pathlib import Path
from typing import Any

DB_PATH = Path(__file__).resolve().parent / "animeverse.db"
VALID_STATUSES = {"WATCHING", "COMPLETED", "PLANNING", "ON_HOLD", "DROPPED", "REWATCHING"}


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _hash_password(password: str, salt_hex: str | None = None) -> str:
    salt = bytes.fromhex(salt_hex) if salt_hex else os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000)
    return f"{salt.hex()}:{digest.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, expected_hex = stored.split(":", 1)
    except ValueError:
        return False
    candidate = _hash_password(password, salt_hex).split(":", 1)[1]
    return hmac.compare_digest(candidate, expected_hex)


def init_db() -> None:
    with _connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                bio TEXT NOT NULL DEFAULT '',
                avatar_url TEXT NOT NULL DEFAULT '',
                banner_url TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS watchlist (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                media_id INTEGER NOT NULL,
                media_type TEXT NOT NULL DEFAULT 'ANIME',
                title TEXT NOT NULL,
                cover_image TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'WATCHING',
                progress INTEGER NOT NULL DEFAULT 0,
                total_units INTEGER,
                duration INTEGER NOT NULL DEFAULT 24,
                score REAL,
                notes TEXT NOT NULL DEFAULT '',
                genres_json TEXT NOT NULL DEFAULT '[]',
                studios_json TEXT NOT NULL DEFAULT '[]',
                updated_at INTEGER NOT NULL,
                UNIQUE(user_id, media_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                kind TEXT NOT NULL DEFAULT 'status',
                media_id INTEGER,
                media_title TEXT,
                content TEXT NOT NULL,
                rating REAL,
                has_spoiler INTEGER NOT NULL DEFAULT 0,
                likes INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                post_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            """
        )


def _public_user(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "username": row["username"],
        "email": row["email"],
        "role": row["role"],
        "bio": row["bio"],
        "avatarUrl": row["avatar_url"],
        "bannerUrl": row["banner_url"],
        "createdAt": row["created_at"],
    }


def register_user(username: str, email: str, password: str) -> tuple[dict[str, Any], str]:
    clean_user = username.strip()
    clean_email = email.strip().lower()
    if len(clean_user) < 3 or len(clean_user) > 32:
        raise ValueError("Username must be between 3 and 32 characters.")
    if "@" not in clean_email or "." not in clean_email:
        raise ValueError("Please provide a valid email address.")
    if len(password) < 6:
        raise ValueError("Password must be at least 6 characters.")

    now = int(time.time())
    pw_hash = _hash_password(password)
    with _connect() as conn:
        user_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        role = "admin" if user_count == 0 else "user"
        try:
            cur = conn.execute(
                "INSERT INTO users (username, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)",
                (clean_user, clean_email, pw_hash, role, now),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError("Username or email is already registered.") from exc

        user_id = cur.lastrowid
        token = secrets.token_urlsafe(32)
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
            (token, user_id, now),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _public_user(row), token


def login_user(identifier: str, password: str) -> tuple[dict[str, Any], str]:
    ident = identifier.strip()
    if not ident or not password:
        raise ValueError("Email/username and password are required.")
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)",
            (ident, ident),
        ).fetchone()
        if not row or not _verify_password(password, row["password_hash"]):
            raise ValueError("Invalid credentials.")
        token = secrets.token_urlsafe(32)
        conn.execute(
            "INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)",
            (token, row["id"], int(time.time())),
        )
        return _public_user(row), token


def logout_session(token: str) -> None:
    if not token:
        return
    with _connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token = ?", (token,))


def get_user_by_token(token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    with _connect() as conn:
        row = conn.execute(
            """
            SELECT u.* FROM users u
            JOIN sessions s ON s.user_id = u.id
            WHERE s.token = ?
            """,
            (token,),
        ).fetchone()
        return _public_user(row) if row else None


def update_user_profile(user_id: int, bio: str, avatar_url: str, banner_url: str) -> dict[str, Any]:
    with _connect() as conn:
        conn.execute(
            "UPDATE users SET bio = ?, avatar_url = ?, banner_url = ? WHERE id = ?",
            (bio[:400], avatar_url[:300], banner_url[:300], user_id),
        )
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _public_user(row)


def get_watchlist(user_id: int) -> list[dict[str, Any]]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM watchlist WHERE user_id = ? ORDER BY updated_at DESC",
            (user_id,),
        ).fetchall()
    return [
        {
            "id": r["id"],
            "mediaId": r["media_id"],
            "mediaType": r["media_type"],
            "title": r["title"],
            "coverImage": r["cover_image"],
            "status": r["status"],
            "progress": r["progress"],
            "totalUnits": r["total_units"],
            "duration": r["duration"],
            "score": r["score"],
            "notes": r["notes"],
            "genres": json.loads(r["genres_json"] or "[]"),
            "studios": json.loads(r["studios_json"] or "[]"),
            "updatedAt": r["updated_at"],
        }
        for r in rows
    ]


def upsert_watchlist(user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
    media_id = int(payload.get("mediaId") or 0)
    if media_id <= 0:
        raise ValueError("Invalid mediaId.")
    status = str(payload.get("status") or "WATCHING").upper()
    if status not in VALID_STATUSES:
        raise ValueError("Invalid list status.")
    progress = max(0, int(payload.get("progress") or 0))
    total_units = payload.get("totalUnits")
    total_units_int = int(total_units) if isinstance(total_units, int) and total_units > 0 else None
    score = payload.get("score")
    score_val = float(score) if score not in (None, "") else None
    if score_val is not None:
        score_val = min(10.0, max(0.0, score_val))

    title = str(payload.get("title") or "Untitled")[:200]
    media_type = "MANGA" if str(payload.get("mediaType") or "ANIME").upper() == "MANGA" else "ANIME"
    cover_image = str(payload.get("coverImage") or "")[:500]
    duration = int(payload.get("duration") or 24)
    notes = str(payload.get("notes") or "")[:1000]
    genres_json = json.dumps(payload.get("genres") if isinstance(payload.get("genres"), list) else [])
    studios_json = json.dumps(payload.get("studios") if isinstance(payload.get("studios"), list) else [])
    now = int(time.time())

    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO watchlist (
                user_id, media_id, media_type, title, cover_image, status, progress,
                total_units, duration, score, notes, genres_json, studios_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, media_id) DO UPDATE SET
                status = excluded.status,
                progress = excluded.progress,
                total_units = excluded.total_units,
                score = excluded.score,
                notes = excluded.notes,
                updated_at = excluded.updated_at
            """,
            (
                user_id, media_id, media_type, title, cover_image, status, progress,
                total_units_int, duration, score_val, notes, genres_json, studios_json, now,
            ),
        )
    return {"ok": True, "mediaId": media_id}


def delete_watchlist_item(user_id: int, media_id: int) -> None:
    with _connect() as conn:
        conn.execute("DELETE FROM watchlist WHERE user_id = ? AND media_id = ?", (user_id, media_id))


def compute_stats(user_id: int) -> dict[str, Any]:
    entries = get_watchlist(user_id)
    total_anime = sum(1 for e in entries if e["mediaType"] == "ANIME")
    total_episodes = sum(e["progress"] for e in entries if e["mediaType"] == "ANIME")
    total_minutes = sum(e["progress"] * (e["duration"] or 24) for e in entries if e["mediaType"] == "ANIME")
    scored = [e["score"] for e in entries if isinstance(e["score"], (int, float)) and e["score"] > 0]
    avg_rating = round(sum(scored) / len(scored), 2) if scored else 0.0

    genre_counts: dict[str, int] = {}
    studio_counts: dict[str, int] = {}
    status_counts: dict[str, int] = {k: 0 for k in VALID_STATUSES}

    for entry in entries:
        status_counts[entry["status"]] = status_counts.get(entry["status"], 0) + 1
        for g in entry["genres"]:
            genre_counts[g] = genre_counts.get(g, 0) + 1
        for s in entry["studios"]:
            studio_counts[s] = studio_counts.get(s, 0) + 1

    top_genres = sorted(
        [{"name": k, "count": v} for k, v in genre_counts.items()],
        key=lambda x: x["count"],
        reverse=True,
    )[:8]
    top_studios = sorted(
        [{"name": k, "count": v} for k, v in studio_counts.items()],
        key=lambda x: x["count"],
        reverse=True,
    )[:8]

    return {
        "totalTitles": len(entries),
        "totalAnime": total_anime,
        "totalEpisodes": total_episodes,
        "totalHours": round(total_minutes / 60, 1),
        "averageRating": avg_rating,
        "statusCounts": status_counts,
        "topGenres": top_genres,
        "topStudios": top_studios,
    }


def list_posts(media_id: int | None = None) -> list[dict[str, Any]]:
    with _connect() as conn:
        if media_id is not None:
            rows = conn.execute(
                """
                SELECT p.*, u.username FROM posts p
                JOIN users u ON u.id = p.user_id
                WHERE p.media_id = ?
                ORDER BY p.created_at DESC LIMIT 50
                """,
                (media_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT p.*, u.username FROM posts p
                JOIN users u ON u.id = p.user_id
                ORDER BY p.created_at DESC LIMIT 50
                """
            ).fetchall()

        result = []
        for r in rows:
            comments = conn.execute(
                """
                SELECT c.*, u.username FROM comments c
                JOIN users u ON u.id = c.user_id
                WHERE c.post_id = ?
                ORDER BY c.created_at ASC
                """,
                (r["id"],),
            ).fetchall()
            result.append(
                {
                    "id": r["id"],
                    "userId": r["user_id"],
                    "username": r["username"],
                    "kind": r["kind"],
                    "mediaId": r["media_id"],
                    "mediaTitle": r["media_title"],
                    "content": r["content"],
                    "rating": r["rating"],
                    "hasSpoiler": bool(r["has_spoiler"]),
                    "likes": r["likes"],
                    "createdAt": r["created_at"],
                    "comments": [
                        {
                            "id": c["id"],
                            "username": c["username"],
                            "content": c["content"],
                            "createdAt": c["created_at"],
                        }
                        for c in comments
                    ],
                }
            )
    return result


def create_post(user_id: int, payload: dict[str, Any]) -> dict[str, Any]:
    content = str(payload.get("content") or "").strip()
    if len(content) < 2 or len(content) > 2000:
        raise ValueError("Post content must be between 2 and 2000 characters.")
    kind = str(payload.get("kind") or "status")
    if kind not in {"status", "review", "discussion", "recommendation"}:
        kind = "status"
    media_id = int(payload["mediaId"]) if payload.get("mediaId") else None
    media_title = str(payload.get("mediaTitle") or "")[:200] or None
    rating = float(payload["rating"]) if payload.get("rating") not in (None, "") else None
    has_spoiler = 1 if payload.get("hasSpoiler") else 0
    now = int(time.time())

    with _connect() as conn:
        cur = conn.execute(
            """
            INSERT INTO posts (user_id, kind, media_id, media_title, content, rating, has_spoiler, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, kind, media_id, media_title, content, rating, has_spoiler, now),
        )
        return {"id": cur.lastrowid, "ok": True}


def like_post(post_id: int) -> None:
    with _connect() as conn:
        conn.execute("UPDATE posts SET likes = likes + 1 WHERE id = ?", (post_id,))


def add_comment(post_id: int, user_id: int, content: str) -> dict[str, Any]:
    clean = content.strip()
    if len(clean) < 1 or len(clean) > 800:
        raise ValueError("Comment must be between 1 and 800 characters.")
    with _connect() as conn:
        cur = conn.execute(
            "INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, ?)",
            (post_id, user_id, clean, int(time.time())),
        )
        return {"id": cur.lastrowid, "ok": True}


def get_admin_summary() -> dict[str, Any]:
    with _connect() as conn:
        users = conn.execute("SELECT id, username, email, role, created_at FROM users ORDER BY created_at DESC").fetchall()
        posts_count = conn.execute("SELECT COUNT(*) FROM posts").fetchone()[0]
        list_count = conn.execute("SELECT COUNT(*) FROM watchlist").fetchone()[0]
    return {
        "totalUsers": len(users),
        "totalPosts": posts_count,
        "totalWatchlistEntries": list_count,
        "users": [dict(u) for u in users],
    }
