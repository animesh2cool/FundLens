# FundLens 📈
**Indian Mutual Fund Monitor** — search, track, and compare Indian mutual funds.

Data source: [MFAPI.in](https://api.mfapi.in) — free, no API key required.

---

## Features
- Search any Indian mutual fund by name
- NAV history chart with 6M / 1Y / 3Y / All range selector
- Monthly progress table with month-end NAV and return %
- Performance metrics: 1M, 3M, 6M, 1Y, 3Y returns + All-Time High
- Persistent watchlist (stored locally in `watchlist.json`)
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
| GET | `/api/watchlist` | Get watchlist |
| POST | `/api/watchlist/add/{scheme_code}` | Add fund to watchlist |
| DELETE | `/api/watchlist/remove/{scheme_code}` | Remove fund from watchlist |
| GET | `/api/compare?scheme_codes=A,B,C` | Compare up to 3 funds |

Interactive API docs: **http://localhost:8000/docs**

---

## Deployment Notes
- `watchlist.json` is excluded from git (`.gitignore`). Provision it per environment or replace with a database in production.
- For UAT/Prod, run behind a reverse proxy (Nginx / Caddy) and set `HOST`/`PORT` via environment variables.
- The app is stateless except for `watchlist.json`. Container deployments should mount a persistent volume at the app root.
