"""
FundLens – Indian Mutual Fund Monitor
Data source: https://api.mfapi.in (free, no authentication required)

Note: this app is fully stateless. The watchlist is stored client-side
in the browser's localStorage, which makes it deployable on read-only,
serverless platforms (Vercel, Lambda, etc.).
"""

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.requests import Request
import httpx
from datetime import datetime
from typing import List, Dict, Any, Optional
import calendar
import asyncio

app = FastAPI(title="FundLens", version="1.2.0")

# Mount static files and templates
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

# API base URL
MFAPI_BASE = "https://api.mfapi.in"

# Upstream fetch settings
MFAPI_TIMEOUT = 20.0
MFAPI_RETRIES = 3
MFAPI_RETRY_DELAY = 0.5  # seconds, doubled each retry


class UpstreamError(Exception):
    """Raised when the upstream MFAPI service fails or returns unusable data."""


async def fetch_json(client: httpx.AsyncClient, url: str) -> Any:
    """GET a URL with retries; return parsed JSON or raise UpstreamError."""
    last_error: Optional[Exception] = None
    delay = MFAPI_RETRY_DELAY
    for attempt in range(MFAPI_RETRIES):
        try:
            response = await client.get(url)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as e:
            # ValueError covers JSON decode failures (non-JSON error pages etc.)
            last_error = e
            if attempt < MFAPI_RETRIES - 1:
                await asyncio.sleep(delay)
                delay *= 2
    raise UpstreamError(f"Mutual fund data service unavailable ({last_error})")


def sanitize_history(nav_history: Any) -> List[Dict]:
    """
    Parse raw MFAPI NAV rows into a clean, date-sorted list (newest first).

    Skips malformed rows (bad dates, non-numeric NAVs) and de-duplicates
    by date so downstream calculations can never crash on bad data.
    Returns rows shaped as: {"date": "DD-MM-YYYY", "dt": datetime, "nav": float}
    """
    clean: Dict[str, Dict] = {}
    if not isinstance(nav_history, list):
        return []
    for entry in nav_history:
        if not isinstance(entry, dict):
            continue
        date_str = str(entry.get("date", "")).strip()
        nav_raw = entry.get("nav")
        try:
            dt = datetime.strptime(date_str, "%d-%m-%Y")
            nav = float(nav_raw)
        except (ValueError, TypeError):
            continue  # malformed row — drop it
        row = {"date": date_str, "dt": dt, "nav": nav}
        # Keep the first occurrence per date (payload is newest-first)
        if date_str not in clean:
            clean[date_str] = row
    return sorted(clean.values(), key=lambda r: r["dt"], reverse=True)


def downsample_for_client(history: List[Dict], max_points: int = 1200) -> List[Dict[str, str]]:
    """
    Reduce a sanitized history to at most `max_points` rows for the chart,
    keeping every recent point and evenly sampling older data.
    """
    if len(history) <= max_points:
        return [{"date": r["date"], "nav": r["nav"]} for r in history]

    recent_count = min(400, max_points)
    recent = history[:recent_count]
    older = history[recent_count:]
    step = max(1, -(-len(older) // (max_points - recent_count)))  # ceil division
    sampled = older[::step]
    rows = sampled + recent
    return [{"date": r["date"], "nav": r["nav"]} for r in rows]


@app.get("/")
async def index(request: Request):
    """Serve the main HTML page"""
    return templates.TemplateResponse("index.html", {"request": request})


@app.get("/api/search")
async def search_funds(query: str):
    """Search for mutual funds by name"""
    if not query or len(query) < 3:
        raise HTTPException(status_code=400, detail="Query must be at least 3 characters")

    async with httpx.AsyncClient(timeout=MFAPI_TIMEOUT) as client:
        try:
            all_funds = await fetch_json(client, f"{MFAPI_BASE}/mf")
        except UpstreamError as e:
            raise HTTPException(status_code=502, detail=str(e))

    if not isinstance(all_funds, list):
        raise HTTPException(status_code=502, detail="Mutual fund data service returned unexpected data")

    query_lower = query.lower()
    matches = [
        fund for fund in all_funds
        if isinstance(fund, dict) and query_lower in str(fund.get("schemeName", "")).lower()
    ]
    return {"results": matches[:50], "total": len(matches)}


@app.get("/api/fund/{scheme_code}")
async def get_fund_details(scheme_code: int):
    """Get NAV history, monthly progress and performance metrics for one fund"""
    async with httpx.AsyncClient(timeout=MFAPI_TIMEOUT) as client:
        try:
            fund_data = await fetch_json(client, f"{MFAPI_BASE}/mf/{scheme_code}")
        except UpstreamError as e:
            raise HTTPException(status_code=502, detail=str(e))

    if not isinstance(fund_data, dict) or not fund_data.get("meta"):
        raise HTTPException(status_code=404, detail=f"Fund with scheme code {scheme_code} not found")

    history = sanitize_history(fund_data.get("data"))
    if not history:
        raise HTTPException(status_code=404, detail=f"Fund with scheme code {scheme_code} has no usable NAV data")

    return {
        "meta": fund_data.get("meta", {}),
        "nav_history": downsample_for_client(history),
        "monthly_progress": calculate_monthly_progress(history),
        "metrics": calculate_performance_metrics(history),
    }


def calculate_monthly_progress(history: List[Dict]) -> List[Dict]:
    """Month-end NAV and month-over-month return %, newest month first."""
    monthly: Dict[str, Dict] = {}
    for row in history:  # newest first, so first row per month is month-end
        month_key = row["dt"].strftime("%Y-%m")
        if month_key not in monthly:
            monthly[month_key] = {
                "month": row["dt"].strftime("%B %Y"),
                "date": row["date"],
                "nav": row["nav"],
            }

    sorted_months = sorted(monthly.items(), reverse=True)
    result = []
    for i, (_key, data) in enumerate(sorted_months):
        if i < len(sorted_months) - 1:
            prev_nav = sorted_months[i + 1][1]["nav"]
            data["return_pct"] = round((data["nav"] - prev_nav) / prev_nav * 100, 2) if prev_nav else None
        else:
            data["return_pct"] = None
        result.append(data)
    return result


def calculate_performance_metrics(history: List[Dict]) -> Dict[str, Any]:
    """1M/3M/6M/1Y/3Y returns, all-time high, distance from ATH."""
    if not history:
        return {}

    current_nav = history[0]["nav"]
    current_date = history[0]["dt"]

    def find_nav_months_ago(months_ago: int) -> Optional[float]:
        year = current_date.year
        month = current_date.month - months_ago
        while month <= 0:
            month += 12
            year -= 1
        max_day = calendar.monthrange(year, month)[1]
        target_date = datetime(year, month, min(current_date.day, max_day))
        for row in history:  # newest first
            if row["dt"] <= target_date:
                return row["nav"]
        return None

    def ret(past_nav: Optional[float]) -> Optional[float]:
        if past_nav and past_nav > 0:
            return round((current_nav - past_nav) / past_nav * 100, 2)
        return None

    all_time_high = max(row["nav"] for row in history)
    return {
        "current_nav": current_nav,
        "current_date": history[0]["date"],
        "return_1m": ret(find_nav_months_ago(1)),
        "return_3m": ret(find_nav_months_ago(3)),
        "return_6m": ret(find_nav_months_ago(6)),
        "return_1y": ret(find_nav_months_ago(12)),
        "return_3y": ret(find_nav_months_ago(36)),
        "all_time_high": all_time_high,
        "from_ath": round((current_nav - all_time_high) / all_time_high * 100, 2) if all_time_high > 0 else None,
    }


@app.get("/api/compare")
async def compare_funds(scheme_codes: str):
    """Compare up to 3 funds by scheme code."""
    codes = [c.strip() for c in scheme_codes.split(",") if c.strip()]

    if not codes:
        raise HTTPException(status_code=400, detail="Provide at least one scheme code")
    if len(codes) > 3:
        raise HTTPException(status_code=400, detail="Maximum 3 funds can be compared")

    comparison_data = []
    failed = []
    async with httpx.AsyncClient(timeout=MFAPI_TIMEOUT) as client:
        for code in codes:
            try:
                fund_data = await fetch_json(client, f"{MFAPI_BASE}/mf/{code}")
            except UpstreamError:
                failed.append(code)
                continue
            if not isinstance(fund_data, dict) or not fund_data.get("meta"):
                failed.append(code)
                continue
            history = sanitize_history(fund_data.get("data"))
            if not history:
                failed.append(code)
                continue
            comparison_data.append({
                "scheme_code": code,
                "meta": fund_data.get("meta", {}),
                "metrics": calculate_performance_metrics(history),
            })

    if not comparison_data and failed:
        raise HTTPException(status_code=502, detail=f"Could not fetch data for scheme codes: {', '.join(failed)}")

    return {"comparison": comparison_data, "failed": failed}


if __name__ == "__main__":
    import uvicorn
    import os
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host=host, port=port)
