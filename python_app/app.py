"""Standalone Python HTTP server for AnimeVerse (HTML + CSS + Vanilla JS + Python)."""

from __future__ import annotations

import http.cookies
import json
import mimetypes
import os
import re
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import anilist_service
import database

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
SESSION_COOKIE = "animeverse_py_session"


class AnimeVerseHandler(BaseHTTPRequestHandler):
    server_version = "AnimeVersePython/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        print(f"[AnimeVerse] {self.address_string()} - {format % args}")

    def _send_json(self, status: int, payload: Any, extra_headers: dict[str, str] | None = None) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length") or "0")
        if length <= 0 or length > 1_048_576:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _get_session_token(self) -> str | None:
        raw_cookie = self.headers.get("Cookie")
        if not raw_cookie:
            return None
        jar = http.cookies.SimpleCookie()
        jar.load(raw_cookie)
        morsel = jar.get(SESSION_COOKIE)
        return morsel.value if morsel else None

    def _current_user(self) -> dict[str, Any] | None:
        return database.get_user_by_token(self._get_session_token())

    def _serve_static(self, req_path: str) -> None:
        clean = req_path.lstrip("/") or "index.html"
        target = (STATIC_DIR / clean).resolve()
        static_root = STATIC_DIR.resolve()
        if not str(target).startswith(str(static_root)) or not target.is_file():
            target = static_root / "index.html"

        content = target.read_bytes()
        mime_type, _ = mimetypes.guess_type(str(target))
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime_type or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        try:
            if path == "/api/health":
                self._send_json(200, {"status": "ok", "runtime": "python"})
                return

            if path == "/api/anilist/meta":
                self._send_json(200, anilist_service.get_meta())
                return

            if path == "/api/anilist/home":
                self._send_json(200, anilist_service.fetch_home_catalog())
                return

            if path == "/api/anilist/daily-feed":
                self._send_json(200, anilist_service.fetch_daily_feed())
                return

            if path == "/api/anilist/suggest":
                q = (qs.get("q") or [""])[0]
                self._send_json(200, {"items": anilist_service.fetch_suggestions(q)})
                return

            if path == "/api/anilist/search":
                filters = {k: v[0] for k, v in qs.items() if v}
                self._send_json(200, anilist_service.search_media(filters))
                return

            media_match = re.fullmatch(r"/api/anilist/media/(\d+)", path)
            if media_match:
                media_id = int(media_match.group(1))
                self._send_json(200, anilist_service.fetch_media_detail(media_id))
                return

            if path == "/api/auth/me":
                user = self._current_user()
                self._send_json(200, {"user": user})
                return

            if path == "/api/watchlist":
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                self._send_json(200, {"items": database.get_watchlist(user["id"])})
                return

            if path == "/api/stats":
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                self._send_json(200, database.compute_stats(user["id"]))
                return

            if path == "/api/posts":
                media_id_param = (qs.get("mediaId") or [None])[0]
                media_id = int(media_id_param) if media_id_param and media_id_param.isdigit() else None
                self._send_json(200, {"items": database.list_posts(media_id)})
                return

            if path == "/api/admin/summary":
                user = self._current_user()
                if not user or user["role"] != "admin":
                    self._send_json(403, {"error": "Admin access required"})
                    return
                self._send_json(200, database.get_admin_summary())
                return

            if path.startswith("/api/"):
                self._send_json(404, {"error": "API endpoint not found"})
                return

            self._serve_static(path)
        except LookupError as err:
            self._send_json(404, {"error": str(err)})
        except ValueError as err:
            self._send_json(400, {"error": str(err)})
        except Exception as err:
            self._send_json(500, {"error": str(err)})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json()

            if path == "/api/auth/register":
                user, token = database.register_user(
                    str(body.get("username") or ""),
                    str(body.get("email") or ""),
                    str(body.get("password") or ""),
                )
                self._send_json(
                    201,
                    {"user": user},
                    {"Set-Cookie": f"{SESSION_COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/"},
                )
                return

            if path == "/api/auth/login":
                user, token = database.login_user(
                    str(body.get("identifier") or ""),
                    str(body.get("password") or ""),
                )
                self._send_json(
                    200,
                    {"user": user},
                    {"Set-Cookie": f"{SESSION_COOKIE}={token}; HttpOnly; SameSite=Lax; Path=/"},
                )
                return

            if path == "/api/auth/logout":
                database.logout_session(self._get_session_token() or "")
                self._send_json(
                    200,
                    {"ok": True},
                    {"Set-Cookie": f"{SESSION_COOKIE}=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/"},
                )
                return

            if path == "/api/profile":
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                updated = database.update_user_profile(
                    user["id"],
                    str(body.get("bio") or ""),
                    str(body.get("avatarUrl") or ""),
                    str(body.get("bannerUrl") or ""),
                )
                self._send_json(200, {"user": updated})
                return

            if path == "/api/watchlist":
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                self._send_json(200, database.upsert_watchlist(user["id"], body))
                return

            if path == "/api/posts":
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                self._send_json(201, database.create_post(user["id"], body))
                return

            like_match = re.fullmatch(r"/api/posts/(\d+)/like", path)
            if like_match:
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                database.like_post(int(like_match.group(1)))
                self._send_json(200, {"ok": True})
                return

            comment_match = re.fullmatch(r"/api/posts/(\d+)/comments", path)
            if comment_match:
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                result = database.add_comment(
                    int(comment_match.group(1)),
                    user["id"],
                    str(body.get("content") or ""),
                )
                self._send_json(201, result)
                return

            self._send_json(404, {"error": "API endpoint not found"})
        except ValueError as err:
            self._send_json(400, {"error": str(err)})
        except Exception as err:
            self._send_json(500, {"error": str(err)})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            wl_match = re.fullmatch(r"/api/watchlist/(\d+)", path)
            if wl_match:
                user = self._current_user()
                if not user:
                    self._send_json(401, {"error": "Authentication required"})
                    return
                database.delete_watchlist_item(user["id"], int(wl_match.group(1)))
                self._send_json(200, {"ok": True})
                return

            self._send_json(404, {"error": "API endpoint not found"})
        except Exception as err:
            self._send_json(500, {"error": str(err)})


def run_server() -> None:
    database.init_db()
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    server = ThreadingHTTPServer((host, port), AnimeVerseHandler)
    print(f"AnimeVerse (Python + HTML/CSS/JS) running at http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()
