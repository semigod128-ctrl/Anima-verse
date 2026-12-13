# AnimeVerse — HTML, CSS, Vanilla JS & Python Edition

A complete standalone version of **AnimeVerse** built using pure **HTML5**, **CSS3**, **Vanilla JavaScript**, and a **Python 3** backend (standard library only — zero `pip install` needed) with SQLite persistence and live AniList GraphQL integration.

## Folder Structure

```
python_app/
├── app.py               # Python HTTP server (API routes + static file server)
├── anilist_service.py   # Live AniList GraphQL client with TTL caching
├── database.py          # SQLite persistence + PBKDF2 authentication
├── README.md
└── static/
    ├── index.html       # Semantic HTML5 shell & modals
    ├── styles.css       # Dark/Light theme styling & responsive layouts
    └── app.js           # Pure Vanilla JavaScript SPA
```

## Run Locally

```bash
python3 python_app/app.py
```

Then open `http://localhost:5000` in your browser.
(Use `PORT=8000 python3 python_app/app.py` to choose a different port.)
