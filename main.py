"""
FundLens – Indian Mutual Fund Monitor
Data source: https://api.mfapi.in (free, no authentication required)
"""

from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.requests import Request
from fastapi.responses import JSONResponse
import httpx
from datetime import datetime
from typing import List, Dict, Any
import json
import calendar
from pathlib import Path

app = FastAPI(title="FundLens", version="1.0.0")

# Mount static files and templates
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

# File to store watchlist
WATCHLIST_FILE = Path("watchlist.json")

# API base URL
MFAPI_BASE = "https://api.mfapi.in"


def load_watchlist() -> List[str]:
    """Load watchlist from JSON file"""
    if WATCHLIST_FILE.exists():
        with open(WATCHLIST_FILE, "r") as f:
            return json.load(f)
    return []


def save_watchlist(watchlist: List[str]):
    """Save watchlist to JSON file"""
    with open(WATCHLIST_FILE, "w") as f:
        json.dump(watchlist, f, indent=2)


@app.get("/")
async def index(request: Request):
    """Serve the main HTML page"""
    return templates.TemplateResponse("index.html", {"request": request})


@app.get("/api/search")
async def search_funds(query: str):
    """
    Search for mutual funds by name
    Returns matching funds from MFAPI.in
    """
    if not query or len(query) < 3:
        raise HTTPException(status_code=400, detail="Query must be at least 3 characters")
    
    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            # Get all funds list
            response = await client.get(f"{MFAPI_BASE}/mf")
            response.raise_for_status()
            all_funds = response.json()
            
            # Filter by query (case insensitive)
            query_lower = query.lower()
            matches = [
                fund for fund in all_funds 
                if query_lower in fund.get("schemeName", "").lower()
            ]
            
            # Limit to 50 results
            return {"results": matches[:50], "total": len(matches)}
        
        except httpx.HTTPError as e:
            raise HTTPException(status_code=500, detail=f"Error fetching data: {str(e)}")


@app.get("/api/fund/{scheme_code}")
async def get_fund_details(scheme_code: int):
    """
    Get detailed NAV history for a specific fund
    """
    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            response = await client.get(f"{MFAPI_BASE}/mf/{scheme_code}")
            response.raise_for_status()
            fund_data = response.json()

            # MFAPI returns 200 with empty data for invalid scheme codes
            if not fund_data.get("meta") or not fund_data.get("data"):
                raise HTTPException(status_code=404, detail=f"Fund with scheme code {scheme_code} not found")
            
            # Process NAV data
            nav_history = fund_data.get("data", [])
            
            # Calculate monthly progress
            monthly_data = calculate_monthly_progress(nav_history)
            
            # Calculate performance metrics
            metrics = calculate_performance_metrics(nav_history)
            
            return {
                "meta": fund_data.get("meta", {}),
                "nav_history": nav_history,
                "monthly_progress": monthly_data,
                "metrics": metrics
            }
        
        except httpx.HTTPError as e:
            raise HTTPException(status_code=500, detail=f"Error fetching fund data: {str(e)}")


def calculate_monthly_progress(nav_history: List[Dict]) -> List[Dict]:
    """
    Calculate month-end NAV and monthly returns
    """
    if not nav_history:
        return []
    
    monthly_data = {}
    
    for entry in nav_history:
        try:
            date_str = entry.get("date", "")
            nav_str = entry.get("nav", "0")
            
            # Parse date (format: DD-MM-YYYY)
            date_obj = datetime.strptime(date_str, "%d-%m-%Y")
            month_key = date_obj.strftime("%Y-%m")  # YYYY-MM
            nav_value = float(nav_str)
            
            # Store the latest NAV for each month (data is newest first)
            if month_key not in monthly_data:
                monthly_data[month_key] = {
                    "month": date_obj.strftime("%B %Y"),
                    "date": date_str,
                    "nav": nav_value
                }
        except (ValueError, AttributeError):
            continue
    
    # Sort by month (newest first)
    sorted_months = sorted(monthly_data.items(), reverse=True)
    
    # Calculate returns
    result = []
    for i, (month_key, data) in enumerate(sorted_months):
        if i < len(sorted_months) - 1:
            prev_nav = sorted_months[i + 1][1]["nav"]
            monthly_return = ((data["nav"] - prev_nav) / prev_nav) * 100
            data["return_pct"] = round(monthly_return, 2)
        else:
            data["return_pct"] = None
        
        result.append(data)
    
    return result


def calculate_performance_metrics(nav_history: List[Dict]) -> Dict[str, Any]:
    """
    Calculate performance metrics: 1M, 3M, 6M, 1Y, 3Y returns, all-time high
    """
    if not nav_history:
        return {}
    
    # Sort by date (newest first)
    sorted_nav = sorted(
        nav_history,
        key=lambda x: datetime.strptime(x["date"], "%d-%m-%Y"),
        reverse=True
    )
    
    current_nav = float(sorted_nav[0]["nav"])
    current_date = datetime.strptime(sorted_nav[0]["date"], "%d-%m-%Y")
    
    def find_nav_on_date(months_ago: int) -> float:
        """Find NAV approximately N months ago using safe date arithmetic"""
        year = current_date.year
        month = current_date.month - months_ago
        while month <= 0:
            month += 12
            year -= 1
        max_day = calendar.monthrange(year, month)[1]
        day = min(current_date.day, max_day)
        target_date = datetime(year, month, day)

        for entry in sorted_nav:
            entry_date = datetime.strptime(entry["date"], "%d-%m-%Y")
            if entry_date <= target_date:
                return float(entry["nav"])
        return None
    
    def calculate_return(past_nav: float) -> float:
        """Calculate return percentage"""
        if past_nav and past_nav > 0:
            return round(((current_nav - past_nav) / past_nav) * 100, 2)
        return None
    
    # Calculate returns
    nav_1m = find_nav_on_date(1)
    nav_3m = find_nav_on_date(3)
    nav_6m = find_nav_on_date(6)
    nav_1y = find_nav_on_date(12)
    nav_3y = find_nav_on_date(36)
    
    # Find all-time high
    all_navs = [float(entry["nav"]) for entry in sorted_nav]
    all_time_high = max(all_navs) if all_navs else 0
    
    return {
        "current_nav": current_nav,
        "current_date": sorted_nav[0]["date"],
        "return_1m": calculate_return(nav_1m),
        "return_3m": calculate_return(nav_3m),
        "return_6m": calculate_return(nav_6m),
        "return_1y": calculate_return(nav_1y),
        "return_3y": calculate_return(nav_3y),
        "all_time_high": all_time_high,
        "from_ath": round(((current_nav - all_time_high) / all_time_high) * 100, 2) if all_time_high > 0 else None
    }


@app.get("/api/watchlist")
async def get_watchlist():
    """Get current watchlist"""
    return {"watchlist": load_watchlist()}


@app.post("/api/watchlist/add/{scheme_code}")
async def add_to_watchlist(scheme_code: int):
    """Add a fund to watchlist"""
    watchlist = load_watchlist()
    scheme_code_str = str(scheme_code)
    
    if scheme_code_str not in watchlist:
        watchlist.append(scheme_code_str)
        save_watchlist(watchlist)
    
    return {"success": True, "watchlist": watchlist}


@app.delete("/api/watchlist/remove/{scheme_code}")
async def remove_from_watchlist(scheme_code: int):
    """Remove a fund from watchlist"""
    watchlist = load_watchlist()
    scheme_code_str = str(scheme_code)
    
    if scheme_code_str in watchlist:
        watchlist.remove(scheme_code_str)
        save_watchlist(watchlist)
    
    return {"success": True, "watchlist": watchlist}


@app.get("/api/compare")
async def compare_funds(scheme_codes: str):
    """
    Compare multiple funds
    scheme_codes: comma-separated list of scheme codes (max 3)
    """
    codes = scheme_codes.split(",")
    
    if len(codes) > 3:
        raise HTTPException(status_code=400, detail="Maximum 3 funds can be compared")
    
    comparison_data = []
    
    async with httpx.AsyncClient(timeout=30.0) as client:
        for code in codes:
            try:
                code = code.strip()
                response = await client.get(f"{MFAPI_BASE}/mf/{code}")
                response.raise_for_status()
                fund_data = response.json()
                
                nav_history = fund_data.get("data", [])
                metrics = calculate_performance_metrics(nav_history)
                
                comparison_data.append({
                    "scheme_code": code,
                    "meta": fund_data.get("meta", {}),
                    "metrics": metrics
                })
            except httpx.HTTPError:
                continue
    
    return {"comparison": comparison_data}


if __name__ == "__main__":
    import uvicorn
    import os
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host=host, port=port)
