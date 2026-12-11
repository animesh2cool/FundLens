# FundLens 📈
**Indian Mutual Fund Monitor** — search, track, and compare Indian mutual funds.

Data source: [MFAPI.in](https://api.mfapi.in) — free, no API key required.

---

## Features
- Search any Indian mutual fund by name
- NAV history chart with 6M / 1Y / 3Y / All range selector
- Monthly progress table with month-end NAV and return %
- Performance metrics: 1M, 3M, 6M, 1Y, 3Y returns + All-Time High
- Persistent watchlist (stored in your browser's localStorage — survives reloads, per-device)
- Side-by-side comparison of up to 3 funds

---

## Stack
| Layer    | Technology |
|----------|-----------|
| Backend  | FastAPI + Uvicorn |
| Frontend | Vanilla HTML / CSS / JS (no framework) |
| Data     | MFAPI.in REST API |

---

## Setup

### 1. Create a virtual environment
```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate
```

### 2. Install dependencies
```bash
pip install -r requirements.txt
```

### 3. Configure environment
```bash
cp .env.example .env
# Edit .env if needed (defaults work out of the box)
```

### 4. Run
```bash
python main.py
```

App is available at **http://localhost:8000**

---

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | Serves the UI |
| GET | `/api/search?query=<name>` | Search funds by name |
| GET | `/api/fund/{scheme_code}` | NAV history + metrics for a fund |
| GET | `/api/compare?scheme_codes=A,B,C` | Compare up to 3 funds |

Interactive API docs: **http://localhost:8000/docs**

---

## Deployment Notes
- The app is **fully stateless**: no files are written at runtime, so it deploys cleanly to read-only/serverless platforms (Vercel, AWS Lambda, etc.).
- The watchlist lives in the browser's localStorage — it is per-user, per-device. If you later want cross-device watchlists, back it with a database (e.g. Upstash Redis, Supabase) and re-add write endpoints.
- For UAT/Prod behind a reverse proxy, set `HOST`/`PORT` via environment variables.
