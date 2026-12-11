/**
 * FundLens – Indian Mutual Fund Monitor
 * Main app logic
 */

// ── State ──────────────────────────────────────────────────────────────────
const state = {
    activeTab: "search",
    currentFund: null,
    fullNavHistory: [],
    compareSlots: [null, null, null],
    watchlist: [],
    prevTab: "search",
};

// ── DOM Refs ───────────────────────────────────────────────────────────────
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const searchInput        = $("#search-input");
const searchBtn          = $("#search-btn");
const searchResults      = $("#search-results");
const watchlistContainer = $("#watchlist-container");
const fundDetail         = $("#fund-detail");
const loading            = $("#loading");
const toast              = $("#toast");
const backBtn            = $("#back-btn");
const addWatchlistBtn    = $("#add-watchlist-btn");
const addCompareBtn      = $("#add-compare-btn");
const runCompareBtn      = $("#run-compare-btn");
const compareResults     = $("#compare-results");
const monthlyTableBody   = $("#monthly-table-body");
const metricsGrid        = $("#metrics-grid");

// ── Chart instance ─────────────────────────────────────────────────────────
let chart = null;

// ── Init ───────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
    chart = new LineChart("nav-chart", "chart-tooltip");
    fetchWatchlist();
    bindEvents();
});

// ── Event Bindings ─────────────────────────────────────────────────────────
function bindEvents() {
    // Nav tabs
    $$(".nav-btn").forEach(btn => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Search
    searchBtn.addEventListener("click", doSearch);
    searchInput.addEventListener("keydown", e => { if (e.key === "Enter") doSearch(); });

    // Back button
    backBtn.addEventListener("click", () => {
        fundDetail.classList.add("hidden");
        $("#tab-" + state.prevTab).classList.add("active");
    });

    // Watchlist add/remove (from detail panel)
    addWatchlistBtn.addEventListener("click", () => {
        if (!state.currentFund) return;
        const code = String(state.currentFund.meta.scheme_code);
        if (state.watchlist.includes(code)) {
            removeFromWatchlist(code);
        } else {
            addToWatchlist(code);
        }
    });

    // Add to compare (from detail panel)
    addCompareBtn.addEventListener("click", () => {
        if (!state.currentFund) return;
        const { scheme_code, scheme_name, fund_house } = state.currentFund.meta;
        addToCompareSlot(String(scheme_code), scheme_name, fund_house);
    });

    // Range buttons
    $$(".range-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            $$(".range-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            filterChart(btn.dataset.range);
        });
    });

    // Run compare
    runCompareBtn.addEventListener("click", doCompare);
}

// ── Tabs ───────────────────────────────────────────────────────────────────
function switchTab(tab) {
    $$(".tab-content").forEach(el => el.classList.remove("active"));
    $$(".nav-btn").forEach(el => el.classList.remove("active"));
    fundDetail.classList.add("hidden");

    document.querySelector(`#tab-${tab}`).classList.add("active");
    document.querySelector(`.nav-btn[data-tab="${tab}"]`).classList.add("active");
    state.activeTab = tab;

    if (tab === "watchlist") refreshWatchlistTab();
}

// ── Loading / Toast ────────────────────────────────────────────────────────
function showLoading() { loading.classList.remove("hidden"); }
function hideLoading() { loading.classList.add("hidden"); }

function showToast(msg, type = "info", duration = 3000) {
    toast.textContent = msg;
    toast.className = `toast ${type}`;
    toast.classList.remove("hidden");
    setTimeout(() => toast.classList.add("hidden"), duration);
}

// ── API Helpers ────────────────────────────────────────────────────────────
async function apiFetch(url) {
    const res = await fetch(url);
    if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail || "Request failed");
    }
    return res.json();
}

// ── Search ─────────────────────────────────────────────────────────────────
async function doSearch() {
    const query = searchInput.value.trim();
    if (query.length < 3) {
        showToast("Type at least 3 characters to search", "error");
        return;
    }
    showLoading();
    try {
        const data = await apiFetch(`/api/search?query=${encodeURIComponent(query)}`);
        renderSearchResults(data.results);
    } catch (err) {
        showToast(err.message, "error");
    } finally {
        hideLoading();
    }
}

function renderSearchResults(funds) {
    searchResults.innerHTML = "";
    if (!funds.length) {
        searchResults.innerHTML = `<div class="empty-state"><div class="empty-icon">🔍</div><p>No funds found. Try a different name.</p></div>`;
        return;
    }
    funds.forEach(fund => {
        const code = String(fund.schemeCode);
        const isWatched = state.watchlist.includes(code);
        const card = document.createElement("div");
        card.className = "fund-card";
        card.innerHTML = `
            <div class="fund-card-info">
                <div class="fund-card-name">${fund.schemeName}</div>
            </div>
            <div class="fund-card-actions">
                <button class="btn-icon ${isWatched ? "watchlisted" : ""}" data-code="${code}" data-action="watch">
                    ${isWatched ? "★" : "☆"} Watchlist
                </button>
                <button class="btn-icon" data-code="${code}" data-name="${fund.schemeName}" data-action="compare">
                    ⚖ Compare
                </button>
            </div>
        `;
        card.querySelector(".fund-card-info").addEventListener("click", () => openFundDetail(fund.schemeCode, "search"));
        card.querySelector("[data-action='watch']").addEventListener("click", async (e) => {
            e.stopPropagation();
            const btn = e.currentTarget;
            const c = btn.dataset.code;
            if (state.watchlist.includes(c)) {
                await removeFromWatchlist(c);
            } else {
                await addToWatchlist(c);
            }
            btn.textContent = state.watchlist.includes(c) ? "★ Watchlist" : "☆ Watchlist";
            btn.classList.toggle("watchlisted", state.watchlist.includes(c));
        });
        card.querySelector("[data-action='compare']").addEventListener("click", (e) => {
            e.stopPropagation();
            addToCompareSlot(code, fund.schemeName, "");
        });

        searchResults.appendChild(card);
    });
}

// ── Watchlist ──────────────────────────────────────────────────────────────
async function fetchWatchlist() {
    try {
        const data = await apiFetch("/api/watchlist");
        state.watchlist = data.watchlist;
    } catch (err) {
        console.error("Failed to load watchlist:", err);
    }
}

async function addToWatchlist(code) {
    try {
        const res = await fetch(`/api/watchlist/add/${code}`, { method: "POST" });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ detail: res.statusText }));
            throw new Error(err.detail || "Request failed");
        }
        const data = await res.json();
        state.watchlist = data.watchlist;
        showToast("Added to watchlist", "success");
        updateDetailWatchlistBtn();
    } catch (err) {
        showToast(err.message, "error");
    }
}

async function removeFromWatchlist(code) {
    try {
        const res = await fetch(`/api/watchlist/remove/${code}`, { method: "DELETE" });
        const data = await res.json();
        state.watchlist = data.watchlist;
        showToast("Removed from watchlist", "info");
        updateDetailWatchlistBtn();
    } catch (err) {
        showToast(err.message, "error");
    }
}

function updateDetailWatchlistBtn() {
    if (!state.currentFund) return;
    const code = String(state.currentFund.meta.scheme_code);
    const watched = state.watchlist.includes(code);
    addWatchlistBtn.textContent = watched ? "★ Remove from Watchlist" : "☆ Add to Watchlist";
    addWatchlistBtn.classList.toggle("active", watched);
}

async function refreshWatchlistTab() {
    watchlistContainer.innerHTML = "";
    if (!state.watchlist.length) {
        watchlistContainer.innerHTML = `<div class="empty-state"><div class="empty-icon">📋</div><p>Your watchlist is empty. Search for funds and add them here.</p></div>`;
        return;
    }

    showLoading();
    try {
        for (const code of state.watchlist) {
            const data = await apiFetch(`/api/fund/${code}`);
            const meta    = data.meta;
            const metrics = data.metrics;
            const card = document.createElement("div");
            card.className = "fund-card";
            const ret1m = metrics.return_1m;
            const retClass = ret1m === null ? "return-na" : ret1m >= 0 ? "return-positive" : "return-negative";
            const retLabel = ret1m === null ? "—" : (ret1m >= 0 ? "+" : "") + ret1m.toFixed(2) + "%";
            card.innerHTML = `
                <div class="fund-card-info">
                    <div class="fund-card-name">${meta.scheme_name}</div>
                    <div class="fund-card-meta">
                        ${meta.fund_house} &nbsp;·&nbsp;
                        <strong>₹ ${metrics.current_nav ? metrics.current_nav.toFixed(4) : "—"}</strong>
                        &nbsp;·&nbsp; 1M: <span class="${retClass}">${retLabel}</span>
                    </div>
                </div>
                <div class="fund-card-actions">
                    <button class="btn-icon watchlisted" data-code="${code}" data-action="watch">★ Remove</button>
                    <button class="btn-icon" data-code="${code}" data-action="compare">⚖ Compare</button>
                </div>
            `;
            card.querySelector(".fund-card-info").addEventListener("click", () => openFundDetail(code, "watchlist"));
            card.querySelector("[data-action='watch']").addEventListener("click", e => {
                e.stopPropagation();
                removeFromWatchlist(code).then(() => refreshWatchlistTab());
            });
            card.querySelector("[data-action='compare']").addEventListener("click", e => {
                e.stopPropagation();
                addToCompareSlot(code, meta.scheme_name, meta.fund_house);
            });
            watchlistContainer.appendChild(card);
        }
    } catch (err) {
        showToast("Error loading watchlist: " + err.message, "error");
    } finally {
        hideLoading();
    }
}

// ── Fund Detail ────────────────────────────────────────────────────────────
async function openFundDetail(schemeCode, fromTab) {
    state.prevTab = fromTab;
    showLoading();
    try {
        const data = await apiFetch(`/api/fund/${schemeCode}`);
        state.currentFund = { ...data, scheme_code: schemeCode };
        state.fullNavHistory = [...data.nav_history];

        // Hide tabs, show detail
        $$(".tab-content").forEach(el => el.classList.remove("active"));
        fundDetail.classList.remove("hidden");

        // Populate header
        const meta = data.meta;
        $("#detail-fund-name").textContent = meta.scheme_name;
        $("#detail-fund-meta").textContent =
            `${meta.fund_house}  ·  ${meta.scheme_category}  ·  ${meta.scheme_type}`;

        updateDetailWatchlistBtn();

        // Render metrics
        renderMetrics(data.metrics);

        // Render chart (default: 6m)
        $$(".range-btn").forEach(b => b.classList.remove("active"));
        document.querySelector('.range-btn[data-range="6m"]').classList.add("active");
        filterChart("6m");

        // Render monthly table
        renderMonthlyTable(data.monthly_progress);

    } catch (err) {
        showToast("Error loading fund: " + err.message, "error");
    } finally {
        hideLoading();
    }
}

function renderMetrics(m) {
    const pct = (val) => {
        if (val === null || val === undefined) return { text: "N/A", cls: "neutral" };
        return {
            text: (val >= 0 ? "+" : "") + val.toFixed(2) + "%",
            cls: val >= 0 ? "positive" : "negative"
        };
    };

    const cards = [
        { label: "Current NAV",   value: m.current_nav ? "₹ " + m.current_nav.toFixed(4) : "—", cls: "neutral" },
        { label: "1 Month",       ...pct(m.return_1m) },
        { label: "3 Months",      ...pct(m.return_3m) },
        { label: "6 Months",      ...pct(m.return_6m) },
        { label: "1 Year",        ...pct(m.return_1y) },
        { label: "3 Years",       ...pct(m.return_3y) },
        { label: "All-Time High", value: m.all_time_high ? "₹ " + m.all_time_high.toFixed(2) : "—", cls: "neutral" },
        { label: "From ATH",      ...pct(m.from_ath) },
    ];

    metricsGrid.innerHTML = cards.map(c => `
        <div class="metric-card">
            <div class="metric-label">${c.label}</div>
            <div class="metric-value ${c.cls}">${c.text || c.value}</div>
        </div>
    `).join("");
}

function filterChart(range) {
    if (!state.fullNavHistory.length) return;

    // NAV history is newest-first; reverse to oldest-first for the chart
    let data = [...state.fullNavHistory].reverse();
    const last = data[data.length - 1];
    const [dd, mm, yyyy] = last.date.split("-");
    const now = new Date(`${yyyy}-${mm}-${dd}`);

    if (range !== "all") {
        const months = { "6m": 6, "1y": 12, "3y": 36 }[range];
        const cutoff = new Date(now);
        cutoff.setMonth(cutoff.getMonth() - months);

        data = data.filter(d => {
            const [a, b, c] = d.date.split("-");
            return new Date(`${c}-${b}-${a}`) >= cutoff;
        });
    }

    const months3 = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const formatted = data.map(d => {
        const [a, b, c] = d.date.split("-");
        return { nav: d.nav, date: `${a} ${months3[+b - 1]} ${c.slice(2)}` };
    });

    chart.render(formatted);
}

function renderMonthlyTable(monthlyData) {
    monthlyTableBody.innerHTML = "";
    if (!monthlyData.length) {
        monthlyTableBody.innerHTML = `<tr><td colspan="3" class="return-na" style="text-align:center">No data</td></tr>`;
        return;
    }
    monthlyData.forEach(row => {
        const tr = document.createElement("tr");
        let retCell = "";
        if (row.return_pct === null || row.return_pct === undefined) {
            retCell = `<span class="return-na">—</span>`;
        } else if (row.return_pct >= 0) {
            retCell = `<span class="return-positive">+${row.return_pct.toFixed(2)}%</span>`;
        } else {
            retCell = `<span class="return-negative">${row.return_pct.toFixed(2)}%</span>`;
        }
        tr.innerHTML = `
            <td>${row.month}</td>
            <td>₹ ${(+row.nav).toFixed(4)}</td>
            <td>${retCell}</td>
        `;
        monthlyTableBody.appendChild(tr);
    });
}

// ── Compare ────────────────────────────────────────────────────────────────
function addToCompareSlot(code, name, fundHouse) {
    if (state.compareSlots.some(s => s && s.code === code)) {
        showToast("Fund already in compare list", "info");
        return;
    }
    const emptyIdx = state.compareSlots.findIndex(s => s === null);
    if (emptyIdx === -1) {
        showToast("Compare list is full (max 3). Remove one first.", "error");
        return;
    }
    state.compareSlots[emptyIdx] = { code, name, fundHouse };
    renderCompareSlots();
    showToast("Added to compare", "success");
}

function renderCompareSlots() {
    const slots = $$(".compare-slot");
    state.compareSlots.forEach((s, i) => {
        const slot = slots[i];
        if (s) {
            slot.className = "compare-slot filled";
            slot.innerHTML = `
                <button class="remove-slot" data-idx="${i}" title="Remove">✕</button>
                <div class="slot-name">${s.name}</div>
                <div class="slot-meta">${s.fundHouse || ""} · Code: ${s.code}</div>
            `;
            slot.querySelector(".remove-slot").addEventListener("click", e => {
                e.stopPropagation();
                state.compareSlots[+e.currentTarget.dataset.idx] = null;
                renderCompareSlots();
            });
        } else {
            slot.className = "compare-slot empty";
            slot.innerHTML = "<span>+ Add Fund</span>";
        }
    });

    const filled = state.compareSlots.filter(Boolean).length;
    runCompareBtn.disabled = filled < 2;
}

async function doCompare() {
    const codes = state.compareSlots.filter(Boolean).map(s => s.code);
    showLoading();
    try {
        const data = await apiFetch(`/api/compare?scheme_codes=${codes.join(",")}`);
        renderCompareResults(data.comparison);
    } catch (err) {
        showToast(err.message, "error");
    } finally {
        hideLoading();
    }
}

function renderCompareResults(comparison) {
    if (!comparison.length) {
        compareResults.innerHTML = `<div class="empty-state"><p>No comparison data available.</p></div>`;
        return;
    }

    const pct = (val) => {
        if (val === null || val === undefined) return "—";
        const cls = val >= 0 ? "return-positive" : "return-negative";
        return `<span class="${cls}">${val >= 0 ? "+" : ""}${val.toFixed(2)}%</span>`;
    };

    const rows = [
        { label: "Fund House",    fn: c => c.meta.fund_house || "—" },
        { label: "Category",      fn: c => c.meta.scheme_category || "—" },
        { label: "Current NAV",   fn: c => c.metrics.current_nav ? `₹ ${c.metrics.current_nav.toFixed(4)}` : "—" },
        { label: "1 Month",       fn: c => pct(c.metrics.return_1m) },
        { label: "3 Months",      fn: c => pct(c.metrics.return_3m) },
        { label: "6 Months",      fn: c => pct(c.metrics.return_6m) },
        { label: "1 Year",        fn: c => pct(c.metrics.return_1y) },
        { label: "3 Years",       fn: c => pct(c.metrics.return_3y) },
        { label: "All-Time High", fn: c => c.metrics.all_time_high ? `₹ ${c.metrics.all_time_high.toFixed(2)}` : "—" },
        { label: "From ATH",      fn: c => pct(c.metrics.from_ath) },
    ];

    const thead = `<tr><th>Metric</th>${comparison.map(c =>
        `<th style="max-width:220px">${c.meta.scheme_name}</th>`
    ).join("")}</tr>`;

    const tbody = rows.map(row =>
        `<tr>
            <td>${row.label}</td>
            ${comparison.map(c => `<td>${row.fn(c)}</td>`).join("")}
        </tr>`
    ).join("");

    compareResults.innerHTML = `
        <div class="compare-table-wrapper">
            <table class="compare-table">
                <thead>${thead}</thead>
                <tbody>${tbody}</tbody>
            </table>
        </div>
    `;
}
